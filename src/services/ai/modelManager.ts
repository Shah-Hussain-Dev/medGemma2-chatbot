import { MODEL_PRESETS } from '@/src/config/appConfig';
import { liteRtClient, runWebGpuDiagnostics } from '@/src/services/ai/litertClient';
import {
  clearAllCachedModels,
  deleteCachedModel,
  exportCachedModelToDownloads,
  getLocalStorageQuotaInfo,
  listCachedModels,
} from '@/src/services/storage/modelCacheService';
import { useModelStore } from '@/src/stores/modelStore';
import type { ModelRuntimeInfo } from '@/src/types/medical';

let activeAbortController: AbortController | null = null;

function normalizeModelError(error: unknown): string {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return 'Model download was cancelled by user.';
  }

  const rawMessage = error instanceof Error ? error.message : String(error);
  const lower = rawMessage.toLowerCase();

  if (lower.includes('401') || lower.includes('403') || lower.includes('unauthorized')) {
    return 'Access denied by Hugging Face (HTTP 401/403). MedGemma 2 E4B is a gated model—accept the HAI-DEF Terms of Use on Hugging Face and paste a valid Read token, or load a locally downloaded .litertlm file.';
  }

  if (lower.includes('quota') || lower.includes('disk') || lower.includes('no space')) {
    return 'Not enough free disk quota in browser storage to cache this multi-GB model locally. Free up laptop disk space, delete older cached models below, or disable local caching for this load.';
  }

  if (lower.includes('failed to fetch') || lower.includes('cors') || lower.includes('networkerror')) {
    return 'Network or CORS error while fetching the .litertlm artifact. Verify internet access, CORS headers, or load a cached / local .litertlm file directly from disk.';
  }

  if (
    lower.includes('out of memory') ||
    lower.includes('oom') ||
    lower.includes('allocation') ||
    lower.includes('device lost') ||
    lower.includes('wasm32')
  ) {
    return 'Insufficient browser GPU/WASM memory to load this quantized model. Close other heavy tabs, lower the context window in Settings, or switch to the lighter Gemma 4 E2B preset.';
  }

  return rawMessage || 'Unexpected error while initializing LiteRT-LM runtime.';
}

export async function refreshHardwareDiagnostics() {
  const diagnostics = await runWebGpuDiagnostics();
  useModelStore.getState().setDiagnostics(diagnostics);
  return diagnostics;
}

export async function refreshCachedModels() {
  const [models, quota] = await Promise.all([listCachedModels(), getLocalStorageQuotaInfo()]);
  useModelStore.getState().setCachedModels(models);
  useModelStore.getState().setStorageQuota(quota);
  return { models, quota };
}

export async function initializeSelectedModel(options?: {
  forceRedownload?: boolean;
}): Promise<ModelRuntimeInfo> {
  const store = useModelStore.getState();
  const { config, selectedLocalFile } = store;

  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }

  const controller = new AbortController();
  activeAbortController = controller;

  const preset = MODEL_PRESETS[config.sourceType];
  const displayName =
    config.sourceType === 'medgemma_local_file' && selectedLocalFile
      ? selectedLocalFile.name.replace(/\.litertlm$/i, '')
      : config.sourceType === 'custom_url'
        ? config.modelUrl.split('/').pop()?.replace(/\.litertlm$/i, '') || preset.shortLabel
        : preset.shortLabel;

  store.setErrorMessage(null);
  store.setStatus('initializing');

  try {
    const result = await liteRtClient.loadModel({
      sourceType: config.sourceType,
      displayName,
      modelUrl: config.modelUrl,
      accessToken: config.accessToken,
      localFile: selectedLocalFile,
      cacheModelLocally: config.cacheModelLocally,
      forceRedownload: options?.forceRedownload ?? false,
      enableVision: config.enableVision,
      maxNumTokens: config.maxNumTokens,
      maxNumImages: config.maxNumImages,
      signal: controller.signal,
      onStatusChange: (stage) => {
        useModelStore.getState().setStatus(stage);
      },
      onProgress: (progress) => {
        useModelStore.getState().setProgress(progress);
      },
    });

    activeAbortController = null;
    useModelStore.getState().setRuntimeInfo(result.runtimeInfo);
    useModelStore.getState().setStatus('ready');
    void refreshCachedModels();
    return result.runtimeInfo;
  } catch (err) {
    activeAbortController = null;
    const message = normalizeModelError(err);
    const wasAborted = err instanceof DOMException && err.name === 'AbortError';

    if (wasAborted) {
      useModelStore.getState().resetModelState();
    } else {
      useModelStore.getState().setRuntimeInfo(null);
      useModelStore.getState().setErrorMessage(message);
      useModelStore.getState().setStatus('error');
    }
    void refreshCachedModels();
    throw new Error(message);
  }
}

export async function initializeCachedModelByKey(cacheKey: string): Promise<ModelRuntimeInfo> {
  const store = useModelStore.getState();
  const { config, cachedModels } = store;
  const target = cachedModels.find((m) => m.cacheKey === cacheKey);

  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }

  const controller = new AbortController();
  activeAbortController = controller;

  store.setErrorMessage(null);
  store.setStatus('initializing');

  try {
    const result = await liteRtClient.loadModel({
      sourceType: target?.sourceType ?? 'medgemma_local_file',
      displayName: target?.displayName ?? 'Cached Model',
      cachedModelKey: cacheKey,
      enableVision: config.enableVision,
      maxNumTokens: config.maxNumTokens,
      maxNumImages: config.maxNumImages,
      signal: controller.signal,
      onStatusChange: (stage) => {
        useModelStore.getState().setStatus(stage);
      },
      onProgress: (progress) => {
        useModelStore.getState().setProgress(progress);
      },
    });

    activeAbortController = null;
    useModelStore.getState().setRuntimeInfo(result.runtimeInfo);
    useModelStore.getState().setStatus('ready');
    void refreshCachedModels();
    return result.runtimeInfo;
  } catch (err) {
    activeAbortController = null;
    const message = normalizeModelError(err);
    const wasAborted = err instanceof DOMException && err.name === 'AbortError';
    if (wasAborted) {
      useModelStore.getState().resetModelState();
    } else {
      useModelStore.getState().setRuntimeInfo(null);
      useModelStore.getState().setErrorMessage(message);
      useModelStore.getState().setStatus('error');
    }
    void refreshCachedModels();
    throw new Error(message);
  }
}

export async function removeCachedModelFromLaptop(cacheKey: string): Promise<void> {
  const activeRuntime = useModelStore.getState().runtimeInfo;
  if (activeRuntime?.cacheKey === cacheKey) {
    await unloadActiveModel();
  }
  await deleteCachedModel(cacheKey);
  await refreshCachedModels();
}

export async function exportCachedModelToLaptopDownloads(cacheKey: string): Promise<string> {
  return exportCachedModelToDownloads(cacheKey);
}

export async function clearAllCachedModelsFromLaptop(): Promise<void> {
  await unloadActiveModel();
  await clearAllCachedModels();
  await refreshCachedModels();
}

export function cancelModelDownload(): void {
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
}

export async function unloadActiveModel(): Promise<void> {
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
  await liteRtClient.unload();
  useModelStore.getState().resetModelState();
}
