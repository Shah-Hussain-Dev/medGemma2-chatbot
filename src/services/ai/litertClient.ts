import {
  Backend,
  Engine,
  resolveModel,
  unloadLiteRtLm,
  type Conversation,
  type ConversationConfig,
  type EngineSettings,
  type ModelInput,
  type ModelSource,
} from '@litert-lm/core';
import { APP_CONFIG } from '@/src/config/appConfig';
import {
  buildModelCacheKey,
  findCachedModelForSource,
  openCachedModelByKey,
  saveLocalFileToCache,
  saveModelStreamToLocalCache,
} from '@/src/services/storage/modelCacheService';
import type {
  ModelProgressInfo,
  ModelRuntimeInfo,
  ModelSourceType,
  WebGpuDiagnostics,
} from '@/src/types/medical';

interface NavigatorGpuLike {
  gpu?: {
    requestAdapter: (options?: { powerPreference?: 'high-performance' | 'low-power' }) => Promise<{
      info?: {
        vendor?: string;
        architecture?: string;
        device?: string;
        description?: string;
      };
      limits?: {
        maxBufferSize?: number;
      };
    } | null>;
  };
  deviceMemory?: number;
  hardwareConcurrency?: number;
}

export interface LoadEngineParams {
  sourceType: ModelSourceType;
  displayName: string;
  modelUrl?: string;
  accessToken?: string;
  localFile?: File | null;
  cachedModelKey?: string | null;
  cacheModelLocally?: boolean;
  forceRedownload?: boolean;
  enableVision: boolean;
  maxNumTokens: number;
  maxNumImages: number;
  signal?: AbortSignal;
  onStatusChange: (stage: 'initializing' | 'downloading' | 'loading') => void;
  onProgress: (progress: ModelProgressInfo) => void;
}

export interface LoadedEngineResult {
  engine: Engine;
  runtimeInfo: ModelRuntimeInfo;
}

function checkWasmSimdSupport(): boolean {
  try {
    const simdProbe = new Uint8Array([
      0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0,
      253, 15, 253, 98, 11,
    ]);
    return WebAssembly.validate(simdProbe);
  } catch {
    return false;
  }
}

export async function runWebGpuDiagnostics(): Promise<WebGpuDiagnostics> {
  const nav = navigator as unknown as NavigatorGpuLike;
  const wasmSimdSupported = checkWasmSimdSupport();
  const deviceMemoryGb = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
  const hardwareConcurrency =
    typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null;

  const issues: string[] = [];

  if (!wasmSimdSupported) {
    issues.push('WebAssembly SIMD is unavailable in this browser.');
  }

  if (!nav.gpu) {
    issues.push(
      'WebGPU is not available in this browser. Use a recent Chromium-based browser (Chrome/Edge 121+) with hardware acceleration enabled.',
    );
    return {
      checked: true,
      supported: false,
      adapterName: null,
      vendor: null,
      architecture: null,
      maxBufferSizeMb: null,
      deviceMemoryGb,
      hardwareConcurrency,
      wasmSimdSupported,
      issues,
    };
  }

  try {
    const adapter = await nav.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) {
      issues.push(
        'No compatible WebGPU graphics adapter was detected. Check browser hardware acceleration or GPU drivers.',
      );
      return {
        checked: true,
        supported: false,
        adapterName: null,
        vendor: null,
        architecture: null,
        maxBufferSizeMb: null,
        deviceMemoryGb,
        hardwareConcurrency,
        wasmSimdSupported,
        issues,
      };
    }

    const maxBufferSizeBytes = adapter.limits?.maxBufferSize ?? null;
    const maxBufferSizeMb =
      maxBufferSizeBytes !== null ? Math.round(maxBufferSizeBytes / (1024 * 1024)) : null;

    if (deviceMemoryGb !== null && deviceMemoryGb < 8) {
      issues.push(
        `Detected ~${deviceMemoryGb} GB browser-reported RAM. MedGemma 2 E4B typically requires 4–5 GB of free active memory (12 GB+ system RAM recommended).`,
      );
    }

    const adapterName =
      adapter.info?.description || adapter.info?.device || adapter.info?.vendor || 'WebGPU Adapter';

    return {
      checked: true,
      supported: true,
      adapterName,
      vendor: adapter.info?.vendor ?? null,
      architecture: adapter.info?.architecture ?? null,
      maxBufferSizeMb,
      deviceMemoryGb,
      hardwareConcurrency,
      wasmSimdSupported,
      issues,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Unable to query WebGPU adapter.';
    issues.push(`WebGPU initialization probe failed: ${detail}`);
    return {
      checked: true,
      supported: false,
      adapterName: null,
      vendor: null,
      architecture: null,
      maxBufferSizeMb: null,
      deviceMemoryGb,
      hardwareConcurrency,
      wasmSimdSupported,
      issues,
    };
  }
}

