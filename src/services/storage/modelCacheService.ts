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
const CACHE_API_NAME = 'medgemma-litertlm-models-v1';

export interface StorageQuotaInfo {
  usageBytes: number | null;
  quotaBytes: number | null;
  isPersisted: boolean;
  opfsSupported: boolean;
  cacheApiSupported: boolean;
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
  return safe.length > 96 ? safe.slice(-96) : safe;
}

function normalizeUrlForMatch(url: string | null | undefined): string {
  if (!url) return '';
  return url.trim().replace(/\/+$/, '').toLowerCase();
}

function getCacheApiKeyUrl(cacheKey: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://medgemma.local';
  return `${origin}/__medgemma_model_cache__/${encodeURIComponent(cacheKey)}`;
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
    const testHandle = await dir.getFileHandle('.probe', { create: true });
    const hasWritable = typeof testHandle.createWritable === 'function';
    await dir.removeEntry('.probe').catch(() => undefined);
    return hasWritable ? dir : null;
  } catch {
    return null;
  }
}

function isCacheApiAvailable(): boolean {
  return typeof caches !== 'undefined' && typeof caches.open === 'function';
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
    cacheApiSupported: isCacheApiAvailable(),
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
  if (params.modelUrl) {
    return `uri:${normalizeUrlForMatch(params.modelUrl)}`;
  }
  if (params.resolvedUrl) {
    return `url:${normalizeUrlForMatch(params.resolvedUrl)}`;
  }
  return `local:${params.localFileName ?? 'model.litertlm'}:${params.localFileSize ?? 0}`;
}

export async function listCachedModels(): Promise<CachedModelRecord[]> {
  return idbGetAllCachedModels();
}

