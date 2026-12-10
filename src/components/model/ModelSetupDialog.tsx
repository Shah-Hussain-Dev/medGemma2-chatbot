import { useEffect, useMemo, useRef } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  FolderOpen,
  HardDrive,
  HardDriveDownload,
  KeyRound,
  Play,
  Power,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { MODEL_PRESETS, MODEL_STATUS_LABELS } from '@/src/config/appConfig';
import { Button } from '@/src/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { Input } from '@/src/components/ui/input';
import { Progress } from '@/src/components/ui/progress';
import { Separator } from '@/src/components/ui/separator';
import { Switch } from '@/src/components/ui/switch';
import {
  cancelModelDownload,
  exportCachedModelToLaptopDownloads,
  initializeCachedModelByKey,
  initializeSelectedModel,
  refreshCachedModels,
  refreshHardwareDiagnostics,
  removeCachedModelFromLaptop,
  unloadActiveModel,
} from '@/src/services/ai/modelManager';
import { useModelStore } from '@/src/stores/modelStore';
import type { ModelSourceType } from '@/src/types/medical';
import { cn } from '@/src/utils/cn';
import { formatBytes, formatRelativeTime } from '@/src/utils/format';

const modelFormSchema = z.object({
  modelUrl: z.string(),
  accessToken: z.string(),
  maxNumTokens: z.number().int().min(1024).max(32768),
});

type ModelFormValues = z.infer<typeof modelFormSchema>;

const SOURCE_ORDER: ModelSourceType[] = [
  'medgemma_hf',
  'medgemma_local_file',
  'gemma4_e2b_preset',
  'custom_url',
];

function formatStorageBackendLabel(backend: 'opfs' | 'cache_api' | 'indexeddb'): string {
  if (backend === 'opfs') return 'OPFS';
  if (backend === 'cache_api') return 'Cache Storage';
  return 'IndexedDB';
}