function createProgressTrackedStream(
  sourceStream: ReadableStream<Uint8Array>,
  totalBytes: number | null,
  stageMessage: string,
  onProgress: (progress: ModelProgressInfo) => void,
): ReadableStream<Uint8Array> {
  let loadedBytes = 0;
  let lastEmitAt = 0;

  const transform = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      loadedBytes += chunk.byteLength;
      const now = performance.now();
      if (now - lastEmitAt >= 120 || (totalBytes !== null && loadedBytes >= totalBytes)) {
        lastEmitAt = now;
        const percent =
          totalBytes && totalBytes > 0
            ? Math.min(99, Math.round((loadedBytes / totalBytes) * 100))
            : 0;
        onProgress({
          percent,
          loadedBytes,
          totalBytes,
          stageMessage,
        });
      }
      controller.enqueue(chunk);
    },
    flush() {
      onProgress({
        percent: 100,
        loadedBytes,
        totalBytes: totalBytes ?? loadedBytes,
        stageMessage: 'Compiling model shaders on WebGPU...',
      });
    },
  });

  return sourceStream.pipeThrough(transform);
}

function isVisionUnsupportedError(error: unknown): boolean {
  const message = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    message.includes('vision') ||
    message.includes('image encoder') ||
    message.includes('modality') ||
    message.includes('tf_lite_vision')
  );
}

export class LiteRtLmClient {
  private engine: Engine | null = null;
  private activeConversation: Conversation | null = null;
  private runtimeInfo: ModelRuntimeInfo | null = null;

  public getEngine(): Engine | null {
    return this.engine;
  }

  public getRuntimeInfo(): ModelRuntimeInfo | null {
    return this.runtimeInfo;
  }

  public isReady(): boolean {
    return this.engine !== null;
  }

