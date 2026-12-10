import { create } from 'zustand';
import { APP_CONFIG, MODEL_PRESETS } from '@/src/config/appConfig';
import {
  idbGetMeta,
  idbSetMeta,
  type CachedModelRecord,
} from '@/src/services/storage/indexedDbService';
import type { StorageQuotaInfo } from '@/src/services/storage/modelCacheService';
import type {
  ModelLifecycleStatus,
  ModelProgressInfo,
  ModelRuntimeInfo,
  ModelSourceType,
  WebGpuDiagnostics,
} from '@/src/types/medical';

const LOCAL_PREFS_STORAGE_KEY = 'medgemma_ai_model_prefs_v1';
const IDB_PREFS_META_KEY = 'modelConfigPrefs';

export interface ModelConfigDraft {
  sourceType: ModelSourceType;
  modelUrl: string;
  accessToken: string;
  rememberTokenLocally: boolean;
  enableVision: boolean;
  cacheModelLocally: boolean;
  autoLoadCachedModel: boolean;
  maxNumTokens: number;
  maxNumImages: number;
  temperature: number;
  maxOutputTokens: number;
}

interface ModelStoreState {
  status: ModelLifecycleStatus;
  progress: ModelProgressInfo;
  runtimeInfo: ModelRuntimeInfo | null;
  errorMessage: string | null;
  diagnostics: WebGpuDiagnostics;
  config: ModelConfigDraft;
  selectedLocalFile: File | null;
  modelDialogOpen: boolean;
  cachedModels: CachedModelRecord[];
  storageQuota: StorageQuotaInfo | null;

  hydrateModelPrefs: () => Promise<void>;
  setStatus: (status: ModelLifecycleStatus) => void;
  setProgress: (progress: ModelProgressInfo) => void;
  setRuntimeInfo: (info: ModelRuntimeInfo | null) => void;
  setErrorMessage: (message: string | null) => void;
  setDiagnostics: (diagnostics: WebGpuDiagnostics) => void;
  updateConfig: (partial: Partial<ModelConfigDraft>) => void;
  setSourceType: (sourceType: ModelSourceType) => void;
  clearSavedAccessToken: () => void;
  setSelectedLocalFile: (file: File | null) => void;
  setModelDialogOpen: (open: boolean) => void;
  setCachedModels: (models: CachedModelRecord[]) => void;
  setStorageQuota: (quota: StorageQuotaInfo | null) => void;
  resetModelState: () => void;
}

const initialProgress: ModelProgressInfo = {
  percent: 0,
  loadedBytes: 0,
  totalBytes: null,
  stageMessage: 'No model loaded in WebGPU memory.',
};

const initialDiagnostics: WebGpuDiagnostics = {
  checked: false,
  supported: false,
  adapterName: null,
  vendor: null,
  architecture: null,
  maxBufferSizeMb: null,
  deviceMemoryGb: null,
  hardwareConcurrency: null,
  wasmSimdSupported: false,
  issues: [],
};

const defaultConfig: ModelConfigDraft = {
  sourceType: 'medgemma_hf',
  modelUrl: MODEL_PRESETS.medgemma_hf.modelUri,
  accessToken: '',
  rememberTokenLocally: true,
  enableVision: true,
  cacheModelLocally: true,
  autoLoadCachedModel: false,
  maxNumTokens: APP_CONFIG.defaultMaxNumTokens,
  maxNumImages: APP_CONFIG.defaultMaxNumImages,
  temperature: APP_CONFIG.defaultTemperature,
  maxOutputTokens: APP_CONFIG.defaultMaxOutputTokens,
};

function sanitizeConfigForStorage(config: ModelConfigDraft): ModelConfigDraft {
  return {
    ...config,
    accessToken: config.rememberTokenLocally ? config.accessToken.trim() : '',
  };
}

function readLocalStoragePrefs(): Partial<ModelConfigDraft> | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_PREFS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ModelConfigDraft>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function persistPrefs(config: ModelConfigDraft): void {
  const sanitized = sanitizeConfigForStorage(config);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(LOCAL_PREFS_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore storage quota errors
    }
  }
  void idbSetMeta(IDB_PREFS_META_KEY, sanitized).catch(() => undefined);
}

function getInitialConfig(): ModelConfigDraft {
  const saved = readLocalStoragePrefs();
  if (!saved) return defaultConfig;
  return {
    ...defaultConfig,
    ...saved,
  };
}

export const useModelStore = create<ModelStoreState>((set, get) => ({
  status: 'not_initialized',
  progress: initialProgress,
  runtimeInfo: null,
  errorMessage: null,
  diagnostics: initialDiagnostics,
  config: getInitialConfig(),
  selectedLocalFile: null,
  modelDialogOpen: false,
  cachedModels: [],
  storageQuota: null,

  hydrateModelPrefs: async () => {
    try {
      const fromIdb = await idbGetMeta<Partial<ModelConfigDraft>>(IDB_PREFS_META_KEY);
      if (fromIdb && typeof fromIdb === 'object') {
        const current = get().config;
        const merged: ModelConfigDraft = {
          ...defaultConfig,
          ...fromIdb,
          ...current,
          // Restore token from IndexedDB if localStorage didn't already hydrate one
          accessToken: current.accessToken || (fromIdb.rememberTokenLocally !== false ? fromIdb.accessToken ?? '' : ''),
        };
        set({ config: merged });
      }
    } catch {
      // Safe fallback to localStorage / defaults
    }
  },

  setStatus: (status) => set({ status }),
  setProgress: (progress) => set({ progress }),
  setRuntimeInfo: (runtimeInfo) => set({ runtimeInfo }),
  setErrorMessage: (errorMessage) => set({ errorMessage }),
  setDiagnostics: (diagnostics) => set({ diagnostics }),

  updateConfig: (partial) =>
    set((state) => {
      const nextConfig: ModelConfigDraft = { ...state.config, ...partial };
      persistPrefs(nextConfig);
      return { config: nextConfig };
    }),

  setSourceType: (sourceType) =>
    set((state) => {
      const nextConfig: ModelConfigDraft = {
        ...state.config,
        sourceType,
        modelUrl:
          sourceType === 'custom_url'
            ? state.config.sourceType === 'custom_url'
              ? state.config.modelUrl
              : ''
            : MODEL_PRESETS[sourceType].modelUri,
      };
      persistPrefs(nextConfig);
      return {
        config: nextConfig,
        errorMessage: null,
      };
    }),

  clearSavedAccessToken: () =>
    set((state) => {
      const nextConfig: ModelConfigDraft = {
        ...state.config,
        accessToken: '',
      };
      persistPrefs(nextConfig);
      return { config: nextConfig };
    }),

  setSelectedLocalFile: (selectedLocalFile) => set({ selectedLocalFile }),
  setModelDialogOpen: (modelDialogOpen) => set({ modelDialogOpen }),
  setCachedModels: (cachedModels) => set({ cachedModels }),
  setStorageQuota: (storageQuota) => set({ storageQuota }),
  resetModelState: () =>
    set({
      status: 'not_initialized',
      progress: initialProgress,
      runtimeInfo: null,
      errorMessage: null,
    }),
}));
