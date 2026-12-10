import {
  idbDeleteCachedModel,
  idbGetAllCachedModels,
  idbGetCachedModel,
  idbGetModelBlob,
  idbPutCachedModel,
  idbPutModelBlob,
  type CachedModelRecord,
} from '@/src/services/storage/indexedDbService';
import type { ModelSourceType } from '@/src/types/medical';

const OPFS_DIR_NAME = 'medgemma-models';

export interface StorageQuotaInfo {
  usageBytes: number | null;
  quotaBytes: number | null;
  isPersisted: boolean;
  opfsSupported: boolean;
}

export interface SaveStreamToCacheParams {
  cacheKey: string;
  displayName: string;
  fileName: string;
  sourceType: ModelSourceType;
  modelUrl: string | null;
  sha256: string | null;
  totalBytes: number | null;
  stream: ReadableStream<Uint8Array>;
  signal?: AbortSignal;
  onProgress?: (loadedBytes: number, totalBytes: number | null) => void;
}

export interface CachedModelHandle {
  record: CachedModelRecord;
  blob: Blob;
}

function sanitizeOpfsFileName(raw: string): string {
  const safe = raw.replace(/[^a-zA-Z0-9._-]/g, '_');
  return safe.length > 100 ? safe.slice(-100) : safe;
}

async function getOpfsModelsDirectory(): Promise<FileSystemDirectoryHandle | null> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.storage ||
    typeof navigator.storage.getDirectory !== 'function'
  ) {
    return null;
  }

  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(OPFS_DIR_NAME, { create: true });
    // Probe createWritable availability (supported in Chromium & modern Edge/Firefox)
    const testHandle = await dir.getFileHandle('.probe', { create: true });
    const hasWritable = typeof testHandle.createWritable === 'function';
    await dir.removeEntry('.probe').catch(() => undefined);
    return hasWritable ? dir : null;
  } catch {
    return null;
  }
}

export async function requestPersistentBrowserStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage) return false;
  try {
    if (typeof navigator.storage.persisted === 'function') {
      const already = await navigator.storage.persisted();
      if (already) return true;
    }
    if (typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore permission errors
  }
  return false;
}

export async function getLocalStorageQuotaInfo(): Promise<StorageQuotaInfo> {
  const opfsDir = await getOpfsModelsDirectory();
  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;
  let isPersisted = false;

  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      if (typeof navigator.storage.estimate === 'function') {
        const estimate = await navigator.storage.estimate();
        usageBytes = typeof estimate.usage === 'number' ? estimate.usage : null;
        quotaBytes = typeof estimate.quota === 'number' ? estimate.quota : null;
      }
      if (typeof navigator.storage.persisted === 'function') {
        isPersisted = await navigator.storage.persisted();
      }
    } catch {
      // Ignore quota read errors
    }
  }

  return {
    usageBytes,
    quotaBytes,
    isPersisted,
    opfsSupported: opfsDir !== null,
  };
}

export function buildModelCacheKey(params: {
  sha256?: string | null;
  resolvedUrl?: string | null;
  modelUrl?: string | null;
  localFileName?: string | null;
  localFileSize?: number | null;
}): string {
  if (params.sha256) {
    return `sha256:${params.sha256.toLowerCase()}`;
  }
  if (params.resolvedUrl) {
    return `url:${params.resolvedUrl.trim()}`;
  }
  if (params.modelUrl) {
    return `uri:${params.modelUrl.trim()}`;
  }
  return `local:${params.localFileName ?? 'model.litertlm'}:${params.localFileSize ?? 0}`;
}

export async function listCachedModels(): Promise<CachedModelRecord[]> {
  return idbGetAllCachedModels();
}

export async function findCachedModelByAnyKey(
  candidateKeys: string[],
  modelUrl?: string | null,
): Promise<CachedModelHandle | null> {
  const uniqueKeys = Array.from(new Set(candidateKeys.filter(Boolean)));
  for (const key of uniqueKeys) {
    const record = await idbGetCachedModel(key);
    if (record) {
      const handle = await openCachedModel(record);
      if (handle) return handle;
    }
  }

  if (modelUrl) {
    const all = await idbGetAllCachedModels();
    const matched = all.find((item) => item.modelUrl === modelUrl.trim());
    if (matched) {
      const handle = await openCachedModel(matched);
      if (handle) return handle;
    }
  }

  return null;
}

export async function openCachedModelByKey(cacheKey: string): Promise<CachedModelHandle | null> {
  const record = await idbGetCachedModel(cacheKey);
  if (!record) return null;
  return openCachedModel(record);
}

async function openCachedModel(record: CachedModelRecord): Promise<CachedModelHandle | null> {
  if (record.storageBackend === 'opfs' && record.opfsFileName) {
    const dir = await getOpfsModelsDirectory();
    if (!dir) return null;
    try {
      const fileHandle = await dir.getFileHandle(record.opfsFileName, { create: false });
      const file = await fileHandle.getFile();
      if (file.size === 0) {
        await deleteCachedModel(record.cacheKey);
        return null;
      }
      const updatedRecord: CachedModelRecord = {
        ...record,
        lastUsedAt: Date.now(),
      };
      await idbPutCachedModel(updatedRecord);
      return { record: updatedRecord, blob: file };
    } catch {
      // File missing on disk — clean up stale metadata
      await idbDeleteCachedModel(record.cacheKey).catch(() => undefined);
      return null;
    }
  }

  const blob = await idbGetModelBlob(record.cacheKey);
  if (!blob || blob.size === 0) {
    await idbDeleteCachedModel(record.cacheKey).catch(() => undefined);
    return null;
  }

  const updatedRecord: CachedModelRecord = {
    ...record,
    lastUsedAt: Date.now(),
  };
  await idbPutCachedModel(updatedRecord);
  return { record: updatedRecord, blob };
}

