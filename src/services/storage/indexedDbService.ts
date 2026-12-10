import type {
  ConversationThread,
  ModelSourceType,
  UploadedMedicalDocument,
} from '@/src/types/medical';

const DB_NAME = 'medgemma_ai_local_db';
const DB_VERSION = 1;

export const STORE_CONVERSATIONS = 'conversations';
export const STORE_DOCUMENTS = 'documents';
export const STORE_CACHED_MODELS = 'cached_models';
export const STORE_MODEL_BLOBS = 'model_blobs';
export const STORE_APP_META = 'app_meta';

export interface CachedModelRecord {
  cacheKey: string;
  displayName: string;
  fileName: string;
  sourceType: ModelSourceType;
  modelUrl: string | null;
  sha256: string | null;
  sizeBytes: number;
  cachedAt: number;
  lastUsedAt: number;
  storageBackend: 'opfs' | 'cache_api' | 'indexeddb';
  opfsFileName: string | null;
}

export interface PersistedDocumentRecord extends Omit<UploadedMedicalDocument, 'previewUrl'> {
  previewUrl: null;
}

interface AppMetaEntry<T = unknown> {
  key: string;
  value: T;
}

let dbPromise: Promise<IDBDatabase> | null = null;

export function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

export function openMedGemmaDb(): Promise<IDBDatabase> {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(new Error('IndexedDB is not supported in this browser.'));
  }

  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_CONVERSATIONS)) {
        db.createObjectStore(STORE_CONVERSATIONS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_DOCUMENTS)) {
        db.createObjectStore(STORE_DOCUMENTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_CACHED_MODELS)) {
        db.createObjectStore(STORE_CACHED_MODELS, { keyPath: 'cacheKey' });
      }
      if (!db.objectStoreNames.contains(STORE_MODEL_BLOBS)) {
        db.createObjectStore(STORE_MODEL_BLOBS, { keyPath: 'cacheKey' });
      }
      if (!db.objectStoreNames.contains(STORE_APP_META)) {
        db.createObjectStore(STORE_APP_META, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Failed to open MedGemma IndexedDB storage.'));
    };
  });

  return dbPromise;
}

function runRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'));
  });
}

function waitForTransaction(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
  });
}

// --- Conversations CRUD ---

export async function idbGetAllConversations(): Promise<ConversationThread[]> {
  if (!isIndexedDbAvailable()) return [];
  const db = await openMedGemmaDb();
  const tx = db.transaction(STORE_CONVERSATIONS, 'readonly');
  const items = await runRequest<ConversationThread[]>(
    tx.objectStore(STORE_CONVERSATIONS).getAll(),
  );
  return items.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function idbSaveConversation(conversation: ConversationThread): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await openMedGemmaDb();
  const tx = db.transaction(STORE_CONVERSATIONS, 'readwrite');
  // Never store transient streaming flags as true on disk
  const sanitized: ConversationThread = {
    ...conversation,
    messages: conversation.messages.map((m) => ({
      ...m,
      isStreaming: false,
      attachments: m.attachments.map((att) => ({
        ...att,
        previewUrl: null,
      })),
    })),
  };
  tx.objectStore(STORE_CONVERSATIONS).put(sanitized);
  await waitForTransaction(tx);
}

export async function idbDeleteConversation(id: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await openMedGemmaDb();
  const tx = db.transaction(STORE_CONVERSATIONS, 'readwrite');
  tx.objectStore(STORE_CONVERSATIONS).delete(id);
  await waitForTransaction(tx);
}

export async function idbClearAllConversationsAndDocuments(): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await openMedGemmaDb();
  const tx = db.transaction([STORE_CONVERSATIONS, STORE_DOCUMENTS, STORE_APP_META], 'readwrite');
  tx.objectStore(STORE_CONVERSATIONS).clear();
  tx.objectStore(STORE_DOCUMENTS).clear();
  tx.objectStore(STORE_APP_META).delete('activeConversationId');
  await waitForTransaction(tx);
}

// --- Documents CRUD ---

