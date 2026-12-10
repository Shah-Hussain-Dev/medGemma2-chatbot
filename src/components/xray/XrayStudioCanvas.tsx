import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Circle as CircleIcon,
  Eye,
  EyeOff,
  Hand,
  MapPin,
  MousePointer2,
  RotateCw,
  SlidersHorizontal,
  SunMedium,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import type { XrayAnnotation, XrayAnnotationSeverity } from '@/src/types/medical';
import { cn } from '@/src/utils/cn';

export type XrayStudioTool = 'select' | 'circle' | 'pin' | 'pan';

export interface XrayViewportFilters {
  brightness: number;
  contrast: number;
  invert: boolean;
  rotation: 0 | 90 | 180 | 270;
}

export const SEVERITY_META: Record<
  XrayAnnotationSeverity,
  { label: string; stroke: string; fill: string; badgeBg: string; textClass: string }
> = {
  urgent: {
    label: 'Urgent',
    stroke: '#EF4444',
    fill: 'rgba(239, 68, 68, 0.14)',
    badgeBg: '#DC2626',
    textClass: 'text-red-400',
  },
  moderate: {
    label: 'Moderate',
    stroke: '#F59E0B',
    fill: 'rgba(245, 158, 11, 0.14)',
    badgeBg: '#D97706',
    textClass: 'text-amber-400',
  },
  attention: {
    label: 'Attention',
    stroke: '#14B8A6',
    fill: 'rgba(20, 184, 166, 0.14)',
    badgeBg: '#0D9488',
    textClass: 'text-teal-400',
  },
  normal_landmark: {
    label: 'Landmark',
    stroke: '#22C55E',
    fill: 'rgba(34, 197, 94, 0.12)',
    badgeBg: '#16A34A',
    textClass: 'text-emerald-400',
  },
};

interface XrayStudioCanvasProps {
  imageUrl: string;
  imageName: string;
  imageWidth: number;
  imageHeight: number;
  annotations: XrayAnnotation[];
  selectedId: string | null;
  activeTool: XrayStudioTool;
  showCircles: boolean;
  showInfoOverlays: boolean;
  filters: XrayViewportFilters;
  onToolChange: (tool: XrayStudioTool) => void;
  onSelectAnnotation: (id: string | null) => void;
  onCreateAnnotation: (draft: {
    x: number;
    y: number;
    radius: number;
    shape: 'circle' | 'pin';
  }) => void;
  onMoveAnnotation: (id: string, x: number, y: number) => void;
  onToggleShowCircles: () => void;
  onToggleShowInfoOverlays: () => void;
  onChangeFilters: (patch: Partial<XrayViewportFilters>) => void;
  onResetFilters: () => void;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function clientPointToImagePercent(
  clientX: number,
  clientY: number,
  rect: DOMRect,
  rotation: 0 | 90 | 180 | 270,
): { x: number; y: number } {
  const u = (clientX - rect.left) / Math.max(1, rect.width);
  const v = (clientY - rect.top) / Math.max(1, rect.height);

  let rx = u;
  let ry = v;
  if (rotation === 90) {
    rx = v;
    ry = 1 - u;
  } else if (rotation === 180) {
    rx = 1 - u;
    ry = 1 - v;
  } else if (rotation === 270) {
    rx = 1 - v;
    ry = u;
  }

  return {
    x: clamp(rx * 100, 1, 99),
    y: clamp(ry * 100, 1, 99),
  };
}

export function XrayStudioCanvas({
  imageUrl,
  imageName,
  imageWidth,
  imageHeight,
  annotations,
  selectedId,
  activeTool,
  showCircles,
  showInfoOverlays,
  filters,
  onToolChange,
  onSelectAnnotation,
  onCreateAnnotation,
  onMoveAnnotation,
  onToggleShowCircles,
  onToggleShowInfoOverlays,
  onChangeFilters,
  onResetFilters,
}: XrayStudioCanvasProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const mediaFrameRef = useRef<HTMLDivElement | null>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [adjustOpen, setAdjustOpen] = useState(false);

  const [drawDraft, setDrawDraft] = useState<{
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
  } | null>(null);

  const dragStateRef = useRef<
    | { type: 'none' }
    | { type: 'pan'; startClientX: number; startClientY: number; startPanX: number; startPanY: number }
    | { type: 'move'; annotationId: string }
    | { type: 'draw'; startX: number; startY: number }
  >({ type: 'none' });

  const safeW = Math.max(imageWidth || 1000, 100);
  const safeH = Math.max(imageHeight || 1000, 100);
  const baseDim = Math.min(safeW, safeH);

  // Reset zoom/pan when switching X-ray images
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [imageUrl]);

