import { useEffect } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  HardDrive,
  HardDriveDownload,
  KeyRound,
  Play,
  Power,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { MODEL_PRESETS, MODEL_STATUS_LABELS } from '@/src/config/appConfig';
import { Button } from '@/src/components/ui/button';
import { Progress } from '@/src/components/ui/progress';
import { Separator } from '@/src/components/ui/separator';
import { Switch } from '@/src/components/ui/switch';
import {
  resetInferenceSessionBinding,
  stopActiveGeneration,
} from '@/src/services/ai/inferenceService';
import {
  cancelModelDownload,
  clearAllCachedModelsFromLaptop,
  exportCachedModelToLaptopDownloads,
  initializeCachedModelByKey,
  refreshCachedModels,
  refreshHardwareDiagnostics,
  removeCachedModelFromLaptop,
  unloadActiveModel,
} from '@/src/services/ai/modelManager';
import { useChatStore } from '@/src/stores/chatStore';
import { useModelStore } from '@/src/stores/modelStore';
import { formatBytes, formatDateTime, formatRelativeTime } from '@/src/utils/format';

function formatStorageBackendLabel(backend: 'opfs' | 'cache_api' | 'indexeddb'): string {
  if (backend === 'opfs') return 'OPFS';
  if (backend === 'cache_api') return 'Cache Storage';
  return 'IndexedDB';
}