export async function idbGetAllDocuments(): Promise<UploadedMedicalDocument[]> {
  if (!isIndexedDbAvailable()) return [];
  const db = await openMedGemmaDb();
  const tx = db.transaction(STORE_DOCUMENTS, 'readonly');
  const rawDocs = await runRequest<PersistedDocumentRecord[]>(
    tx.objectStore(STORE_DOCUMENTS).getAll(),
  );

  return rawDocs.map((doc) => {
    let previewUrl: string | null = null;
    if (doc.kind === 'image' && doc.imageBytes && doc.imageBytes.byteLength > 0) {
      const copy = new Uint8Array(doc.imageBytes.byteLength);
      copy.set(doc.imageBytes);
      const blob = new Blob([copy], { type: doc.mimeType || 'image/png' });
      previewUrl = URL.createObjectURL(blob);
    }
    return {
      ...doc,
      previewUrl,
    };
  });
}

export async function idbSaveDocument(doc: UploadedMedicalDocument): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await openMedGemmaDb();
  const tx = db.transaction(STORE_DOCUMENTS, 'readwrite');
  const record: PersistedDocumentRecord = {
    ...doc,
    previewUrl: null,
  };
  tx.objectStore(STORE_DOCUMENTS).put(record);
  await waitForTransaction(tx);
}

export async function idbDeleteDocument(id: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await openMedGemmaDb();
  const tx = db.transaction(STORE_DOCUMENTS, 'readwrite');
  tx.objectStore(STORE_DOCUMENTS).delete(id);
  await waitForTransaction(tx);
}

// --- Cached Model Metadata & Fallback Blob Store ---

export async function idbGetAllCachedModels(): Promise<CachedModelRecord[]> {
  if (!isIndexedDbAvailable()) return [];
  const db = await openMedGemmaDb();
  const tx = db.transaction(STORE_CACHED_MODELS, 'readonly');
  const items = await runRequest<CachedModelRecord[]>(
    tx.objectStore(STORE_CACHED_MODELS).getAll(),
  );
  return items.sort((a, b) => b.lastUsedAt - a.lastUsedAt);
}

export async function idbGetCachedModel(cacheKey: string): Promise<CachedModelRecord | null> {
  if (!isIndexedDbAvailable()) return null;
  const db = await openMedGemmaDb();
  const tx = db.transaction(STORE_CACHED_MODELS, 'readonly');
  const result = await runRequest<CachedModelRecord | undefined>(
    tx.objectStore(STORE_CACHED_MODELS).get(cacheKey),
  );
  return result ?? null;
}

export async function idbPutCachedModel(record: CachedModelRecord): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await openMedGemmaDb();
  const tx = db.transaction(STORE_CACHED_MODELS, 'readwrite');
  tx.objectStore(STORE_CACHED_MODELS).put(record);
  await waitForTransaction(tx);
}

export async function idbDeleteCachedModel(cacheKey: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await openMedGemmaDb();
  const tx = db.transaction([STORE_CACHED_MODELS, STORE_MODEL_BLOBS], 'readwrite');
  tx.objectStore(STORE_CACHED_MODELS).delete(cacheKey);
  tx.objectStore(STORE_MODEL_BLOBS).delete(cacheKey);
  await waitForTransaction(tx);
}

export async function idbPutModelBlob(cacheKey: string, blob: Blob): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await openMedGemmaDb();
  const tx = db.transaction(STORE_MODEL_BLOBS, 'readwrite');
  tx.objectStore(STORE_MODEL_BLOBS).put({ cacheKey, blob });
  await waitForTransaction(tx);
}

export async function idbGetModelBlob(cacheKey: string): Promise<Blob | null> {
  if (!isIndexedDbAvailable()) return null;
  const db = await openMedGemmaDb();
  const tx = db.transaction(STORE_MODEL_BLOBS, 'readonly');
  const entry = await runRequest<{ cacheKey: string; blob: Blob } | undefined>(
    tx.objectStore(STORE_MODEL_BLOBS).get(cacheKey),
  );
  return entry?.blob ?? null;
}

// --- App Meta ---

export async function idbGetMeta<T>(key: string): Promise<T | null> {
  if (!isIndexedDbAvailable()) return null;
  const db = await openMedGemmaDb();
  const tx = db.transaction(STORE_APP_META, 'readonly');
  const entry = await runRequest<AppMetaEntry<T> | undefined>(
    tx.objectStore(STORE_APP_META).get(key),
  );
  return entry ? entry.value : null;
}

export async function idbSetMeta<T>(key: string, value: T): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await openMedGemmaDb();
  const tx = db.transaction(STORE_APP_META, 'readwrite');
  tx.objectStore(STORE_APP_META).put({ key, value } satisfies AppMetaEntry<T>);
  await waitForTransaction(tx);
}
