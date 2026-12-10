import { SEVERITY_META, type XrayViewportFilters } from '@/src/components/xray/XrayStudioCanvas';
import type { XrayAnnotation } from '@/src/types/medical';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load X-ray image for export.'));
    img.src = src;
  });
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const next = `${current} ${words[i]}`;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length >= maxLines) break;
    }
  }
  if (lines.length < maxLines) {
    lines.push(current);
  } else if (words.length > 1) {
    lines[lines.length - 1] = `${lines[lines.length - 1].slice(0, -1)}…`;
  }
  return lines;
}

export async function exportAnnotatedXrayPng(params: {
  imageUrl: string;
  fileName: string;
  annotations: XrayAnnotation[];
  filters: XrayViewportFilters;
  showCircles: boolean;
  showInfoOverlays: boolean;
}): Promise<string> {
  const img = await loadImage(params.imageUrl);
  const srcW = img.naturalWidth || img.width || 1000;
  const srcH = img.naturalHeight || img.height || 1000;
  const isQuarterTurn = params.filters.rotation === 90 || params.filters.rotation === 270;

  const outW = isQuarterTurn ? srcH : srcW;
  const outH = isQuarterTurn ? srcW : srcH;
  const baseDim = Math.min(outW, outH);

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas context is unavailable for PNG export.');
  }

  ctx.save();
  ctx.fillStyle = '#020617';
  ctx.fillRect(0, 0, outW, outH);
  ctx.filter = `brightness(${params.filters.brightness}%) contrast(${params.filters.contrast}%)${params.filters.invert ? ' invert(1)' : ''}`;
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((params.filters.rotation * Math.PI) / 180);
  ctx.drawImage(img, -srcW / 2, -srcH / 2, srcW, srcH);
  ctx.restore();

  const visible = params.annotations.filter((a) => a.visible !== false);

  const mapRotatedPoint = (xPct: number, yPct: number): { px: number; py: number } => {
    const nx = xPct / 100;
    const ny = yPct / 100;
    if (params.filters.rotation === 90) {
      return { px: (1 - ny) * outW, py: nx * outH };
    }
    if (params.filters.rotation === 180) {
      return { px: (1 - nx) * outW, py: (1 - ny) * outH };
    }
    if (params.filters.rotation === 270) {
      return { px: ny * outW, py: (1 - nx) * outH };
    }
    return { px: nx * outW, py: ny * outH };
  };

  if (params.showCircles) {
    visible.forEach((ann, idx) => {
      const meta = SEVERITY_META[ann.severity];
      const { px: cx, py: cy } = mapRotatedPoint(ann.x, ann.y);
      const r = (ann.radius / 100) * Math.min(srcW, srcH);
      const strokeW = Math.max(2.5, baseDim * 0.0045);
      const badgeR = Math.max(12, baseDim * 0.022);
      const badgeX = ann.shape === 'pin' ? cx : cx - r * 0.7;
      const badgeY = ann.shape === 'pin' ? cy : cy - r * 0.7;

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, ann.shape === 'pin' ? badgeR * 1.35 : r, 0, Math.PI * 2);
      ctx.fillStyle = meta.fill;
      ctx.fill();
      ctx.lineWidth = strokeW;
      ctx.strokeStyle = meta.stroke;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(badgeX, badgeY, badgeR, 0, Math.PI * 2);
      ctx.fillStyle = meta.badgeBg;
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, strokeW * 0.5);
      ctx.strokeStyle = '#0F172A';
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 ${Math.round(badgeR * 1.05)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1), badgeX, badgeY);
      ctx.restore();
    });
  }

  if (params.showInfoOverlays) {
    const scaleFactor = Math.max(1, baseDim / 780);
    const boxW = Math.round(200 * scaleFactor);
    const pad = Math.round(10 * scaleFactor);
    const titleSize = Math.round(12 * scaleFactor);
    const bodySize = Math.round(11 * scaleFactor);

    visible.forEach((ann, idx) => {
      const meta = SEVERITY_META[ann.severity];
      const { px: cx, py: cy } = mapRotatedPoint(ann.x, ann.y);
      const r = (ann.radius / 100) * Math.min(srcW, srcH);
      const offset = ann.shape === 'circle' ? Math.min(r * 0.75 + 14 * scaleFactor, 70 * scaleFactor) : 20 * scaleFactor;

      ctx.save();
      ctx.font = `500 ${bodySize}px sans-serif`;
      const bodyLines = wrapTextLines(ctx, ann.finding, boxW - pad * 2, 2);
      const boxH = Math.round(pad * 2 + titleSize * 1.35 + bodyLines.length * (bodySize * 1.35) + 4 * scaleFactor);

      let bx = cx + offset;
      if (bx + boxW > outW - 12) {
        bx = Math.max(12, cx - offset - boxW);
      }
      let by = cy + 8 * scaleFactor;
      if (by + boxH > outH - 12) {
        by = Math.max(12, cy - boxH - 8 * scaleFactor);
      }

      // Leader line
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(bx > cx ? bx : bx + boxW, by + boxH / 2);
      ctx.strokeStyle = meta.stroke;
      ctx.lineWidth = Math.max(1.5, 1.5 * scaleFactor);
      ctx.setLineDash([4 * scaleFactor, 3 * scaleFactor]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Box background
      ctx.fillStyle = 'rgba(2, 6, 23, 0.9)';
      ctx.strokeStyle = meta.stroke;
      ctx.lineWidth = Math.max(1.5, 1.4 * scaleFactor);
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 8 * scaleFactor);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 ${titleSize}px sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`#${idx + 1} ${ann.title}`.slice(0, 26), bx + pad, by + pad, boxW - pad * 2);

      ctx.fillStyle = '#CBD5E1';
      ctx.font = `400 ${bodySize}px sans-serif`;
      bodyLines.forEach((line, lineIdx) => {
        ctx.fillText(
          line,
          bx + pad,
          by + pad + titleSize * 1.4 + lineIdx * (bodySize * 1.32),
          boxW - pad * 2,
        );
      });
      ctx.restore();
    });
  }

  const baseName = params.fileName.replace(/\.[^.]+$/, '') || 'xray-image';
  const exportName = `${baseName}-annotated.png`;

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error('Failed to encode annotated X-ray PNG.'));
    }, 'image/png');
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = exportName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 1500);

  return exportName;
}