  public async loadModel(params: LoadEngineParams): Promise<LoadedEngineResult> {
    await this.unload();

    params.onStatusChange('initializing');
    params.onProgress({
      percent: 0,
      loadedBytes: 0,
      totalBytes: null,
      stageMessage: 'Checking WebGPU capabilities and laptop model cache...',
    });

    const diagnostics = await runWebGpuDiagnostics();
    if (!diagnostics.supported) {
      throw new Error(
        diagnostics.issues[0] ??
          'WebGPU is unavailable in this browser. Local LiteRT-LM execution requires WebGPU.',
      );
    }

    let resolvedUrl: string | null = null;
    let resolvedFileName: string | null = null;
    let loadedFromCache = false;
    let activeCacheKey: string | null = null;
    let cachedSizeBytes: number | null = null;
    let modelBlobOrFile: Blob | null = null;
    let rawModelInput: ModelInput | null = null;
    let effectiveDisplayName = params.displayName;
    let effectiveSourceType = params.sourceType;

    // Path 1: Direct offline load from a known cached model key on laptop disk
    if (params.cachedModelKey) {
      const cached = await openCachedModelByKey(params.cachedModelKey);
      if (!cached) {
        throw new Error(
          'Cached model file could not be found on disk. Please re-download or select the .litertlm file again.',
        );
      }

      loadedFromCache = true;
      activeCacheKey = cached.record.cacheKey;
      cachedSizeBytes = cached.blob.size;
      resolvedFileName = cached.record.fileName;
      resolvedUrl = cached.record.modelUrl;
      effectiveDisplayName = cached.record.displayName;
      effectiveSourceType = cached.record.sourceType;
      modelBlobOrFile = cached.blob;

      params.onStatusChange('loading');
      params.onProgress({
        percent: 55,
        loadedBytes: cached.blob.size,
        totalBytes: cached.blob.size,
        stageMessage: `Loaded ${cached.record.fileName} from laptop cache (0 B downloaded). Initializing WebGPU...`,
      });
    } else if (params.sourceType === 'medgemma_local_file') {
      // Path 2: User-picked local .litertlm file (optionally persisted to OPFS for instant reload)
      if (!params.localFile) {
        throw new Error('Select a local .litertlm model file before initializing.');
      }
      if (!params.localFile.name.toLowerCase().endsWith('.litertlm')) {
        throw new Error(
          'Unsupported model artifact. Please choose a valid .litertlm quantized bundle.',
        );
      }

      resolvedFileName = params.localFile.name;
      cachedSizeBytes = params.localFile.size;

      if (params.cacheModelLocally !== false) {
        params.onStatusChange('loading');
        params.onProgress({
          percent: 5,
          loadedBytes: 0,
          totalBytes: params.localFile.size,
          stageMessage: `Saving ${params.localFile.name} to laptop storage for instant offline reuse...`,
        });

        try {
          const saved = await saveLocalFileToCache(
            params.localFile,
            params.displayName,
            (loadedBytes, totalBytes) => {
              const pct =
                totalBytes && totalBytes > 0
                  ? Math.min(82, Math.round((loadedBytes / totalBytes) * 82))
                  : 0;
              params.onProgress({
                percent: pct,
                loadedBytes,
                totalBytes,
                stageMessage: `Saving ${params.localFile!.name} to laptop storage...`,
              });
            },
            params.signal,
          );
          modelBlobOrFile = saved.blob;
          activeCacheKey = saved.record.cacheKey;
          cachedSizeBytes = saved.blob.size;
        } catch (cacheErr) {
          if (cacheErr instanceof DOMException && cacheErr.name === 'AbortError') {
            throw cacheErr;
          }
          modelBlobOrFile = params.localFile;
        }
      } else {
        modelBlobOrFile = params.localFile;
      }

      params.onStatusChange('loading');
      params.onProgress({
        percent: 88,
        loadedBytes: cachedSizeBytes,
        totalBytes: cachedSizeBytes,
        stageMessage: `Compiling ${params.localFile.name} on WebGPU (zero-copy disk read)...`,
      });
    } else {
      // Path 3: Hugging Face URI or custom HTTPS URL — ALWAYS check laptop cache FIRST before any network call!
      const targetUrl = params.modelUrl?.trim();
      if (!targetUrl) {
        throw new Error('Provide a Hugging Face URI (hf://...) or direct .litertlm HTTPS URL.');
      }

      if (!params.forceRedownload) {
        const quickHit = await findCachedModelForSource({
          candidateKeys: [buildModelCacheKey({ modelUrl: targetUrl })],
          modelUrl: targetUrl,
          sourceType: params.sourceType,
        });
        if (quickHit) {
          loadedFromCache = true;
          activeCacheKey = quickHit.record.cacheKey;
          cachedSizeBytes = quickHit.blob.size;
          resolvedFileName = quickHit.record.fileName;
          resolvedUrl = quickHit.record.modelUrl;
          effectiveDisplayName = quickHit.record.displayName;
          modelBlobOrFile = quickHit.blob;

          params.onStatusChange('loading');
          params.onProgress({
            percent: 60,
            loadedBytes: quickHit.blob.size,
            totalBytes: quickHit.blob.size,
            stageMessage: `Found ${quickHit.record.fileName} saved on your laptop — skipping download & loading into WebGPU...`,
          });
        }
      }

      if (!modelBlobOrFile) {
        const token = params.accessToken?.trim();
        const inputToResolve: ModelInput = token
          ? ({ url: targetUrl, accessToken: token } satisfies ModelSource)
          : targetUrl;

        params.onProgress({
          percent: 2,
          loadedBytes: 0,
          totalBytes: null,
          stageMessage: targetUrl.startsWith('hf://')
            ? 'Resolving Hugging Face .litertlm artifact...'
            : 'Inspecting remote .litertlm artifact...',
        });

        const resolved = await resolveModel(inputToResolve, {
          backend: Backend.GPU,
          signal: params.signal,
        });

        const resolvedModelUrl =
          typeof resolved.model === 'string'
            ? resolved.model
            : typeof resolved.model === 'object' && 'url' in resolved.model
              ? resolved.model.url
              : targetUrl;

        const sha256 = resolved.huggingFace?.source.sha256 ?? null;
        resolvedUrl = resolvedModelUrl;
        resolvedFileName =
          resolved.huggingFace?.path ??
          resolvedModelUrl.split('/').pop()?.split('?')[0] ??
          'model.litertlm';

        const cacheKey = buildModelCacheKey({
          sha256,
          resolvedUrl: resolvedModelUrl,
          modelUrl: targetUrl,
        });

        // Second cache check using resolved SHA-256 / resolved URL / exact filename
        if (!params.forceRedownload) {
          const resolvedHit = await findCachedModelForSource({
            candidateKeys: [
              cacheKey,
              buildModelCacheKey({ resolvedUrl: resolvedModelUrl }),
              buildModelCacheKey({ modelUrl: targetUrl }),
            ],
            modelUrl: targetUrl,
            sourceType: params.sourceType,
            fileName: resolvedFileName,
          });

          if (resolvedHit) {
            loadedFromCache = true;
            activeCacheKey = resolvedHit.record.cacheKey;
            cachedSizeBytes = resolvedHit.blob.size;
            modelBlobOrFile = resolvedHit.blob;

            params.onStatusChange('loading');
            params.onProgress({
              percent: 60,
              loadedBytes: resolvedHit.blob.size,
              totalBytes: resolvedHit.blob.size,
              stageMessage: `Verified ${resolvedHit.record.fileName} in laptop cache — skipping download & loading into WebGPU...`,
            });
          }
        }

        if (!modelBlobOrFile) {
          params.onStatusChange('downloading');
          const expectedSize = resolved.huggingFace?.source.size ?? null;
          params.onProgress({
            percent: 3,
            loadedBytes: 0,
            totalBytes: expectedSize,
            stageMessage:
              params.cacheModelLocally !== false
                ? `Downloading ${resolvedFileName} once & saving to laptop storage...`
                : `Downloading ${resolvedFileName}...`,
          });

          const headers = new Headers();
          if (token) {
            headers.set('Authorization', `Bearer ${token}`);
          }

          const response = await fetch(resolvedModelUrl, {
            method: 'GET',
            headers,
            signal: params.signal,
          });

          if (!response.ok) {
            if (response.status === 401 || response.status === 403) {
              throw new Error(
                'Access denied (HTTP 401/403). MedGemma 2 E4B is a gated Hugging Face model—accept the HAI-DEF Terms of Use on Hugging Face and provide a valid Read access token, or load a locally downloaded .litertlm file.',
              );
            }
            if (response.status === 404) {
              throw new Error(
                `Model artifact not found (HTTP 404) at ${resolvedModelUrl}. Verify the repository path or URL.`,
              );
            }
            throw new Error(`Failed to fetch model artifact (HTTP ${response.status}).`);
          }

          if (!response.body) {
            throw new Error('Browser did not expose a readable download stream for this model URL.');
          }

          const headerLength = response.headers.get('content-length');
          const parsedHeaderLen = headerLength ? Number.parseInt(headerLength, 10) : null;
          const totalBytes =
            (parsedHeaderLen && Number.isFinite(parsedHeaderLen) ? parsedHeaderLen : null) ??
            expectedSize;

          if (params.cacheModelLocally !== false) {
            const saved = await saveModelStreamToLocalCache({
              cacheKey,
              displayName: params.displayName,
              fileName: resolvedFileName,
              sourceType: params.sourceType,
              modelUrl: targetUrl,
              sha256,
              totalBytes,
              stream: response.body,
              signal: params.signal,
              onProgress: (loadedBytes, total) => {
                const percent =
                  total && total > 0 ? Math.min(86, Math.round((loadedBytes / total) * 86)) : 0;
                params.onProgress({
                  percent,
                  loadedBytes,
                  totalBytes: total,
                  stageMessage: `Downloading once & saving ${resolvedFileName} to laptop storage...`,
                });
              },
            });

            activeCacheKey = saved.record.cacheKey;
            cachedSizeBytes = saved.blob.size;
            modelBlobOrFile = saved.blob;

            params.onStatusChange('loading');
            params.onProgress({
              percent: 90,
              loadedBytes: saved.blob.size,
              totalBytes: saved.blob.size,
              stageMessage: `Saved permanently to laptop storage! Compiling ${resolvedFileName} on WebGPU...`,
            });
          } else {
            rawModelInput = createProgressTrackedStream(
              response.body,
              totalBytes,
              `Downloading ${resolvedFileName}...`,
              params.onProgress,
            );
          }
        }
      }
    }

    // Pass Blob/File directly to Engine.create so LiteRT-LM uses BlobDataStreamWrapper
    // (fast random-access 16 MB disk slices instead of sequential stream re-buffering!)
    const modelForEngine: ModelInput = modelBlobOrFile ?? rawModelInput!;
    if (!modelForEngine) {
      throw new Error('No model artifact available to initialize LiteRT-LM.');
    }

    const baseSettings: EngineSettings = {
      model: modelForEngine,
      backend: Backend.GPU,
      mainExecutorSettings: {
        maxNumTokens: params.maxNumTokens || APP_CONFIG.defaultMaxNumTokens,
        maxNumImages: params.enableVision
          ? params.maxNumImages || APP_CONFIG.defaultMaxNumImages
          : 0,
      },
      ...(params.enableVision ? { visionBackend: Backend.GPU } : {}),
    };

    let visionSupported = params.enableVision;
    let engine: Engine;

    try {
      engine = await Engine.create(baseSettings);
    } catch (primaryError) {
      if (params.enableVision && isVisionUnsupportedError(primaryError)) {
        visionSupported = false;
        params.onStatusChange('loading');
        params.onProgress({
          percent: 92,
          loadedBytes: cachedSizeBytes ?? 0,
          totalBytes: cachedSizeBytes,
          stageMessage:
            'Vision encoder not found in bundle; initializing text-only medical inference from disk...',
        });

        if (modelBlobOrFile) {
          engine = await Engine.create({
            model: modelBlobOrFile,
            backend: Backend.GPU,
            mainExecutorSettings: {
              maxNumTokens: params.maxNumTokens || APP_CONFIG.defaultMaxNumTokens,
            },
          });
        } else if (resolvedUrl) {
          const token = params.accessToken?.trim();
          engine = await Engine.create({
            model: token ? { url: resolvedUrl, accessToken: token } : resolvedUrl,
            backend: Backend.GPU,
            mainExecutorSettings: {
              maxNumTokens: params.maxNumTokens || APP_CONFIG.defaultMaxNumTokens,
            },
          });
        } else {
          throw primaryError;
        }
      } else {
        throw primaryError;
      }
    }

    this.engine = engine;
    const runtimeInfo: ModelRuntimeInfo = {
      sourceType: effectiveSourceType,
      displayName: effectiveDisplayName,
      resolvedFileName,
      resolvedUrl,
      backendLabel: loadedFromCache
        ? 'WebGPU (Loaded from Laptop Cache)'
        : activeCacheKey
          ? 'WebGPU (Saved to Laptop Cache)'
          : 'WebGPU (On-Device)',
      visionSupported,
      maxNumTokens: params.maxNumTokens || APP_CONFIG.defaultMaxNumTokens,
      maxNumImages: visionSupported ? params.maxNumImages || APP_CONFIG.defaultMaxNumImages : 0,
      executionMode: 'local_webgpu',
      loadedAt: Date.now(),
      loadedFromCache,
      cacheKey: activeCacheKey,
      cachedSizeBytes,
    };
    this.runtimeInfo = runtimeInfo;

    params.onProgress({
      percent: 100,
      loadedBytes: cachedSizeBytes ?? 0,
      totalBytes: cachedSizeBytes,
      stageMessage: loadedFromCache
        ? visionSupported
          ? 'Ready from laptop cache (0 B downloaded · text + vision).'
          : 'Ready from laptop cache (0 B downloaded · text-only).'
        : visionSupported
          ? 'Saved locally & ready on WebGPU (text + vision enabled).'
          : 'Saved locally & ready on WebGPU (text-only bundle).',
    });

    return { engine, runtimeInfo };
  }

