import { FileText, Image as ImageIcon, PanelRightOpen, X } from 'lucide-react';
import { DOCUMENT_CATEGORY_LABELS } from '@/src/config/appConfig';
import type { UploadedMedicalDocument } from '@/src/types/medical';
import { formatBytes } from '@/src/utils/format';
import { cn } from '@/src/utils/cn';

interface UploadedFilesProps {
  documents: UploadedMedicalDocument[];
  activeInspectId?: string | null;
  onInspect?: (docId: string) => void;
  onRemove?: (docId: string) => void;
  compact?: boolean;
}

export function UploadedFiles({
  documents,
  activeInspectId,
  onInspect,
  onRemove,
  compact = false,
}: UploadedFilesProps) {
  if (documents.length === 0) return null;

  return (
    <div className={cn('flex flex-wrap gap-2', !compact && 'grid grid-cols-1 sm:grid-cols-2')}>
      {documents.map((doc) => {
        const abnormalCount = doc.analysis.abnormalValues.length;
        const isSelected = activeInspectId === doc.id;
        const categoryLabel = DOCUMENT_CATEGORY_LABELS[doc.category] ?? 'Document';

        return (
          <div
            key={doc.id}
            className={cn(
              'group flex items-center gap-2.5 rounded-lg border px-3 py-2 transition-colors',
              isSelected
                ? 'border-primary/60 bg-teal-50/40'
                : 'border-border bg-background hover:bg-muted/60',
              compact ? 'max-w-[270px]' : 'w-full',
            )}
          >
            {doc.kind === 'image' && doc.previewUrl ? (
              <img
                src={doc.previewUrl}
                alt={doc.name}
                referrerPolicy="no-referrer"
                className="h-9 w-9 shrink-0 rounded-md border border-border object-cover bg-slate-950"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border bg-muted text-clinical-blue">
                {doc.kind === 'pdf' ? (
                  <FileText className="h-4 w-4" />
                ) : (
                  <ImageIcon className="h-4 w-4" />
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => onInspect?.(doc.id)}
              className="min-w-0 flex-1 text-left cursor-pointer focus-visible:outline-none"
            >
              <p className="truncate text-xs font-medium text-foreground">{doc.name}</p>
              <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                {categoryLabel} · <span className="font-mono tabular-nums">{formatBytes(doc.sizeBytes)}</span>
                {abnormalCount > 0 && (
                  <>
                    {' '}
                    · <span className="font-medium text-clinical-abnormal">{abnormalCount} flagged</span>
                  </>
                )}
              </p>
            </button>

            <div className="flex items-center gap-1 shrink-0">
              {onInspect && !compact && (
                <button
                  type="button"
                  onClick={() => onInspect(doc.id)}
                  aria-label={`Inspect ${doc.name}`}
                  className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
                >
                  <PanelRightOpen className="h-3.5 w-3.5" />
                </button>
              )}
              {onRemove && (
                <button
                  type="button"
                  onClick={() => onRemove(doc.id)}
                  aria-label={`Remove ${doc.name}`}
                  className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-red-50 hover:text-destructive cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
