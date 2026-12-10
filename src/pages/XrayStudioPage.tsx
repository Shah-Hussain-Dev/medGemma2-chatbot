import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useDropzone } from 'react-dropzone';
import {
  AlertTriangle,
  Circle as CircleIcon,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FileImage,
  Loader2,
  MessageSquarePlus,
  Plus,
  ScanLine,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/src/components/ui/button';
import { Input } from '@/src/components/ui/input';
import { Separator } from '@/src/components/ui/separator';
import { Textarea } from '@/src/components/ui/textarea';
import {
  SEVERITY_META,
  XrayStudioCanvas,
  type XrayStudioTool,
  type XrayViewportFilters,
} from '@/src/components/xray/XrayStudioCanvas';
import { APP_CONFIG } from '@/src/config/appConfig';
import { useMedicalUpload } from '@/src/hooks/useMedicalUpload';
import {
  resetInferenceSessionBinding,
  stopActiveGeneration,
} from '@/src/services/ai/inferenceService';
import { analyzeXrayRegionsOnDevice } from '@/src/services/ai/xrayAnalyzer';
import { exportAnnotatedXrayPng } from '@/src/services/xray/exportAnnotatedXray';
import { useChatStore } from '@/src/stores/chatStore';
import { useModelStore } from '@/src/stores/modelStore';
import type { XrayAnnotation, XrayAnnotationSeverity } from '@/src/types/medical';
import { cn } from '@/src/utils/cn';
import { createId, formatBytes, formatRelativeTime } from '@/src/utils/format';

const DEFAULT_FILTERS: XrayViewportFilters = {
  brightness: 100,
  contrast: 100,
  invert: false,
  rotation: 0,
};

const SEVERITY_OPTIONS: Array<{ value: XrayAnnotationSeverity; label: string }> = [
  { value: 'attention', label: 'Attention' },
  { value: 'moderate', label: 'Moderate' },
  { value: 'urgent', label: 'Urgent' },
  { value: 'normal_landmark', label: 'Normal Landmark' },
];

export function XrayStudioPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const documents = useChatStore((s) => s.documents);
  const updateDocument = useChatStore((s) => s.updateDocument);
  const createConversation = useChatStore((s) => s.createConversation);
  const setActiveInspectDocumentId = useChatStore((s) => s.setActiveInspectDocumentId);
  const setInsightsDrawerOpen = useChatStore((s) => s.setInsightsDrawerOpen);
  const setComposerDraft = useChatStore((s) => s.setComposerDraft);

  const modelStatus = useModelStore((s) => s.status);
  const runtimeInfo = useModelStore((s) => s.runtimeInfo);
  const setModelDialogOpen = useModelStore((s) => s.setModelDialogOpen);

  const { isUploading, handleFiles } = useMedicalUpload();

  const imageDocs = useMemo(
    () =>
      Object.values(documents)
        .filter((doc) => doc.kind === 'image' && Boolean(doc.previewUrl))
        .sort((a, b) => b.uploadedAt - a.uploadedAt),
    [documents],
  );

  const requestedDocId = searchParams.get('docId');
  const activeDoc = useMemo(() => {
    if (requestedDocId && documents[requestedDocId]?.kind === 'image') {
      return documents[requestedDocId];
    }
    return imageDocs[0] ?? null;
  }, [requestedDocId, documents, imageDocs]);

  const [activeTool, setActiveTool] = useState<XrayStudioTool>('select');
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  const [showCircles, setShowCircles] = useState(true);
  const [showInfoOverlays, setShowInfoOverlays] = useState(true);
  const [filters, setFilters] = useState<XrayViewportFilters>(DEFAULT_FILTERS);
  const [isScanningAi, setIsScanningAi] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const annotations = useMemo(() => activeDoc?.xrayAnnotations ?? [], [activeDoc]);

  useEffect(() => {
    if (annotations.length === 0) {
      setSelectedAnnotationId(null);
      return;
    }
    if (!selectedAnnotationId || !annotations.some((a) => a.id === selectedAnnotationId)) {
      setSelectedAnnotationId(annotations[0].id);
    }
  }, [activeDoc?.id, annotations, selectedAnnotationId]);

  const selectedAnnotation = useMemo(
    () => annotations.find((a) => a.id === selectedAnnotationId) ?? null,
    [annotations, selectedAnnotationId],
  );

  const onDropImages = async (acceptedFiles: File[]) => {
    const uploaded = await handleFiles(acceptedFiles);
    const firstImage = uploaded.find((d) => d.kind === 'image');
    if (firstImage) {
      setSearchParams({ docId: firstImage.id });
    }
  };

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop: (files) => void onDropImages(files),
    accept: {
      'image/jpeg': ['.jpg', '.jpeg'],
      'image/png': ['.png'],
      'image/webp': ['.webp'],
    },
    maxSize: APP_CONFIG.maxFileSizeBytes,
    multiple: true,
    disabled: isUploading,
  });

  const handleUploadViaPicker = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    await onDropImages(Array.from(files));
  };

  const saveAnnotations = (next: XrayAnnotation[]) => {
    if (!activeDoc) return;
    updateDocument(activeDoc.id, { xrayAnnotations: next });
  };

  const handleCreateAnnotation = (draft: {
    x: number;
    y: number;
    radius: number;
    shape: 'circle' | 'pin';
  }) => {
    if (!activeDoc) return;
    const nextIndex = annotations.length + 1;
    const created: XrayAnnotation = {
      id: createId('xroi'),
      x: draft.x,
      y: draft.y,
      radius: draft.radius,
      shape: draft.shape,
      title: draft.shape === 'circle' ? `Marked Region ${nextIndex}` : `Info Pin ${nextIndex}`,
      finding: 'Custom marked region on X-ray for visual review.',
      clinicalNote: 'Describe what you notice here or ask MedGemma to explain this area.',
      severity: 'attention',
      source: 'user',
      createdAt: Date.now(),
      visible: true,
    };
    saveAnnotations([...annotations, created]);
    setSelectedAnnotationId(created.id);
    setActiveTool('select');
    toast.success(
      draft.shape === 'circle' ? 'Added circle region on X-ray.' : 'Added info pin on X-ray.',
    );
  };

  const handleMoveAnnotation = (id: string, x: number, y: number) => {
    const next = annotations.map((item) => (item.id === id ? { ...item, x, y } : item));
    saveAnnotations(next);
  };

  const handleUpdateSelected = (patch: Partial<XrayAnnotation>) => {
    if (!selectedAnnotation) return;
    const next = annotations.map((item) =>
      item.id === selectedAnnotation.id ? { ...item, ...patch } : item,
    );
    saveAnnotations(next);
  };

  const handleDeleteAnnotation = (id: string) => {
    const next = annotations.filter((item) => item.id !== id);
    saveAnnotations(next);
    if (selectedAnnotationId === id) {
      setSelectedAnnotationId(next[0]?.id ?? null);
    }
    toast.success('Removed marker from X-ray.');
  };

  const handleToggleAnnotationVisibility = (id: string) => {
    const next = annotations.map((item) =>
      item.id === id ? { ...item, visible: item.visible === false } : item,
    );
    saveAnnotations(next);
  };

  const handleClearAiAnnotations = () => {
    if (!activeDoc) return;
    const manualOnly = annotations.filter((a) => a.source === 'user');
    updateDocument(activeDoc.id, {
      xrayAnnotations: manualOnly,
      xrayStudioSummary: null,
    });
    toast.success('Cleared AI-generated circles while preserving your manual markers.');
  };

  const handleDetectIssuesWithMedGemma = async () => {
    if (!activeDoc || isScanningAi) return;
    setIsScanningAi(true);
    try {
      const result = await analyzeXrayRegionsOnDevice(activeDoc);
      const userAnnotations = annotations.filter((a) => a.source === 'user');
      const combined = [...result.annotations, ...userAnnotations];
      updateDocument(activeDoc.id, {
        category: 'xray',
        xrayAnnotations: combined,
        xrayStudioSummary: result.summary,
      });
      if (result.annotations.length > 0) {
        setSelectedAnnotationId(result.annotations[0].id);
        setShowCircles(true);
        setShowInfoOverlays(true);
        toast.success(
          `Detected and circled ${result.annotations.length} region${result.annotations.length === 1 ? '' : 's'} on this X-ray.`,
        );
      } else {
        toast.info(
          'Visual scan completed. Review the overall impression or draw circles directly on the X-ray.',
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to analyze X-ray on device.';
      toast.error(msg);
    } finally {
      setIsScanningAi(false);
    }
  };

  const handleExportPng = async () => {
    if (!activeDoc?.previewUrl || isExporting) return;
    setIsExporting(true);
    try {
      const savedName = await exportAnnotatedXrayPng({
        imageUrl: activeDoc.previewUrl,
        fileName: activeDoc.name,
        annotations,
        filters,
        showCircles,
        showInfoOverlays,
      });
      toast.success(`Downloaded annotated X-ray "${savedName}".`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to export annotated X-ray.';
      toast.error(msg);
    } finally {
      setIsExporting(false);
    }
  };

  const handleAskInChat = (region?: XrayAnnotation | null) => {
    if (!activeDoc) return;
    stopActiveGeneration();
    resetInferenceSessionBinding();

    const prompt = region
      ? `Looking at my X-ray ("${activeDoc.name}"), please explain the circled region "${region.title}" located around ${Math.round(region.x)}% from the left and ${Math.round(region.y)}% from the top (${region.finding}). What could this appearance mean in plain language, and what should I ask my doctor?`
      : `Please analyze my uploaded X-ray ("${activeDoc.name}") carefully, explain any visible findings or areas marked on the image in plain language, and list questions I should ask my radiologist or doctor.`;

    const convId = createConversation(`X-Ray Review: ${activeDoc.name}`, [activeDoc.id]);
    setActiveInspectDocumentId(activeDoc.id);
    setInsightsDrawerOpen(true);
    setComposerDraft(prompt);
    navigate(`/chat/${convId}`);
  };

  const visionReady = Boolean(runtimeInfo?.visionSupported && modelStatus === 'ready');

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-background">
      {/* Studio Top Bar */}
      <div className="flex flex-col justify-between gap-3 border-b border-border bg-background px-4 py-3.5 sm:px-6 lg:flex-row lg:items-center">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ScanLine className="h-4 w-4 text-primary shrink-0" />
            <h1 className="font-display text-lg font-bold tracking-tight text-foreground">
              X-Ray Visual Annotation Studio
            </h1>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Circle findings, inspect anatomical regions, and overlay clinical notes directly on your
            medical radiographs—100% locally.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={uploadInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleUploadViaPicker(e.target.files);
              e.target.value = '';
            }}
          />

          {imageDocs.length > 0 && (
            <select
              aria-label="Select X-ray image"
              value={activeDoc?.id ?? ''}
              onChange={(e) => setSearchParams({ docId: e.target.value })}
              className="h-9 max-w-[220px] truncate rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {imageDocs.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.name}
                </option>
              ))}
            </select>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isUploading}
            onClick={() => uploadInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload X-Ray</span>
          </Button>

          {activeDoc && (
            <>
              <Button
                type="button"
                size="sm"
                disabled={isScanningAi || modelStatus === 'generating'}
                onClick={() => void handleDetectIssuesWithMedGemma()}
              >
                {isScanningAi ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Scanning X-Ray...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Detect &amp; Circle Regions</span>
                  </>
                )}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isExporting}
                onClick={() => void handleExportPng()}
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export PNG</span>
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Empty State when no X-Ray / medical image is uploaded yet */}
      {!activeDoc || !activeDoc.previewUrl ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="w-full max-w-xl space-y-5">
            <div
              {...getRootProps()}
              className={cn(
                'rounded-xl border border-dashed p-10 text-center transition-colors cursor-pointer',
                isDragActive
                  ? 'border-primary bg-teal-50/60'
                  : 'border-slate-300 bg-muted/40 hover:border-primary/60 hover:bg-muted/70',
              )}
            >
              <input {...getInputProps()} />
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-background text-primary">
                <FileImage className="h-6 w-6" />
              </div>
              <h2 className="mt-4 font-display text-base font-semibold text-foreground">
                Upload an X-Ray or Medical Image to Open the Studio
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                Drop a Chest, Bone, or Joint X-Ray (PNG, JPG, WebP) here. You can draw circles,
                attach clinical info cards, adjust film contrast/brightness, and run on-device
                MedGemma vision detection.
              </p>
              <Button type="button" size="sm" className="mt-5">
                <Plus className="h-4 w-4" />
                <span>Choose X-Ray Image</span>
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-5 p-4 sm:p-6 lg:flex-row">
          {/* Dominant Anchor: Interactive Radiology Lightbox Canvas */}
          <div className="flex min-h-[520px] min-w-0 flex-1 flex-col gap-3">
            {!visionReady && (
              <div className="flex flex-col justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-slate-800 sm:flex-row sm:items-center">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-clinical-warning" />
                  <span>
                    {!runtimeInfo
                      ? 'No local AI model is loaded yet. You can draw circles & notes manually right now, or load MedGemma 2 E4B for automated region detection.'
                      : 'Active model has Vision disabled (text-only). Enable the Vision Encoder in Model Setup for AI region detection, or draw circles manually below.'}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setModelDialogOpen(true)}
                  className="h-7 shrink-0 px-2.5 text-xs bg-white"
                >
                  <Cpu className="h-3.5 w-3.5" />
                  <span>Model Setup</span>
                </Button>
              </div>
            )}

            <div className="min-h-0 flex-1">
              <XrayStudioCanvas
                imageUrl={activeDoc.previewUrl}
                imageName={activeDoc.name}
                imageWidth={activeDoc.imageWidth ?? 1024}
                imageHeight={activeDoc.imageHeight ?? 1024}
                annotations={annotations}
                selectedId={selectedAnnotationId}
                activeTool={activeTool}
                showCircles={showCircles}
                showInfoOverlays={showInfoOverlays}
                filters={filters}
                onToolChange={setActiveTool}
                onSelectAnnotation={setSelectedAnnotationId}
                onCreateAnnotation={handleCreateAnnotation}
                onMoveAnnotation={handleMoveAnnotation}
                onToggleShowCircles={() => setShowCircles((v) => !v)}
                onToggleShowInfoOverlays={() => setShowInfoOverlays((v) => !v)}
                onChangeFilters={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
                onResetFilters={() => setFilters(DEFAULT_FILTERS)}
              />
            </div>
          </div>

          {/* Right Clinical Findings & Circle Inspector */}
          <aside className="flex w-full shrink-0 flex-col gap-4 rounded-xl border border-border bg-background p-4 lg:w-[380px] lg:overflow-y-auto xl:w-[410px]">
            {/* Image Meta Header */}
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="truncate font-display text-sm font-semibold text-foreground">
                  {activeDoc.name}
                </h2>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  <span className="font-mono tabular-nums">
                    {activeDoc.imageWidth ?? '—'}×{activeDoc.imageHeight ?? '—'}px
                  </span>{' '}
                  ·{' '}
                  <span className="font-mono tabular-nums">{formatBytes(activeDoc.sizeBytes)}</span>{' '}
                  · {annotations.length} marker{annotations.length === 1 ? '' : 's'}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleAskInChat(null)}
                className="h-8 px-2.5 text-xs shrink-0"
              >
                <MessageSquarePlus className="h-3.5 w-3.5 text-primary" />
                <span>Ask Chat</span>
              </Button>
            </div>

            {/* AI Visual Impression Summary (when run) */}
            {activeDoc.xrayStudioSummary && (
              <div className="space-y-1.5 rounded-lg border border-border bg-muted/40 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display font-semibold text-foreground">
                    {activeDoc.xrayStudioSummary.modality}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {formatRelativeTime(activeDoc.xrayStudioSummary.analyzedAt)}
                  </span>
                </div>
                <p className="leading-relaxed text-slate-700">
                  {activeDoc.xrayStudioSummary.overallImpression}
                </p>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  <strong>Limitations:</strong> {activeDoc.xrayStudioSummary.limitations}
                </p>
              </div>
            )}

            <Separator />

            {/* Annotations List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-xs font-semibold text-foreground">
                  Circled Regions &amp; Notes ({annotations.length})
                </h3>
                <div className="flex items-center gap-2">
                  {annotations.some((a) => a.source === 'ai') && (
                    <button
                      type="button"
                      onClick={handleClearAiAnnotations}
                      className="text-[11px] font-medium text-muted-foreground hover:text-destructive cursor-pointer"
                    >
                      Clear AI
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTool('circle')}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline cursor-pointer"
                  >
                    <CircleIcon className="h-3 w-3" />
                    <span>+ Draw Circle</span>
                  </button>
                </div>
              </div>

              {annotations.length === 0 ? (
                <div className="rounded-lg border border-border bg-muted/30 p-4 text-xs leading-relaxed text-muted-foreground">
                  No circles placed yet. Click <strong>Detect &amp; Circle Regions</strong> above to
                  localize findings with MedGemma, or pick <strong>Draw Circle</strong> in the
                  toolbar and drag directly over any area on the X-ray.
                </div>
              ) : (
                <div className="max-h-52 divide-y divide-border overflow-y-auto rounded-lg border border-border">
                  {annotations.map((item, idx) => {
                    const meta = SEVERITY_META[item.severity];
                    const isSelected = item.id === selectedAnnotationId;
                    const isHidden = item.visible === false;
                    return (
                      <div
                        key={item.id}
                        className={cn(
                          'flex items-start gap-2.5 p-2.5 transition-colors',
                          isSelected ? 'bg-teal-50/50' : 'hover:bg-muted/40',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedAnnotationId(item.id)}
                          className="flex min-w-0 flex-1 items-start gap-2.5 text-left cursor-pointer"
                        >
                          <span
                            style={{ backgroundColor: meta.badgeBg }}
                            className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold text-white"
                          >
                            {idx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold text-foreground">
                              {item.title}
                            </p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {meta.label} · {item.source === 'ai' ? 'AI detected' : 'Manual'} ·{' '}
                              <span className="font-mono tabular-nums">
                                {Math.round(item.x)}%, {Math.round(item.y)}%
                              </span>
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleAnnotationVisibility(item.id)}
                            aria-label={isHidden ? 'Show marker' : 'Hide marker'}
                            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                          >
                            {isHidden ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteAnnotation(item.id)}
                            aria-label={`Delete ${item.title}`}
                            className="rounded p-1 text-muted-foreground hover:bg-red-50 hover:text-destructive cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Selected Marker Editor */}
            {selectedAnnotation && (
              <>
                <Separator />
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-xs font-semibold text-foreground">
                      Selected Region Info
                    </h3>
                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      x: {selectedAnnotation.x}% · y: {selectedAnnotation.y}%
                    </span>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="roi-title"
                      className="block text-[11px] font-medium text-muted-foreground"
                    >
                      Issue / Region Title
                    </label>
                    <Input
                      id="roi-title"
                      value={selectedAnnotation.title}
                      onChange={(e) => handleUpdateSelected({ title: e.target.value })}
                      className="h-8 text-xs"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label
                        htmlFor="roi-severity"
                        className="block text-[11px] font-medium text-muted-foreground"
                      >
                        Severity Level
                      </label>
                      <select
                        id="roi-severity"
                        value={selectedAnnotation.severity}
                        onChange={(e) =>
                          handleUpdateSelected({
                            severity: e.target.value as XrayAnnotationSeverity,
                          })
                        }
                        className="h-8 w-full rounded-lg border border-border bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      >
                        {SEVERITY_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {selectedAnnotation.shape === 'circle' && (
                      <div className="space-y-1">
                        <label
                          htmlFor="roi-radius"
                          className="flex items-center justify-between text-[11px] font-medium text-muted-foreground"
                        >
                          <span>Circle Size</span>
                          <span className="font-mono tabular-nums text-foreground">
                            {selectedAnnotation.radius}%
                          </span>
                        </label>
                        <input
                          id="roi-radius"
                          type="range"
                          min={4}
                          max={34}
                          step={0.5}
                          value={selectedAnnotation.radius}
                          onChange={(e) =>
                            handleUpdateSelected({ radius: Number.parseFloat(e.target.value) })
                          }
                          className="mt-1.5 w-full accent-primary cursor-pointer"
                        />
                      </div>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="roi-finding"
                      className="block text-[11px] font-medium text-muted-foreground"
                    >
                      On-Image Observation (shown in info card)
                    </label>
                    <Textarea
                      id="roi-finding"
                      rows={2}
                      value={selectedAnnotation.finding}
                      onChange={(e) => handleUpdateSelected({ finding: e.target.value })}
                      className="min-h-[58px] text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="roi-note"
                      className="block text-[11px] font-medium text-muted-foreground"
                    >
                      Clinical Context &amp; Doctor Question
                    </label>
                    <Textarea
                      id="roi-note"
                      rows={3}
                      value={selectedAnnotation.clinicalNote}
                      onChange={(e) => handleUpdateSelected({ clinicalNote: e.target.value })}
                      className="min-h-[72px] text-xs"
                    />
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleAskInChat(selectedAnnotation)}
                    className="w-full"
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5" />
                    <span>Ask MedGemma About This Circle</span>
                  </Button>
                </div>
              </>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
