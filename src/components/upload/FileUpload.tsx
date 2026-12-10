import { useDropzone } from 'react-dropzone';
import { FileText, Image as ImageIcon, ShieldCheck, Upload } from 'lucide-react';
import { APP_CONFIG } from '@/src/config/appConfig';
import { useMedicalUpload } from '@/src/hooks/useMedicalUpload';
import { Progress } from '@/src/components/ui/progress';
import { cn } from '@/src/utils/cn';

interface FileUploadProps {
  compact?: boolean;
  onUploaded?: (docIds: string[]) => void;
  className?: string;
}

export function FileUpload({ compact = false, onUploaded, className }: FileUploadProps) {
  const { activeUploads, isUploading, handleFiles } = useMedicalUpload();

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    accept: {
      'application/pdf': ['.pdf'],
      'image/jpeg': ['.jpg', '.jpeg'],
      'image/png': ['.png'],
      'image/webp': ['.webp'],
    },
    maxSize: APP_CONFIG.maxFileSizeBytes,
    multiple: true,
    noClick: false,
    onDropAccepted: async (acceptedFiles) => {
      const docs = await handleFiles(acceptedFiles);
      if (docs.length > 0 && onUploaded) {
        onUploaded(docs.map((d) => d.id));
      }
    },
  });

  if (compact) {
    return (
      <div className={className}>
        <input {...getInputProps()} />
        <button
          type="button"
          onClick={open}
          disabled={isUploading}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Upload className="h-3.5 w-3.5 text-primary" />
          <span>{isUploading ? 'Processing...' : 'Attach Report / X-Ray'}</span>
        </button>
      </div>
    );
  }

  return (
    <div className={cn('space-y-3', className)}>
      <div
        {...getRootProps()}
        className={cn(
          'group relative flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-8 text-center transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          isDragActive
            ? 'border-primary bg-teal-50/60'
            : 'border-slate-300 bg-muted/60 hover:border-primary/70 hover:bg-muted',
        )}
      >
        <input {...getInputProps()} aria-label="Upload medical reports or X-ray images" />

        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-background text-primary">
          <Upload className="h-5 w-5" />
        </div>

        <p className="font-display text-sm font-semibold text-foreground">
          {isDragActive
            ? 'Drop medical files to process locally'
            : 'Drag and drop lab reports or X-ray images, or click to browse'}
        </p>

        <div className="mt-2 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <FileText className="h-3.5 w-3.5 text-clinical-blue" />
            PDF Lab Reports (CBC, LFT, KFT, Lipid, Thyroid, Diabetes, Urine)
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1">
            <ImageIcon className="h-3.5 w-3.5 text-primary" />
            JPG, PNG, WebP X-Rays &amp; Scans
          </span>
        </div>

        <div className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
          <ShieldCheck className="h-3.5 w-3.5 text-primary" />
          <span>Processed 100% locally on your device · Saved in browser IndexedDB · Up to 25 MB</span>
        </div>
      </div>

      {activeUploads.length > 0 && (
        <div className="space-y-2 rounded-lg border border-border bg-background p-3">
          {activeUploads.map((item) => (
            <div key={item.tempId} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-medium text-foreground">{item.fileName}</span>
                <span className="font-mono tabular-nums text-muted-foreground">
                  {item.percent}%
                </span>
              </div>
              <Progress value={item.percent} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