export async function findCachedModelForSource(params: {
  candidateKeys?: string[];
  modelUrl?: string | null;
  sourceType?: ModelSourceType;
  fileName?: string | null;
}): Promise<CachedModelHandle | null> {
  const uniqueKeys = Array.from(new Set((params.candidateKeys ?? []).filter(Boolean)));
  for (const key of uniqueKeys) {
    const record = await idbGetCachedModel(key);
    if (record) {
      const handle = await openCachedModel(record);
      if (handle) return handle;
    }
  }

  const all = await idbGetAllCachedModels();
  const normTargetUrl = normalizeUrlForMatch(params.modelUrl);

  // Match by normalized URI/URL first
  if (normTargetUrl) {
    const byUrl = all.find(
      (item) => normalizeUrlForMatch(item.modelUrl) === normTargetUrl,
    );
    if (byUrl) {
      const handle = await openCachedModel(byUrl);
      if (handle) return handle;
    }
  }

  // Match by exact filename if provided
  if (params.fileName) {
    const targetFile = params.fileName.trim().toLowerCase();
    const byFile = all.find((item) => item.fileName.trim().toLowerCase() === targetFile);
    if (byFile) {
      const handle = await openCachedModel(byFile);
      if (handle) return handle;
    }
  }

  // For standard presets (medgemma_hf or gemma4_e2b_preset), match by sourceType if URL matches preset
  if (params.sourceType === 'medgemma_hf' || params.sourceType === 'gemma4_e2b_preset') {
    const byPreset = all.find((item) => item.sourceType === params.sourceType);
    if (byPreset) {
      const handle = await openCachedModel(byPreset);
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
  // 1. Try OPFS disk-backed File
  if (record.storageBackend === 'opfs' && record.opfsFileName) {
    const dir = await getOpfsModelsDirectory();
    if (dir) {
      try {
        const fileHandle = await dir.getFileHandle(record.opfsFileName, { create: false });
        const file = await fileHandle.getFile();
        if (file.size > 0) {
          const updatedRecord: CachedModelRecord = {
            ...record,
            lastUsedAt: Date.now(),
          };
          await idbPutCachedModel(updatedRecord).catch(() => undefined);
          return { record: updatedRecord, blob: file };
        }
      } catch {
        // Fall through to cleanup
      }
    }
  }

  // 2. Try Cache API streaming store
  if (record.storageBackend === 'cache_api' && isCacheApiAvailable()) {
    try {
      const cache = await caches.open(CACHE_API_NAME);
      const response = await cache.match(getCacheApiKeyUrl(record.cacheKey));
      if (response) {
        const blob = await response.blob();
        if (blob.size > 0) {
          const updatedRecord: CachedModelRecord = {
            ...record,
            lastUsedAt: Date.now(),
          };
          await idbPutCachedModel(updatedRecord).catch(() => undefined);
          return { record: updatedRecord, blob };
        }
      }
    } catch {
      // Fall through
    }
  }

  // 3. Try IndexedDB Blob fallback
  if (record.storageBackend === 'indexeddb') {
    const blob = await idbGetModelBlob(record.cacheKey);
    if (blob && blob.size > 0) {
      const updatedRecord: CachedModelRecord = {
        ...record,
        lastUsedAt: Date.now(),
      };
      await idbPutCachedModel(updatedRecord).catch(() => undefined);
      return { record: updatedRecord, blob };
    }
  }

  // Missing or 0-byte corrupted entry — clean up stale metadata
  await idbDeleteCachedModel(record.cacheKey).catch(() => undefined);
  return null;
}

export async function saveModelStreamToLocalCache(
  params: SaveStreamToCacheParams,
): Promise<CachedModelHandle> {
  await requestPersistentBrowserStorage();

  // Primary: Origin Private File System (OPFS) — best for multi-GB .litertlm files with zero RAM bloat
  const dir = await getOpfsModelsDirectory();
  if (dir) {
    const uniqueSuffix = Date.now().toString(36);
    const finalFileName = sanitizeOpfsFileName(
      `${params.cacheKey.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 28)}_${uniqueSuffix}_${params.fileName}`,
    );

    const fileHandle = await dir.getFileHandle(finalFileName, { create: true });
    const writable = await fileHandle.createWritable();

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

      const file = await fileHandle.getFile();
      if (file.size === 0) {
        await dir.removeEntry(finalFileName).catch(() => undefined);
        throw new Error('Downloaded model file was empty (0 bytes).');
      }

      // Remove any older OPFS file that shared the same cacheKey before saving new metadata
      const previous = await idbGetCachedModel(params.cacheKey);
      if (previous?.opfsFileName && previous.opfsFileName !== finalFileName) {
        await dir.removeEntry(previous.opfsFileName).catch(() => undefined);
      }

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
      await dir.removeEntry(finalFileName).catch(() => undefined);
      throw err;
    } finally {
      reader.releaseLock();
    }
  }

  // Secondary: Browser Cache API (streams directly to browser disk cache without JS ArrayBuffer OOM)
  if (isCacheApiAvailable()) {
    let loadedBytes = 0;
    let lastEmit = 0;
    const progressTransform = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        if (params.signal?.aborted) {
          controller.error(new DOMException('Download cancelled', 'AbortError'));
          return;
        }
        loadedBytes += chunk.byteLength;
        const now = performance.now();
        if (now - lastEmit >= 120 || (params.totalBytes && loadedBytes >= params.totalBytes)) {
          lastEmit = now;
          params.onProgress?.(loadedBytes, params.totalBytes);
        }
        controller.enqueue(chunk);
      },
      flush() {
        params.onProgress?.(loadedBytes, params.totalBytes ?? loadedBytes);
      },
    });

    const trackedStream = params.stream.pipeThrough(progressTransform);
    const cache = await caches.open(CACHE_API_NAME);
    const cacheUrl = getCacheApiKeyUrl(params.cacheKey);

    await cache.put(
      cacheUrl,
      new Response(trackedStream, {
        headers: {
          'Content-Type': 'application/octet-stream',
          ...(params.totalBytes ? { 'Content-Length': String(params.totalBytes) } : {}),
        },
      }),
    );

    const matched = await cache.match(cacheUrl);
    if (!matched) {
      throw new Error('Failed to verify cached model in browser Cache Storage.');
    }
    const blob = await matched.blob();
    const now = Date.now();
    const record: CachedModelRecord = {
      cacheKey: params.cacheKey,
      displayName: params.displayName,
      fileName: params.fileName,
      sourceType: params.sourceType,
      modelUrl: params.modelUrl,
      sha256: params.sha256,
      sizeBytes: blob.size || loadedBytes,
      cachedAt: now,
      lastUsedAt: now,
      storageBackend: 'cache_api',
      opfsFileName: null,
    };
    await idbPutCachedModel(record);
    return { record, blob };
  }

  // Tertiary Fallback: IndexedDB Blob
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

export async function exportCachedModelToDownloads(cacheKey: string): Promise<string> {
  const handle = await openCachedModelByKey(cacheKey);
  if (!handle) {
    throw new Error('Cached model file is no longer available on disk.');
  }
  const objectUrl = URL.createObjectURL(handle.blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = handle.record.fileName.endsWith('.litertlm')
    ? handle.record.fileName
    : `${handle.record.fileName}.litertlm`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
  return link.download;
}

export async function deleteCachedModel(cacheKey: string): Promise<void> {
  const record = await idbGetCachedModel(cacheKey);
  if (record?.storageBackend === 'opfs' && record.opfsFileName) {
    const dir = await getOpfsModelsDirectory();
    if (dir) {
      await dir.removeEntry(record.opfsFileName).catch(() => undefined);
    }
  } else if (record?.storageBackend === 'cache_api' && isCacheApiAvailable()) {
    const cache = await caches.open(CACHE_API_NAME);
    await cache.delete(getCacheApiKeyUrl(cacheKey)).catch(() => undefined);
  }
  await idbDeleteCachedModel(cacheKey);
}

export async function clearAllCachedModels(): Promise<void> {
  const all = await idbGetAllCachedModels();
  for (const item of all) {
    await deleteCachedModel(item.cacheKey);
  }
}