  public async createConversation(config?: ConversationConfig): Promise<Conversation> {
    if (!this.engine) {
      throw new Error('Model engine is not initialized. Load a model first.');
    }
    await this.disposeConversation();
    this.activeConversation = await this.engine.createConversation(config);
    return this.activeConversation;
  }

  public async createStandaloneConversation(config?: ConversationConfig): Promise<Conversation> {
    if (!this.engine) {
      throw new Error('Model engine is not initialized. Load a model first.');
    }
    await this.disposeConversation();
    return this.engine.createConversation(config);
  }

  public getActiveConversation(): Conversation | null {
    return this.activeConversation;
  }

  public setActiveConversation(conversation: Conversation | null): void {
    this.activeConversation = conversation;
  }

  public async disposeConversation(): Promise<void> {
    if (this.activeConversation) {
      const target = this.activeConversation;
      this.activeConversation = null;
      try {
        await target.delete();
      } catch {
        // Ignore cleanup errors if already deleted
      }
    }
  }

  public async unload(): Promise<void> {
    await this.disposeConversation();
    if (this.engine) {
      const target = this.engine;
      this.engine = null;
      this.runtimeInfo = null;
      try {
        await target.delete();
      } catch {
        // Ignore deletion errors during teardown
      }
    }
  }

  public hardResetRuntime(): void {
    this.activeConversation = null;
    this.engine = null;
    this.runtimeInfo = null;
    try {
      unloadLiteRtLm();
    } catch {
      // Safe no-op
    }
  }
}

export const liteRtClient = new LiteRtLmClient();