export function ModelSetupDialog() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const open = useModelStore((s) => s.modelDialogOpen);
  const setOpen = useModelStore((s) => s.setModelDialogOpen);
  const status = useModelStore((s) => s.status);
  const progress = useModelStore((s) => s.progress);
  const runtimeInfo = useModelStore((s) => s.runtimeInfo);
  const errorMessage = useModelStore((s) => s.errorMessage);
  const diagnostics = useModelStore((s) => s.diagnostics);
  const config = useModelStore((s) => s.config);
  const selectedLocalFile = useModelStore((s) => s.selectedLocalFile);
  const cachedModels = useModelStore((s) => s.cachedModels);
  const storageQuota = useModelStore((s) => s.storageQuota);
  const setSourceType = useModelStore((s) => s.setSourceType);
  const updateConfig = useModelStore((s) => s.updateConfig);
  const clearSavedAccessToken = useModelStore((s) => s.clearSavedAccessToken);
  const setSelectedLocalFile = useModelStore((s) => s.setSelectedLocalFile);

  const form = useForm<ModelFormValues>({
    resolver: zodResolver(modelFormSchema),
    values: {
      modelUrl: config.modelUrl,
      accessToken: config.accessToken,
      maxNumTokens: config.maxNumTokens,
    },
  });

  useEffect(() => {
    if (open) {
      if (!diagnostics.checked) {
        void refreshHardwareDiagnostics();
      }
      void refreshCachedModels();
    }
  }, [open, diagnostics.checked]);

  const isBusy =
    status === 'initializing' || status === 'downloading' || status === 'loading';
  const preset = MODEL_PRESETS[config.sourceType];

  const watchedModelUrl = form.watch('modelUrl');
  const watchedAccessToken = form.watch('accessToken');

  const matchingCachedModel = useMemo(() => {
    if (cachedModels.length === 0) return null;
    if (config.sourceType === 'medgemma_local_file') {
      if (!selectedLocalFile) return null;
      return (
        cachedModels.find(
          (item) =>
            item.fileName.toLowerCase() === selectedLocalFile.name.toLowerCase() &&
            item.sizeBytes === selectedLocalFile.size,
        ) ?? null
      );
    }

    const normalizedUrl = watchedModelUrl.trim().replace(/\/+$/, '').toLowerCase();
    return (
      cachedModels.find((item) => {
        const itemUrl = item.modelUrl?.trim().replace(/\/+$/, '').toLowerCase();
        const itemKey = item.cacheKey.trim().replace(/\/+$/, '').toLowerCase();
        if (normalizedUrl && (itemUrl === normalizedUrl || itemKey === normalizedUrl)) {
          return true;
        }
        return (
          (config.sourceType === 'medgemma_hf' || config.sourceType === 'gemma4_e2b_preset') &&
          item.sourceType === config.sourceType
        );
      }) ?? null
    );
  }, [cachedModels, config.sourceType, selectedLocalFile, watchedModelUrl]);

  const onSubmit = async (values: ModelFormValues) => {
    updateConfig({
      modelUrl: values.modelUrl.trim(),
      accessToken: values.accessToken.trim(),
      maxNumTokens: values.maxNumTokens,
    });

    if (config.sourceType === 'medgemma_local_file' && !selectedLocalFile) {
      toast.error('Please select a local .litertlm file first.');
      return;
    }

    if (config.sourceType !== 'medgemma_local_file' && !values.modelUrl.trim()) {
      toast.error('Please enter a valid Hugging Face URI (hf://...) or HTTPS .litertlm URL.');
      return;
    }

    try {
      const info = await initializeSelectedModel();
      toast.success(
        `${info.displayName} is ready${info.loadedFromCache ? ' (loaded directly from laptop cache)' : ' (saved locally on laptop)'}.`,
      );
      setOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Model initialization failed.';
      toast.error(msg);
    }
  };

  const handleLoadCachedModel = async (cacheKey: string) => {
    try {
      const info = await initializeCachedModelByKey(cacheKey);
      toast.success(`Loaded ${info.displayName} directly from laptop storage.`);
      setOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load cached model.';
      toast.error(msg);
    }
  };

  const handleExportCachedModel = async (cacheKey: string) => {
    try {
      const fileName = await exportCachedModelToLaptopDownloads(cacheKey);
      toast.success(`Exported "${fileName}" to your laptop Downloads folder.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to export cached model.';
      toast.error(msg);
    }
  };

  const handleDeleteCachedModel = async (cacheKey: string, name: string) => {
    await removeCachedModelFromLaptop(cacheKey);
    toast.success(`Removed cached model "${name}" from laptop storage.`);
  };

  const handleClearToken = () => {
    clearSavedAccessToken();
    form.setValue('accessToken', '');
    toast.success('Cleared saved Hugging Face token from local storage.');
  };

  const handleUnload = async () => {
    await unloadActiveModel();
    toast.success('Unloaded model weights from WebGPU memory.');
  };

  const diskCacheTierLabel = storageQuota
    ? storageQuota.opfsSupported
      ? 'OPFS'
      : storageQuota.cacheApiSupported
        ? 'Cache Storage'
        : 'IndexedDB'
    : 'Checking...';

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>On-Device LiteRT-LM Model Setup</DialogTitle>
          <DialogDescription>
            Download once and cache directly on your laptop so future visits load from disk without
            re-downloading. You can also save your Hugging Face token locally or export a `.litertlm`
            backup file.
          </DialogDescription>
        </DialogHeader>

        {/* Hardware & WebGPU Preflight */}
        <div className="rounded-lg border border-border bg-muted/50 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
              {diagnostics.supported ? (
                <CheckCircle2 className="h-4 w-4 text-clinical-normal" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-clinical-abnormal" />
              )}
              <span>
                {!diagnostics.checked
                  ? 'Checking browser WebGPU capabilities...'
                  : diagnostics.supported
                    ? `WebGPU Ready · ${diagnostics.adapterName ?? 'GPU Adapter'}`
                    : 'WebGPU Unavailable on This Browser'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void refreshHardwareDiagnostics()}
              className="inline-flex items-center gap-1 text-xs font-medium text-clinical-blue hover:underline cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Recheck</span>
            </button>
          </div>

          {diagnostics.checked && (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-muted-foreground">
              <span>WASM SIMD: {diagnostics.wasmSimdSupported ? 'Yes' : 'No'}</span>
              {diagnostics.deviceMemoryGb !== null && (
                <span>Reported RAM: ~{diagnostics.deviceMemoryGb} GB</span>
              )}
              {storageQuota && (
                <span>
                  Disk Cache: {diskCacheTierLabel}
                  {storageQuota.usageBytes !== null
                    ? ` (${formatBytes(storageQuota.usageBytes)} used)`
                    : ''}
                </span>
              )}
              <span>Status: {MODEL_STATUS_LABELS[status]}</span>
            </div>
          )}

          {diagnostics.issues.length > 0 && (
            <ul className="mt-2 space-y-1 border-t border-border pt-2 text-xs text-clinical-abnormal">
              {diagnostics.issues.map((issue, idx) => (
                <li key={idx}>• {issue}</li>
              ))}
            </ul>
          )}
        </div>

        {/* Cached Models Already Saved on This Laptop */}
        {cachedModels.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 font-display text-xs font-semibold text-foreground">
                <HardDrive className="h-3.5 w-3.5 text-primary" />
                <span>Saved Locally on This Laptop ({cachedModels.length})</span>
              </p>
              <span className="text-[11px] text-muted-foreground">
                No token or re-download required
              </span>
            </div>

            <div className="divide-y divide-border rounded-lg border border-border bg-background">
              {cachedModels.map((item) => {
                const isActive = runtimeInfo?.cacheKey === item.cacheKey && status === 'ready';
                return (
                  <div
                    key={item.cacheKey}
                    className="flex flex-col justify-between gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {item.displayName}
                        {isActive && (
                          <span className="ml-2 font-medium text-clinical-normal">· Active</span>
                        )}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        <span className="font-mono tabular-nums">
                          {formatBytes(item.sizeBytes)}
                        </span>{' '}
                        · {formatStorageBackendLabel(item.storageBackend)} · {item.fileName} · Used{' '}
                        {formatRelativeTime(item.lastUsedAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant={isActive ? 'outline' : 'default'}
                        disabled={isBusy || !diagnostics.supported}
                        onClick={() => void handleLoadCachedModel(item.cacheKey)}
                        className="h-7 px-2.5 text-xs"
                      >
                        <Play className="h-3 w-3" />
                        <span>{isActive ? 'Reload' : 'Load from Disk'}</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={isBusy}
                        title="Export .litertlm copy to your Downloads folder"
                        aria-label={`Export ${item.displayName} to Downloads`}
                        onClick={() => void handleExportCachedModel(item.cacheKey)}
                        className="h-7 w-7 text-muted-foreground hover:text-foreground"
                      >
                        <HardDriveDownload className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={isBusy}
                        aria-label={`Delete cached ${item.displayName}`}
                        onClick={() => void handleDeleteCachedModel(item.cacheKey, item.displayName)}
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Source Selection */}
        <div className="space-y-2">
          <p className="font-display text-xs font-semibold text-foreground">
            {cachedModels.length > 0 ? 'Download or Add Another Model' : 'Model Source'}
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {SOURCE_ORDER.map((sourceId) => {
              const item = MODEL_PRESETS[sourceId];
              const isSelected = config.sourceType === sourceId;
              return (
                <button
                  key={sourceId}
                  type="button"
                  disabled={isBusy}
                  onClick={() => setSourceType(sourceId)}
                  className={cn(
                    'flex flex-col items-start rounded-lg border p-3 text-left transition-colors cursor-pointer disabled:opacity-60',
                    isSelected
                      ? 'border-primary bg-teal-50/40'
                      : 'border-border bg-background hover:bg-muted/60',
                  )}
                >
                  <span className="font-display text-xs font-semibold text-foreground">
                    {item.label}
                  </span>
                  <span className="mt-1 font-mono text-[11px] tabular-nums text-muted-foreground">
                    {item.estimatedMemoryGb}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {preset.description}{' '}
            {preset.licenseUrl && (
              <a
                href={preset.licenseUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 font-medium text-clinical-blue hover:underline"
              >
                <span>View on Hugging Face</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </p>
        </div>

        <Separator />

        {/* Dynamic Configuration Form */}
        <form id="model-setup-form" onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          {config.sourceType === 'medgemma_local_file' ? (
            <div className="space-y-2">
              <label className="block font-display text-xs font-semibold text-foreground">
                Local Quantized Model Bundle (.litertlm)
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept=".litertlm"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  setSelectedLocalFile(file);
                }}
              />
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isBusy}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <FolderOpen className="h-4 w-4" />
                  <span>Choose .litertlm File</span>
                </Button>
                <div className="min-w-0 flex-1 text-xs text-muted-foreground">
                  {selectedLocalFile ? (
                    <span className="flex items-center gap-1.5 text-foreground">
                      <HardDrive className="h-3.5 w-3.5 shrink-0 text-primary" />
                      <span className="truncate font-medium">{selectedLocalFile.name}</span>
                      <span className="font-mono tabular-nums text-muted-foreground shrink-0">
                        ({formatBytes(selectedLocalFile.size)})
                      </span>
                    </span>
                  ) : (
                    <span>No .litertlm file selected yet.</span>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="modelUrl"
                  className="block font-display text-xs font-semibold text-foreground"
                >
                  Model URI or Direct Artifact URL
                </label>
                <Input
                  id="modelUrl"
                  disabled={isBusy}
                  placeholder="hf://litert-community/medgemma-2-e4b-it-litert-lm"
                  {...form.register('modelUrl')}
                />
                {matchingCachedModel && (
                  <p className="flex items-center gap-1.5 text-[11px] font-medium text-clinical-normal">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Already saved on this laptop ({formatBytes(matchingCachedModel.sizeBytes)}) —
                      will load directly from disk without re-downloading.
                    </span>
                  </p>
                )}
              </div>

              {(config.sourceType === 'medgemma_hf' || config.sourceType === 'custom_url') && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="accessToken"
                      className="font-display text-xs font-semibold text-foreground"
                    >
                      Hugging Face Access Token{' '}
                      {config.sourceType === 'medgemma_hf'
                        ? matchingCachedModel
                          ? '(Cached — optional)'
                          : '(Required for first download)'
                        : '(Optional)'}
                    </label>
                    <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <KeyRound className="h-3 w-3 text-primary" />
                        {config.rememberTokenLocally
                          ? config.accessToken
                            ? 'Saved locally'
                            : 'Saves locally on load'
                          : 'Session only'}
                      </span>
                      {(config.accessToken || watchedAccessToken) && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={handleClearToken}
                          className="font-medium text-destructive hover:underline cursor-pointer"
                        >
                          Clear token
                        </button>
                      )}
                    </div>
                  </div>
                  <Input
                    id="accessToken"
                    type="password"
                    autoComplete="off"
                    disabled={isBusy}
                    placeholder="hf_..."
                    {...form.register('accessToken')}
                  />
                  <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-muted/30 px-3 py-2">
                    <div className="space-y-0.5">
                      <p className="text-xs font-medium text-foreground">
                        Remember Hugging Face token locally on this laptop
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Keeps your token in local browser storage across refreshes. Stored only on
                        this device.
                      </p>
                    </div>
                    <Switch
                      checked={config.rememberTokenLocally}
                      disabled={isBusy}
                      onCheckedChange={(checked) =>
                        updateConfig({
                          rememberTokenLocally: checked,
                          accessToken: form.getValues('accessToken').trim(),
                        })
                      }
                      aria-label="Remember Hugging Face token locally"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="space-y-2.5">
            <div className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-muted/40 p-3 sm:flex-row sm:items-center">
              <div className="space-y-0.5">
                <p className="font-display text-xs font-semibold text-foreground">
                  Save Model Locally on This Laptop
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Persists the `.litertlm` bundle on disk (OPFS / Cache Storage) so future visits
                  load immediately without re-downloading.
                </p>
              </div>
              <Switch
                checked={config.cacheModelLocally}
                disabled={isBusy}
                onCheckedChange={(checked) => updateConfig({ cacheModelLocally: checked })}
                aria-label="Save model locally on laptop"
              />
            </div>

            <div className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-muted/40 p-3 sm:flex-row sm:items-center">
              <div className="space-y-0.5">
                <p className="font-display text-xs font-semibold text-foreground">
                  Auto-Load Cached Model on Startup
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Automatically mounts your most recently used cached model into WebGPU whenever you
                  reopen the app.
                </p>
              </div>
              <Switch
                checked={config.autoLoadCachedModel}
                disabled={isBusy}
                onCheckedChange={(checked) => updateConfig({ autoLoadCachedModel: checked })}
                aria-label="Auto-load cached model on startup"
              />
            </div>

            <div className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-muted/40 p-3 sm:flex-row sm:items-center">
              <div className="space-y-0.5">
                <p className="font-display text-xs font-semibold text-foreground">
                  Enable Multimodal Vision Encoder (X-Ray &amp; Medical Images)
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Allocates WebGPU vision buffers for image analysis. Turn off on lower-RAM devices
                  for text-only PDF lab reports.
                </p>
              </div>
              <Switch
                checked={config.enableVision}
                disabled={isBusy}
                onCheckedChange={(checked) => updateConfig({ enableVision: checked })}
                aria-label="Enable multimodal vision encoder"
              />
            </div>
          </div>
        </form>

        {/* Progress / Error Feedback */}
        {isBusy && (
          <div className="space-y-2 rounded-lg border border-teal-200 bg-teal-50/40 p-3.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-foreground">{progress.stageMessage}</span>
              <span className="font-mono tabular-nums text-primary">
                {progress.percent > 0 ? `${progress.percent}%` : '...'}
              </span>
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
          <div className="rounded-lg border border-red-200 bg-red-50/50 p-3.5 text-xs leading-relaxed text-clinical-abnormal">
            <p className="font-semibold">Initialization failed</p>
            <p className="mt-1 text-slate-700">{errorMessage}</p>
          </div>
        )}

        {runtimeInfo && status === 'ready' && (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50/40 px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2 text-slate-800">
              <Cpu className="h-4 w-4 text-clinical-normal" />
              <span>
                Active: <strong>{runtimeInfo.displayName}</strong> ·{' '}
                {runtimeInfo.visionSupported ? 'Text + Vision' : 'Text-only'}
                {runtimeInfo.loadedFromCache ? ' · Loaded from disk cache' : ''}
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleUnload}
              className="h-7 px-2.5 text-xs"
            >
              <Power className="h-3.5 w-3.5" />
              <span>Unload</span>
            </Button>
          </div>
        )}

        <DialogFooter>
          {isBusy ? (
            <Button type="button" variant="outline" onClick={cancelModelDownload}>
              Cancel Download
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Close
              </Button>
              <Button type="submit" form="model-setup-form" disabled={!diagnostics.supported}>
                {matchingCachedModel ? (
                  <>
                    <HardDrive className="h-4 w-4" />
                    <span>Load Cached Model from Disk</span>
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4" />
                    <span>{runtimeInfo ? 'Load / Switch Model' : 'Initialize Local Model'}</span>
                  </>
                )}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
