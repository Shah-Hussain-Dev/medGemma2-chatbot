import { useState } from 'react';
import { FileText, Image as ImageIcon, Maximize2 } from 'lucide-react';
import { DOCUMENT_CATEGORY_LABELS } from '@/src/config/appConfig';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import type { UploadedMedicalDocument } from '@/src/types/medical';
import { formatBytes } from '@/src/utils/format';

interface FilePreviewProps {
  document: UploadedMedicalDocument;
}

export function FilePreview({ document }: FilePreviewProps) {
  const [expanded, setExpanded] = useState(false);
  const categoryLabel = DOCUMENT_CATEGORY_LABELS[document.category] ?? 'Medical Document';

  if (document.kind === 'image' && document.previewUrl) {
    return (
      <>
        <div className="overflow-hidden rounded-lg border border-border bg-slate-950">
          <div className="relative flex max-h-60 items-center justify-center overflow-hidden bg-slate-950">
            <img
              src={document.previewUrl}
              alt={document.name}
              referrerPolicy="no-referrer"
              className="max-h-60 w-full object-contain"
            />
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="absolute right-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-md bg-slate-900/80 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-slate-900 cursor-pointer"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span>Inspect</span>
            </button>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-300">
            <span className="truncate font-medium">{document.name}</span>
            <span className="font-mono tabular-nums shrink-0 text-slate-400">
              {document.imageWidth && document.imageHeight
                ? `${document.imageWidth}×${document.imageHeight}px`
                : formatBytes(document.sizeBytes)}
            </span>
          </div>
        </div>

        <Dialog open={expanded} onOpenChange={setExpanded}>
          <DialogContent className="max-w-3xl">
            <DialogHeader>
              <DialogTitle>{document.name}</DialogTitle>
              <DialogDescription>
                {categoryLabel} · {formatBytes(document.sizeBytes)}
                {document.imageWidth && document.imageHeight
                  ? ` · ${document.imageWidth}×${document.imageHeight}px`
                  : ''}
              </DialogDescription>
            </DialogHeader>
            <div className="flex max-h-[70vh] items-center justify-center overflow-auto rounded-lg bg-slate-950 p-3">
              <img
                src={document.previewUrl}
                alt={document.name}
                referrerPolicy="no-referrer"
                className="max-h-[65vh] w-auto object-contain"
              />
            </div>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return (
    <div className="rounded-lg border border-border bg-muted/60 p-3">
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-background text-clinical-blue">
          {document.kind === 'pdf' ? (
            <FileText className="h-4 w-4" />
          ) : (
            <ImageIcon className="h-4 w-4" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-foreground">{document.name}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {categoryLabel} · <span className="font-mono tabular-nums">{formatBytes(document.sizeBytes)}</span>
            {document.pageCount ? ` · ${document.pageCount} page${document.pageCount === 1 ? '' : 's'}` : ''}
          </p>
        </div>
      </div>

      {document.extractedText.trim().length > 0 && (
        <details className="mt-2.5 border-t border-border pt-2">
          <summary className="cursor-pointer text-xs font-medium text-clinical-blue hover:underline">
            View extracted PDF text ({document.extractedText.length.toLocaleString()} chars)
          </summary>
          <pre className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-background p-2.5 font-mono text-[11px] leading-relaxed text-slate-700">
            {document.extractedText.slice(0, 4000)}
            {document.extractedText.length > 4000 ? '\n\n[Preview truncated — full text preserved in session context]' : ''}
          </pre>
        </details>
      )}
    </div>
  );
}