function maskToken(token: string): string {
  const trimmed = token.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function SettingsPage() {
  const status = useModelStore((s) => s.status);
  const progress = useModelStore((s) => s.progress);
  const runtimeInfo = useModelStore((s) => s.runtimeInfo);
  const errorMessage = useModelStore((s) => s.errorMessage);
  const diagnostics = useModelStore((s) => s.diagnostics);
  const config = useModelStore((s) => s.config);
  const cachedModels = useModelStore((s) => s.cachedModels);
  const storageQuota = useModelStore((s) => s.storageQuota);
  const updateConfig = useModelStore((s) => s.updateConfig);
  const clearSavedAccessToken = useModelStore((s) => s.clearSavedAccessToken);
  const setModelDialogOpen = useModelStore((s) => s.setModelDialogOpen);

  const conversationsCount = useChatStore((s) => s.conversations.length);
  const documentsCount = useChatStore((s) => Object.keys(s.documents).length);
  const clearAllSessionData = useChatStore((s) => s.clearAllSessionData);

  useEffect(() => {
    if (!diagnostics.checked) {
      void refreshHardwareDiagnostics();
    }
    void refreshCachedModels();
  }, [diagnostics.checked]);

  const isBusy =
    status === 'initializing' || status === 'downloading' || status === 'loading';

  const handleUnload = async () => {
    stopActiveGeneration();
    resetInferenceSessionBinding();
    await unloadActiveModel();
    toast.success('Model unloaded and WebGPU buffers released.');
  };

  const handleLoadCached = async (cacheKey: string) => {
    try {
      const info = await initializeCachedModelByKey(cacheKey);
      toast.success(`Loaded ${info.displayName} from local laptop storage.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load cached model.';
      toast.error(msg);
    }
  };

  const handleExportCached = async (cacheKey: string) => {
    try {
      const fileName = await exportCachedModelToLaptopDownloads(cacheKey);
      toast.success(`Exported "${fileName}" to your laptop Downloads folder.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to export cached model.';
      toast.error(msg);
    }
  };

  const handleDeleteCached = async (cacheKey: string, name: string) => {
    await removeCachedModelFromLaptop(cacheKey);
    toast.success(`Deleted "${name}" from laptop cache.`);
  };

  const handleClearAllCachedModels = async () => {
    await clearAllCachedModelsFromLaptop();
    toast.success('Cleared all cached .litertlm models from laptop storage.');
  };

  const handleClearSavedToken = () => {
    clearSavedAccessToken();
    toast.success('Cleared saved Hugging Face token from local storage.');
  };

  const handleWipeConversations = () => {
    stopActiveGeneration();
    resetInferenceSessionBinding();
    clearAllSessionData();
    toast.success('Deleted all conversations and uploaded reports from browser IndexedDB.');
  };

  const primaryCacheBackendName = storageQuota?.opfsSupported
    ? 'Origin Private File System (OPFS)'
    : storageQuota?.cacheApiSupported
      ? 'Browser Cache Storage'
      : 'Browser IndexedDB';

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-3xl space-y-8">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
            Model &amp; Local Storage Settings
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage on-device LiteRT-LM execution, laptop-cached `.litertlm` model weights, saved
            Hugging Face credentials, and browser IndexedDB conversation storage.
          </p>
        </div>

        {/* Active Model Lifecycle Section */}
        <section className="space-y-4 rounded-xl border border-border bg-background p-5">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-primary">
                <Cpu className="h-4 w-4" />
              </div>
              <div>
                <h2 className="font-display text-sm font-semibold text-foreground">
                  LiteRT-LM Model Runtime
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  State:{' '}
                  <strong className="font-semibold text-foreground">
                    {MODEL_STATUS_LABELS[status]}
                  </strong>
                  {' · '}Selected preset: {MODEL_PRESETS[config.sourceType].label}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {isBusy ? (
                <Button type="button" variant="outline" size="sm" onClick={cancelModelDownload}>
                  Cancel
                </Button>
              ) : (
                <>
                  {runtimeInfo && (
                    <Button type="button" variant="outline" size="sm" onClick={handleUnload}>
                      <Power className="h-3.5 w-3.5" />
                      <span>Unload</span>
                    </Button>
                  )}
                  <Button type="button" size="sm" onClick={() => setModelDialogOpen(true)}>
                    {runtimeInfo ? 'Change / Reload Model' : 'Load Local Model'}
                  </Button>
                </>
              )}
            </div>
          </div>

          {isBusy && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">{progress.stageMessage}</span>
                <span className="font-mono tabular-nums text-primary">{progress.percent}%</span>
              </div>
              <Progress value={progress.percent} />
              {progress.loadedBytes > 0 && (
                <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {formatBytes(progress.loadedBytes)}
                  {progress.totalBytes ? ` / ${formatBytes(progress.totalBytes)}` : ''}
                </p>
              )}
            </div>
          )}

          {status === 'error' && errorMessage && (
            <div className="rounded-lg border border-red-200 bg-red-50/50 p-3 text-xs text-clinical-abnormal">
              <p className="font-semibold">Runtime error</p>
              <p className="mt-1 text-slate-700">{errorMessage}</p>
            </div>
          )}

          {runtimeInfo && (
            <div className="grid grid-cols-1 gap-3 border-t border-border pt-4 text-xs sm:grid-cols-2">
              <div>
                <p className="text-muted-foreground">Active Model</p>
                <p className="mt-0.5 font-medium text-foreground">{runtimeInfo.displayName}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Execution &amp; Cache Source</p>
                <p className="mt-0.5 font-medium text-foreground">{runtimeInfo.backendLabel}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Multimodal Vision Encoder</p>
                <p className="mt-0.5 font-medium text-foreground">
                  {runtimeInfo.visionSupported
                    ? `Enabled (up to ${runtimeInfo.maxNumImages} images/chat)`
                    : 'Not available in active bundle (Text-only)'}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Context Window / Loaded At</p>
                <p className="mt-0.5 font-mono tabular-nums text-foreground">
                  {runtimeInfo.maxNumTokens.toLocaleString()} tokens
                  {runtimeInfo.loadedAt ? ` · ${formatDateTime(runtimeInfo.loadedAt)}` : ''}
                </p>
              </div>
            </div>
          )}
        </section>

        {/* Cached Models on Laptop Storage (OPFS / Cache Storage) */}
        <section className="space-y-4 rounded-xl border border-border bg-background p-5">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-start gap-2.5">
              <HardDrive className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <div>
                <h2 className="font-display text-sm font-semibold text-foreground">
                  Cached Models on This Laptop
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Saved in{' '}
                  <strong className="font-medium text-foreground">
                    {primaryCacheBackendName}
                  </strong>
                  {storageQuota?.usageBytes !== null && storageQuota?.usageBytes !== undefined && (
                    <>
                      {' · '}
                      <span className="font-mono tabular-nums">
                        {formatBytes(storageQuota.usageBytes)}
                      </span>{' '}
                      used
                      {storageQuota.quotaBytes
                        ? ` of ${formatBytes(storageQuota.quotaBytes)}`
                        : ''}
                    </>
                  )}
                  {storageQuota?.isPersisted ? ' · Persistent storage granted' : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void refreshCachedModels()}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Refresh</span>
              </Button>
              {cachedModels.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => void handleClearAllCachedModels()}
                >
                  <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  <span>Clear Cache</span>
                </Button>
              )}
            </div>
          </div>

          {cachedModels.length === 0 ? (
            <div className="rounded-lg border border-border bg-muted/40 px-4 py-5 text-xs text-muted-foreground">
              No `.litertlm` models are cached on this laptop yet. When you download MedGemma 2 E4B
              (or pick a local `.litertlm` file with caching enabled), it will be saved here so you
              never need to re-download it.
            </div>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {cachedModels.map((item) => {
                const isActive = runtimeInfo?.cacheKey === item.cacheKey && status === 'ready';
                return (
                  <div
                    key={item.cacheKey}
                    className="flex flex-col justify-between gap-3 px-4 py-3 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-xs font-semibold text-foreground">
                        {item.displayName}
                        {isActive && (
                          <span className="ml-2 font-medium text-clinical-normal">· Active</span>
                        )}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        <span className="font-mono tabular-nums">
                          {formatBytes(item.sizeBytes)}
                        </span>{' '}
                        · {item.fileName} · {formatStorageBackendLabel(item.storageBackend)} · Last
                        used {formatRelativeTime(item.lastUsedAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant={isActive ? 'outline' : 'default'}
                        disabled={isBusy || !diagnostics.supported}
                        onClick={() => void handleLoadCached(item.cacheKey)}
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>{isActive ? 'Reload' : 'Load from Disk'}</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isBusy}
                        title="Save a .litertlm copy to your laptop Downloads folder"
                        onClick={() => void handleExportCached(item.cacheKey)}
                      >
                        <HardDriveDownload className="h-3.5 w-3.5" />
                        <span>Save File</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={isBusy}
                        aria-label={`Delete ${item.displayName} from cache`}
                        onClick={() => void handleDeleteCached(item.cacheKey, item.displayName)}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* WebGPU Hardware Diagnostics */}
        <section className="space-y-4 rounded-xl border border-border bg-background p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {diagnostics.supported ? (
                <CheckCircle2 className="h-4 w-4 text-clinical-normal" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-clinical-abnormal" />
              )}
              <h2 className="font-display text-sm font-semibold text-foreground">
                Device &amp; WebGPU Capabilities
              </h2>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void refreshHardwareDiagnostics()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Re-run Check</span>
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div className="rounded-lg border border-border bg-muted/40 p-3">
              <p className="text-muted-foreground">WebGPU</p>
              <p className="mt-1 font-semibold text-foreground">
                {diagnostics.supported ? 'Available' : 'Unavailable'}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/40 p-3">
              <p className="text-muted-foreground">WASM SIMD</p>
              <p className="mt-1 font-semibold text-foreground">
                {diagnostics.wasmSimdSupported ? 'Supported' : 'Missing'}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/40 p-3">
              <p className="text-muted-foreground">Browser RAM</p>
              <p className="mt-1 font-mono font-semibold tabular-nums text-foreground">
                {diagnostics.deviceMemoryGb !== null ? `~${diagnostics.deviceMemoryGb} GB` : 'Hidden'}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/40 p-3">
              <p className="text-muted-foreground">Max GPU Buffer</p>
              <p className="mt-1 font-mono font-semibold tabular-nums text-foreground">
                {diagnostics.maxBufferSizeMb !== null ? `${diagnostics.maxBufferSizeMb} MB` : '—'}
              </p>
            </div>
          </div>

          {diagnostics.adapterName && (
            <p className="text-xs text-muted-foreground">
              Detected adapter: <strong className="text-foreground">{diagnostics.adapterName}</strong>
              {diagnostics.architecture ? ` (${diagnostics.architecture})` : ''}
            </p>
          )}

          {diagnostics.issues.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs text-slate-800">
              <p className="font-semibold text-clinical-warning">Hardware Guidance</p>
              <ul className="mt-1 space-y-1">
                {diagnostics.issues.map((issue, idx) => (
                  <li key={idx}>• {issue}</li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* Inference & Persistence Controls */}
        <section className="space-y-4 rounded-xl border border-border bg-background p-5">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-primary" />
            <h2 className="font-display text-sm font-semibold text-foreground">
              Inference &amp; Local Persistence
            </h2>
          </div>

          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="font-medium text-foreground">
                  Save Models Locally on Laptop (OPFS / Cache Storage)
                </p>
                <p className="text-muted-foreground">
                  Automatically store downloaded or selected `.litertlm` files on disk for offline
                  reuse across refreshes.
                </p>
              </div>
              <Switch
                checked={config.cacheModelLocally}
                onCheckedChange={(checked) => updateConfig({ cacheModelLocally: checked })}
                aria-label="Cache models locally on laptop"
              />
            </div>

            <Separator />

            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="font-medium text-foreground">Auto-Load Cached Model on Startup</p>
                <p className="text-muted-foreground">
                  Automatically load your most recently used cached model into WebGPU whenever you
                  open the app, with zero re-downloading.
                </p>
              </div>
              <Switch
                checked={config.autoLoadCachedModel}
                onCheckedChange={(checked) => updateConfig({ autoLoadCachedModel: checked })}
                aria-label="Auto-load cached model on startup"
              />
            </div>

            <Separator />

            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <p className="flex items-center gap-1.5 font-medium text-foreground">
                  <KeyRound className="h-3.5 w-3.5 text-primary" />
                  <span>Remember Hugging Face Token Locally</span>
                </p>
                <p className="text-muted-foreground">
                  Keep your Hugging Face Read token in local browser storage on this device so you
                  don&apos;t have to re-paste it.{' '}
                  {config.accessToken ? (
                    <span className="font-mono text-foreground">
                      Saved: {maskToken(config.accessToken)}
                    </span>
                  ) : (
                    <span>No token currently saved.</span>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {config.accessToken && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleClearSavedToken}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    <span>Clear Token</span>
                  </Button>
                )}
                <Switch
                  checked={config.rememberTokenLocally}
                  onCheckedChange={(checked) => updateConfig({ rememberTokenLocally: checked })}
                  aria-label="Remember Hugging Face token locally"
                />
              </div>
            </div>

            <Separator />

            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="font-medium text-foreground">Multimodal Vision Encoder</p>
                <p className="text-muted-foreground">
                  Applies on next model initialization. Required to analyze chest, bone, or joint
                  X-rays.
                </p>
              </div>
              <Switch
                checked={config.enableVision}
                onCheckedChange={(checked) => updateConfig({ enableVision: checked })}
                aria-label="Enable vision encoder"
              />
            </div>

            <Separator />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <label className="space-y-1.5">
                <span className="flex items-center justify-between font-medium text-foreground">
                  <span>Temperature</span>
                  <span className="font-mono tabular-nums text-primary">
                    {config.temperature.toFixed(2)}
                  </span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={config.temperature}
                  onChange={(e) => updateConfig({ temperature: Number.parseFloat(e.target.value) })}
                  className="w-full accent-primary cursor-pointer"
                />
                <span className="block text-[11px] text-muted-foreground">
                  Lower values (0.2–0.3) keep clinical explanations factual and consistent.
                </span>
              </label>

              <label className="space-y-1.5">
                <span className="flex items-center justify-between font-medium text-foreground">
                  <span>Context Window</span>
                  <span className="font-mono tabular-nums text-primary">
                    {config.maxNumTokens.toLocaleString()}
                  </span>
                </span>
                <input
                  type="range"
                  min={2048}
                  max={16384}
                  step={1024}
                  value={config.maxNumTokens}
                  onChange={(e) => updateConfig({ maxNumTokens: Number.parseInt(e.target.value, 10) })}
                  className="w-full accent-primary cursor-pointer"
                />
                <span className="block text-[11px] text-muted-foreground">
                  Applies on next model load. Reduce to 4096 if GPU memory is tight.
                </span>
              </label>

              <label className="space-y-1.5">
                <span className="flex items-center justify-between font-medium text-foreground">
                  <span>Max Output Tokens</span>
                  <span className="font-mono tabular-nums text-primary">
                    {config.maxOutputTokens.toLocaleString()}
                  </span>
                </span>
                <input
                  type="range"
                  min={256}
                  max={4096}
                  step={128}
                  value={config.maxOutputTokens}
                  onChange={(e) =>
                    updateConfig({ maxOutputTokens: Number.parseInt(e.target.value, 10) })
                  }
                  className="w-full accent-primary cursor-pointer"
                />
                <span className="block text-[11px] text-muted-foreground">
                  Controls maximum response length per turn.
                </span>
              </label>
            </div>
          </div>
        </section>

        {/* IndexedDB Conversation Storage & Privacy */}
        <section className="space-y-4 rounded-xl border border-border bg-background p-5">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-primary" />
            <h2 className="font-display text-sm font-semibold text-foreground">
              Browser IndexedDB Storage &amp; Privacy
            </h2>
          </div>

          <ul className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
            <li>
              • <strong className="text-foreground">100% On-Device Inference:</strong> Medical
              documents, lab values, and X-rays run strictly on your laptop via `@litert-lm/core`
              WebGPU. Nothing is uploaded to external AI servers.
            </li>
            <li>
              • <strong className="text-foreground">Browser IndexedDB Conversations:</strong> Chat
              transcripts and uploaded medical reports are saved locally in your browser&apos;s
              IndexedDB so they stay available across refreshes. Deleting them below removes them
              permanently without deleting your cached `.litertlm` model weights.
            </li>
            <li>
              • <strong className="text-foreground">Local Token Control:</strong> When
              &ldquo;Remember Hugging Face Token Locally&rdquo; is enabled, your Read token is saved
              only in this browser&apos;s local storage so you don&apos;t have to re-enter it. It is
              only sent to Hugging Face when downloading an uncached gated model, and you can clear
              it anytime above.
            </li>
            <li className="flex items-start gap-1.5 pt-0.5 text-foreground">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <span>
                MedGemma AI provides educational medical information only and does not replace
                professional medical advice, diagnosis, or treatment.
              </span>
            </li>
          </ul>

          <div className="flex flex-col justify-between gap-3 border-t border-border pt-4 sm:flex-row sm:items-center">
            <p className="text-xs text-muted-foreground">
              Saved in IndexedDB:{' '}
              <span className="font-mono tabular-nums text-foreground">{conversationsCount}</span>{' '}
              conversation{conversationsCount === 1 ? '' : 's'} ·{' '}
              <span className="font-mono tabular-nums text-foreground">{documentsCount}</span>{' '}
              uploaded report{documentsCount === 1 ? '' : 's'}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={conversationsCount === 0 && documentsCount === 0}
              onClick={handleWipeConversations}
            >
              <Trash2 className="h-3.5 w-3.5 text-destructive" />
              <span>Delete All Saved Conversations</span>
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