  const visibleAnnotations = useMemo(
    () => annotations.filter((a) => a.visible !== false),
    [annotations],
  );

  const handleResetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    onResetFilters();
  }, [onResetFilters]);

  const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.14 : -0.14;
    setZoom((prev) => clamp(Math.round((prev + delta) * 100) / 100, 0.5, 4));
  }, []);

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 1 || activeTool === 'pan') {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragStateRef.current = {
        type: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
      };
      return;
    }

    const mediaEl = mediaFrameRef.current;
    if (!mediaEl) return;
    const rect = mediaEl.getBoundingClientRect();
    const insideMedia =
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom;

    if (!insideMedia) {
      if (activeTool === 'select') {
        onSelectAnnotation(null);
      }
      return;
    }

    const pt = clientPointToImagePercent(e.clientX, e.clientY, rect, filters.rotation);

    if (activeTool === 'pin') {
      onCreateAnnotation({
        x: Math.round(pt.x * 10) / 10,
        y: Math.round(pt.y * 10) / 10,
        radius: 6,
        shape: 'pin',
      });
      return;
    }

    if (activeTool === 'circle') {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragStateRef.current = {
        type: 'draw',
        startX: pt.x,
        startY: pt.y,
      };
      setDrawDraft({
        startX: pt.x,
        startY: pt.y,
        currentX: pt.x,
        currentY: pt.y,
      });
      return;
    }

    if (activeTool === 'select') {
      onSelectAnnotation(null);
      e.currentTarget.setPointerCapture(e.pointerId);
      dragStateRef.current = {
        type: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
      };
    }
  };

  const handleAnnotationPointerDown = (
    e: React.PointerEvent<Element>,
    annotationId: string,
  ) => {
    e.stopPropagation();
    onSelectAnnotation(annotationId);
    if (activeTool === 'select' && stageRef.current) {
      stageRef.current.setPointerCapture(e.pointerId);
      dragStateRef.current = { type: 'move', annotationId };
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (drag.type === 'none') return;

    if (drag.type === 'pan') {
      setPan({
        x: drag.startPanX + (e.clientX - drag.startClientX),
        y: drag.startPanY + (e.clientY - drag.startClientY),
      });
      return;
    }

    const mediaEl = mediaFrameRef.current;
    if (!mediaEl) return;
    const rect = mediaEl.getBoundingClientRect();
    const pt = clientPointToImagePercent(e.clientX, e.clientY, rect, filters.rotation);

    if (drag.type === 'move') {
      onMoveAnnotation(
        drag.annotationId,
        Math.round(pt.x * 10) / 10,
        Math.round(pt.y * 10) / 10,
      );
      return;
    }

    if (drag.type === 'draw') {
      setDrawDraft((prev) =>
        prev
          ? {
              ...prev,
              currentX: pt.x,
              currentY: pt.y,
            }
          : null,
      );
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    dragStateRef.current = { type: 'none' };

    if (stageRef.current?.hasPointerCapture(e.pointerId)) {
      stageRef.current.releasePointerCapture(e.pointerId);
    }

    if (drag.type === 'draw' && drawDraft) {
      const dxPx = ((drawDraft.currentX - drawDraft.startX) / 100) * safeW;
      const dyPx = ((drawDraft.currentY - drawDraft.startY) / 100) * safeH;
      const distPct = (Math.hypot(dxPx, dyPx) / baseDim) * 100;

      // If user clicked with tiny drag, place a well-proportioned 10% circle at click point
      const finalRadius = distPct < 2.2 ? 10 : clamp(Math.round(distPct * 10) / 10, 4, 34);
      onCreateAnnotation({
        x: Math.round(drawDraft.startX * 10) / 10,
        y: Math.round(drawDraft.startY * 10) / 10,
        radius: finalRadius,
        shape: 'circle',
      });
      setDrawDraft(null);
    }
  };

  const draftCircleGeometry = useMemo(() => {
    if (!drawDraft) return null;
    const cx = (drawDraft.startX / 100) * safeW;
    const cy = (drawDraft.startY / 100) * safeH;
    const dx = ((drawDraft.currentX - drawDraft.startX) / 100) * safeW;
    const dy = ((drawDraft.currentY - drawDraft.startY) / 100) * safeH;
    const r = Math.max(Math.hypot(dx, dy), 0.03 * baseDim);
    return { cx, cy, r };
  }, [drawDraft, safeW, safeH, baseDim]);

  const filterCss = `brightness(${filters.brightness}%) contrast(${filters.contrast}%)${filters.invert ? ' invert(1)' : ''}`;
  const cursorClass =
    activeTool === 'pan'
      ? 'cursor-grab active:cursor-grabbing'
      : activeTool === 'circle' || activeTool === 'pin'
        ? 'cursor-crosshair'
        : 'cursor-default';

  return (
    <div className="flex h-full min-h-[460px] flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-950 text-slate-100">
      {/* Radiology Lightbox Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/95 px-3 py-2">
        {/* Drawing & Navigation Tools */}
        <div className="flex items-center gap-1 rounded-lg bg-slate-950 p-1 border border-slate-800">
          <button
            type="button"
            onClick={() => onToolChange('select')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
              activeTool === 'select'
                ? 'bg-teal-600 text-white'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white',
            )}
          >
            <MousePointer2 className="h-3.5 w-3.5" />
            <span>Select / Move</span>
          </button>

          <button
            type="button"
            onClick={() => onToolChange('circle')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
              activeTool === 'circle'
                ? 'bg-teal-600 text-white'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white',
            )}
          >
            <CircleIcon className="h-3.5 w-3.5" />
            <span>Draw Circle</span>
          </button>

          <button
            type="button"
            onClick={() => onToolChange('pin')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
              activeTool === 'pin'
                ? 'bg-teal-600 text-white'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white',
            )}
          >
            <MapPin className="h-3.5 w-3.5" />
            <span>Info Pin</span>
          </button>

          <button
            type="button"
            onClick={() => onToolChange('pan')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
              activeTool === 'pan'
                ? 'bg-teal-600 text-white'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white',
            )}
          >
            <Hand className="h-3.5 w-3.5" />
            <span>Pan</span>
          </button>
        </div>

        {/* Viewport & Overlay Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleShowCircles}
            title="Toggle circle markers on X-ray"
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
              showCircles
                ? 'border-slate-700 bg-slate-800 text-slate-100'
                : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200',
            )}
          >
            {showCircles ? <Eye className="h-3.5 w-3.5 text-teal-400" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span>Circles</span>
          </button>

          <button
            type="button"
            onClick={onToggleShowInfoOverlays}
            title="Toggle floating clinical info cards on X-ray"
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
              showInfoOverlays
                ? 'border-slate-700 bg-slate-800 text-slate-100'
                : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200',
            )}
          >
            {showInfoOverlays ? (
              <Eye className="h-3.5 w-3.5 text-teal-400" />
            ) : (
              <EyeOff className="h-3.5 w-3.5" />
            )}
            <span>Info Cards</span>
          </button>

          <div className="flex items-center gap-0.5 rounded-md border border-slate-800 bg-slate-950 px-1 py-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => clamp(Math.round((z - 0.2) * 100) / 100, 0.5, 4))}
              aria-label="Zoom out"
              className="rounded p-1 text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-[44px] text-center font-mono text-[11px] tabular-nums text-slate-300">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => clamp(Math.round((z + 0.2) * 100) / 100, 0.5, 4))}
              aria-label="Zoom in"
              className="rounded p-1 text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              onChangeFilters({
                rotation: ((filters.rotation + 90) % 360) as 0 | 90 | 180 | 270,
              })
            }
            title="Rotate 90 degrees"
            className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-950 px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setAdjustOpen((prev) => !prev)}
            title="Brightness, contrast & invert X-ray"
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
              adjustOpen
                ? 'border-teal-600 bg-teal-950/60 text-teal-300'
                : 'border-slate-800 bg-slate-950 text-slate-300 hover:bg-slate-800 hover:text-white',
            )}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Tone</span>
          </button>

          <button
            type="button"
            onClick={handleResetView}
            title="Reset zoom, rotation, and tone"
            className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-950 px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Optional Radiology Tone Strip */}
      {adjustOpen && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-slate-800 bg-slate-900/80 px-4 py-2.5 text-xs">
          <label className="flex items-center gap-2.5">
            <SunMedium className="h-3.5 w-3.5 text-slate-400" />
            <span className="text-slate-300">Brightness</span>
            <input
              type="range"
              min={50}
              max={180}
              value={filters.brightness}
              onChange={(e) => onChangeFilters({ brightness: Number(e.target.value) })}
              className="w-24 accent-teal-500 cursor-pointer"
            />
            <span className="w-9 font-mono text-[11px] tabular-nums text-slate-400">
              {filters.brightness}%
            </span>
          </label>

          <label className="flex items-center gap-2.5">
            <span className="text-slate-300">Contrast</span>
            <input
              type="range"
              min={60}
              max={220}
              value={filters.contrast}
              onChange={(e) => onChangeFilters({ contrast: Number(e.target.value) })}
              className="w-24 accent-teal-500 cursor-pointer"
            />
            <span className="w-9 font-mono text-[11px] tabular-nums text-slate-400">
              {filters.contrast}%
            </span>
          </label>

          <button
            type="button"
            onClick={() => onChangeFilters({ invert: !filters.invert })}
            className={cn(
              'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
              filters.invert
                ? 'border-teal-500 bg-teal-600/20 text-teal-300'
                : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800',
            )}
          >
            {filters.invert ? 'Inverted Film (On)' : 'Invert Film'}
          </button>
        </div>
      )}

      {/* Lightbox Viewing Canvas */}
      <div
        ref={stageRef}
        onWheel={handleWheel}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerUp}
        className={cn(
          'relative flex min-h-0 flex-1 items-center justify-center overflow-hidden select-none touch-none p-6',
          cursorClass,
        )}
      >
        <div
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
          className="relative flex max-h-full max-w-full items-center justify-center transition-transform duration-75 ease-out"
        >
          <div
            ref={mediaFrameRef}
            style={{
              transform: `rotate(${filters.rotation}deg)`,
            }}
            className="relative inline-block max-h-full max-w-full"
          >
            <img
              src={imageUrl}
              alt={imageName}
              draggable={false}
              referrerPolicy="no-referrer"
              style={{
                filter: filterCss,
              }}
              className="block max-h-[64vh] w-auto max-w-full rounded-sm object-contain"
            />

            {/* Synchronized SVG Layer for True-Aspect Circles & Leader Lines */}
            {(showCircles || draftCircleGeometry) && (
              <svg
                viewBox={`0 0 ${safeW} ${safeH}`}
                className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
              >
                {showCircles &&
                  visibleAnnotations.map((ann, idx) => {
                    const meta = SEVERITY_META[ann.severity];
                    const isSelected = ann.id === selectedId;
                    const cx = (ann.x / 100) * safeW;
                    const cy = (ann.y / 100) * safeH;
                    const r = (ann.radius / 100) * baseDim;
                    const strokeW = Math.max(2, baseDim * 0.0042) / Math.sqrt(zoom);
                    const badgeR = Math.max(11, baseDim * 0.022);
                    const badgeX = ann.shape === 'pin' ? cx : cx - r * 0.7;
                    const badgeY = ann.shape === 'pin' ? cy : cy - r * 0.7;

                    return (
                      <g key={ann.id} className="pointer-events-auto">
                        {ann.shape === 'circle' ? (
                          <>
                            {isSelected && (
                              <circle
                                cx={cx}
                                cy={cy}
                                r={r + strokeW * 1.8}
                                fill="none"
                                stroke="#FFFFFF"
                                strokeOpacity={0.75}
                                strokeWidth={strokeW * 0.75}
                                strokeDasharray={`${strokeW * 2.5} ${strokeW * 1.8}`}
                              />
                            )}
                            <circle
                              cx={cx}
                              cy={cy}
                              r={r}
                              fill={isSelected ? meta.fill : 'transparent'}
                              stroke={meta.stroke}
                              strokeWidth={isSelected ? strokeW * 1.35 : strokeW}
                              onPointerDown={(ev) => handleAnnotationPointerDown(ev, ann.id)}
                              className={
                                activeTool === 'select' ? 'cursor-move' : 'cursor-pointer'
                              }
                            />
                            {/* Subtle center crosshair on selected circle */}
                            {isSelected && (
                              <g stroke={meta.stroke} strokeWidth={strokeW * 0.65} opacity={0.8}>
                                <line x1={cx - r * 0.16} y1={cy} x2={cx + r * 0.16} y2={cy} />
                                <line x1={cx} y1={cy - r * 0.16} x2={cx} y2={cy + r * 0.16} />
                              </g>
                            )}
                          </>
                        ) : (
                          <circle
                            cx={cx}
                            cy={cy}
                            r={badgeR * 1.35}
                            fill={meta.fill}
                            stroke={meta.stroke}
                            strokeWidth={strokeW}
                            onPointerDown={(ev) => handleAnnotationPointerDown(ev, ann.id)}
                            className={activeTool === 'select' ? 'cursor-move' : 'cursor-pointer'}
                          />
                        )}

                        {/* Numbered Index Badge */}
                        <g
                          onPointerDown={(ev) => handleAnnotationPointerDown(ev, ann.id)}
                          className={activeTool === 'select' ? 'cursor-move' : 'cursor-pointer'}
                        >
                          <circle
                            cx={badgeX}
                            cy={badgeY}
                            r={badgeR}
                            fill={meta.badgeBg}
                            stroke="#0F172A"
                            strokeWidth={Math.max(1.5, strokeW * 0.6)}
                          />
                          <text
                            x={badgeX}
                            y={badgeY}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill="#FFFFFF"
                            fontSize={badgeR * 1.05}
                            fontWeight="700"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {idx + 1}
                          </text>
                        </g>
                      </g>
                    );
                  })}

                {/* Active Draw Circle Preview */}
                {draftCircleGeometry && (
                  <circle
                    cx={draftCircleGeometry.cx}
                    cy={draftCircleGeometry.cy}
                    r={draftCircleGeometry.r}
                    fill="rgba(20, 184, 166, 0.16)"
                    stroke="#2DD4BF"
                    strokeWidth={Math.max(2, baseDim * 0.0045)}
                    strokeDasharray={`${baseDim * 0.014} ${baseDim * 0.009}`}
                  />
                )}
              </svg>
            )}

            {/* Floating Info Callout Cards on the X-Ray */}
            {showInfoOverlays && visibleAnnotations.length > 0 && (
              <div className="pointer-events-none absolute inset-0">
                {visibleAnnotations.map((ann, idx) => {
                  const meta = SEVERITY_META[ann.severity];
                  const isSelected = ann.id === selectedId;
                  const alignRight = ann.x > 62;
                  const alignTop = ann.y > 74;
                  const offsetPx = ann.shape === 'circle' ? Math.min(28, ann.radius * 1.4) : 14;

                  return (
                    <button
                      key={ann.id}
                      type="button"
                      onPointerDown={(ev) => {
                        ev.stopPropagation();
                        onSelectAnnotation(ann.id);
                      }}
                      style={{
                        left: `${ann.x}%`,
                        top: `${ann.y}%`,
                        transform: `translate(${alignRight ? `calc(-100% - ${offsetPx}px)` : `${offsetPx}px`}, ${alignTop ? '-100%' : '8px'}) rotate(-${filters.rotation}deg)`,
                      }}
                      className={cn(
                        'pointer-events-auto absolute z-10 w-44 rounded-lg border bg-slate-950/88 px-2.5 py-2 text-left backdrop-blur-sm transition-colors cursor-pointer shadow-lg',
                        isSelected
                          ? 'border-teal-400 ring-1 ring-teal-400/60'
                          : 'border-slate-700/90 hover:border-slate-500',
                      )}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate font-display text-[11px] font-semibold text-white">
                          <span className="font-mono text-slate-400">#{idx + 1}</span> {ann.title}
                        </span>
                        <span className={cn('text-[10px] font-semibold shrink-0', meta.textClass)}>
                          {meta.label}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-slate-300">
                        {ann.finding}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Instructional Hint */}
        <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 text-[11px] text-slate-400">
          <span className="rounded-md bg-slate-950/80 px-2.5 py-1 border border-slate-800/80">
            {activeTool === 'circle'
              ? 'Click and drag on the X-ray to draw a circle around an area of interest'
              : activeTool === 'pin'
                ? 'Click anywhere on the X-ray to place an info pin'
                : activeTool === 'pan'
                  ? 'Drag to pan · Scroll to zoom'
                  : 'Click a circle to inspect or drag to reposition · Scroll to zoom'}
          </span>
          <span className="hidden sm:inline rounded-md bg-slate-950/80 px-2.5 py-1 border border-slate-800/80 font-mono tabular-nums">
            {safeW} × {safeH} px
          </span>
        </div>
      </div>
    </div>
  );
}
