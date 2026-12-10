import { create } from 'zustand';
import { APP_CONFIG, MODEL_PRESETS } from '@/src/config/appConfig';
import type { CachedModelRecord } from '@/src/services/storage/indexedDbService';
import type { StorageQuotaInfo } from '@/src/services/storage/modelCacheService';
import type {
  ModelLifecycleStatus,
  ModelProgressInfo,
  ModelRuntimeInfo,
  ModelSourceType,
  WebGpuDiagnostics,
} from '@/src/types/medical';

export interface ModelConfigDraft {
  sourceType: ModelSourceType;
  modelUrl: string;
  accessToken: string;
  enableVision: boolean;
  cacheModelLocally: boolean;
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

  setStatus: (status: ModelLifecycleStatus) => void;
  setProgress: (progress: ModelProgressInfo) => void;
  setRuntimeInfo: (info: ModelRuntimeInfo | null) => void;
  setErrorMessage: (message: string | null) => void;
  setDiagnostics: (diagnostics: WebGpuDiagnostics) => void;
  updateConfig: (partial: Partial<ModelConfigDraft>) => void;
  setSourceType: (sourceType: ModelSourceType) => void;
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

const initialConfig: ModelConfigDraft = {
  sourceType: 'medgemma_hf',
  modelUrl: MODEL_PRESETS.medgemma_hf.modelUri,
  accessToken: '',
  enableVision: true,
  cacheModelLocally: true,
  maxNumTokens: APP_CONFIG.defaultMaxNumTokens,
  maxNumImages: APP_CONFIG.defaultMaxNumImages,
  temperature: APP_CONFIG.defaultTemperature,
  maxOutputTokens: APP_CONFIG.defaultMaxOutputTokens,
};

export const useModelStore = create<ModelStoreState>((set) => ({
  status: 'not_initialized',
  progress: initialProgress,
  runtimeInfo: null,
  errorMessage: null,
  diagnostics: initialDiagnostics,
  config: initialConfig,
  selectedLocalFile: null,
  modelDialogOpen: false,
  cachedModels: [],
  storageQuota: null,

  setStatus: (status) => set({ status }),
  setProgress: (progress) => set({ progress }),
  setRuntimeInfo: (runtimeInfo) => set({ runtimeInfo }),
  setErrorMessage: (errorMessage) => set({ errorMessage }),
  setDiagnostics: (diagnostics) => set({ diagnostics }),
  updateConfig: (partial) =>
    set((state) => ({
      config: { ...state.config, ...partial },
    })),
  setSourceType: (sourceType) =>
    set((state) => ({
      config: {
        ...state.config,
        sourceType,
        modelUrl:
          sourceType === 'custom_url'
            ? state.config.sourceType === 'custom_url'
              ? state.config.modelUrl
              : ''
            : MODEL_PRESETS[sourceType].modelUri,
      },
      errorMessage: null,
    })),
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