export async function saveModelStreamToLocalCache(
  params: SaveStreamToCacheParams,
): Promise<CachedModelHandle> {
  await requestPersistentBrowserStorage();
  const dir = await getOpfsModelsDirectory();

  if (dir) {
    const baseName = sanitizeOpfsFileName(
      `${params.cacheKey.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 32)}_${params.fileName}`,
    );
    const tempName = `${baseName}.part`;
    const tempHandle = await dir.getFileHandle(tempName, { create: true });
    const writable = await tempHandle.createWritable();

    const reader = params.stream.getReader();
    let loadedBytes = 0;
    let lastEmit = 0;

    try {
      while (true) {
        if (params.signal?.aborted) {
          throw new DOMException('Download cancelled', 'AbortError');
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;

        const writeBytes = new Uint8Array(value.byteLength);
        writeBytes.set(value);
        await writable.write(writeBytes);

        loadedBytes += value.byteLength;
        const now = performance.now();
        if (now - lastEmit >= 120 || (params.totalBytes && loadedBytes >= params.totalBytes)) {
          lastEmit = now;
          params.onProgress?.(loadedBytes, params.totalBytes);
        }
      }

      await writable.close();
      params.onProgress?.(loadedBytes, params.totalBytes ?? loadedBytes);

      // Atomically rename .part -> final filename if supported, otherwise keep finalized file
      let finalFileName = tempName;
      const movable = tempHandle as FileSystemFileHandle & {
        move?: (newName: string) => Promise<void>;
      };
      if (typeof movable.move === 'function') {
        await movable.move(baseName);
        finalFileName = baseName;
      }

      const finalHandle = await dir.getFileHandle(finalFileName, { create: false });
      const file = await finalHandle.getFile();

      const now = Date.now();
      const record: CachedModelRecord = {
        cacheKey: params.cacheKey,
        displayName: params.displayName,
        fileName: params.fileName,
        sourceType: params.sourceType,
        modelUrl: params.modelUrl,
        sha256: params.sha256,
        sizeBytes: file.size,
        cachedAt: now,
        lastUsedAt: now,
        storageBackend: 'opfs',
        opfsFileName: finalFileName,
      };
      await idbPutCachedModel(record);
      return { record, blob: file };
    } catch (err) {
      await writable.abort().catch(() => undefined);
      await dir.removeEntry(tempName).catch(() => undefined);
      throw err;
    } finally {
      reader.releaseLock();
    }
  }

  // Fallback for browsers without OPFS writable streams: buffer chunks into IndexedDB Blob
  const reader = params.stream.getReader();
  const chunks: ArrayBuffer[] = [];
  let loadedBytes = 0;
  let lastEmit = 0;

  try {
    while (true) {
      if (params.signal?.aborted) {
        throw new DOMException('Download cancelled', 'AbortError');
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      const copy = new Uint8Array(value.byteLength);
      copy.set(value);
      chunks.push(copy.buffer);
      loadedBytes += value.byteLength;

      const now = performance.now();
      if (now - lastEmit >= 120 || (params.totalBytes && loadedBytes >= params.totalBytes)) {
        lastEmit = now;
        params.onProgress?.(loadedBytes, params.totalBytes);
      }
    }
  } finally {
    reader.releaseLock();
  }

  const blob = new Blob(chunks, { type: 'application/octet-stream' });
  await idbPutModelBlob(params.cacheKey, blob);

  const now = Date.now();
  const record: CachedModelRecord = {
    cacheKey: params.cacheKey,
    displayName: params.displayName,
    fileName: params.fileName,
    sourceType: params.sourceType,
    modelUrl: params.modelUrl,
    sha256: params.sha256,
    sizeBytes: blob.size,
    cachedAt: now,
    lastUsedAt: now,
    storageBackend: 'indexeddb',
    opfsFileName: null,
  };
  await idbPutCachedModel(record);
  return { record, blob };
}

export async function saveLocalFileToCache(
  file: File,
  displayName: string,
  onProgress?: (loadedBytes: number, totalBytes: number | null) => void,
  signal?: AbortSignal,
): Promise<CachedModelHandle> {
  const cacheKey = buildModelCacheKey({
    localFileName: file.name,
    localFileSize: file.size,
  });

  const existing = await openCachedModelByKey(cacheKey);
  if (existing && existing.blob.size === file.size) {
    return existing;
  }

  return saveModelStreamToLocalCache({
    cacheKey,
    displayName,
    fileName: file.name,
    sourceType: 'medgemma_local_file',
    modelUrl: null,
    sha256: null,
    totalBytes: file.size,
    stream: file.stream(),
    signal,
    onProgress,
  });
}

export async function deleteCachedModel(cacheKey: string): Promise<void> {
  const record = await idbGetCachedModel(cacheKey);
  if (record?.storageBackend === 'opfs' && record.opfsFileName) {
    const dir = await getOpfsModelsDirectory();
    if (dir) {
      await dir.removeEntry(record.opfsFileName).catch(() => undefined);
    }
  }
  await idbDeleteCachedModel(cacheKey);
}

export async function clearAllCachedModels(): Promise<void> {
  const all = await idbGetAllCachedModels();
  for (const item of all) {
    await deleteCachedModel(item.cacheKey);
  }
}
