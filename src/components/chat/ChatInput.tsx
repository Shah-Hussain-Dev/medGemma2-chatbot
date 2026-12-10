import { useEffect, useRef, type KeyboardEvent } from 'react';
import { ArrowUp, Paperclip, Square } from 'lucide-react';
import { UploadedFiles } from '@/src/components/upload/UploadedFiles';
import { Button } from '@/src/components/ui/button';
import { useMedicalUpload } from '@/src/hooks/useMedicalUpload';
import { useChatStore } from '@/src/stores/chatStore';
import { useModelStore } from '@/src/stores/modelStore';
import type { UploadedMedicalDocument } from '@/src/types/medical';

interface ChatInputProps {
  onSend: (text: string) => void;
  onStop: () => void;
  stagedDocuments: UploadedMedicalDocument[];
  onInspectDocument: (docId: string) => void;
  onRemoveStagedDocument: (docId: string) => void;
}

export function ChatInput({
  onSend,
  onStop,
  stagedDocuments,
  onInspectDocument,
  onRemoveStagedDocument,
}: ChatInputProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const composerDraft = useChatStore((s) => s.composerDraft);
  const setComposerDraft = useChatStore((s) => s.setComposerDraft);
  const modelStatus = useModelStore((s) => s.status);
  const { isUploading, handleFiles } = useMedicalUpload();

  const isGenerating = modelStatus === 'generating';
  const canSend =
    !isGenerating && !isUploading && (composerDraft.trim().length > 0 || stagedDocuments.length > 0);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [composerDraft]);

  const handleSubmit = () => {
    if (!canSend) return;
    const text =
      composerDraft.trim() ||
      'Please analyze my uploaded medical report or image in plain language.';
    setComposerDraft('');
    onSend(text);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className="border-t border-border bg-background px-4 py-3 sm:px-6">
      <div className="mx-auto max-w-3xl space-y-2.5">
        {stagedDocuments.length > 0 && (
          <UploadedFiles
            documents={stagedDocuments}
            onInspect={onInspectDocument}
            onRemove={onRemoveStagedDocument}
            compact
          />
        )}

        <div className="flex items-end gap-2 rounded-xl border border-input bg-background p-2 transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/20">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={async (e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (files.length > 0) {
                await handleFiles(files);
              }
            }}
          />

          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={isUploading || isGenerating}
            onClick={() => fileInputRef.current?.click()}
            aria-label="Upload medical report or X-ray image"
            title="Attach medical PDF or X-ray image"
            className="h-9 w-9 shrink-0 text-muted-foreground hover:text-primary"
          >
            <Paperclip className="h-4 w-4" />
          </Button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={composerDraft}
            onChange={(e) => setComposerDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isGenerating}
            placeholder={
              stagedDocuments.length > 0
                ? 'Ask about your uploaded report, lab values, or X-ray...'
                : 'Ask a medical question or attach a lab report / X-ray...'
            }
            className="max-h-42 min-h-[36px] flex-1 resize-none bg-transparent py-1.5 text-sm text-foreground placeholder:text-slate-400 focus:outline-none disabled:opacity-60"
          />

          {isGenerating ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={onStop}
              className="h-9 px-3"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>Stop</span>
            </Button>
          ) : (
            <Button
              type="button"
              size="icon"
              disabled={!canSend}
              onClick={handleSubmit}
              aria-label="Send message"
              className="h-9 w-9 shrink-0"
            >
              <ArrowUp className="h-4 w-4" />
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span>
            On-device inference only · Conversations saved locally in browser IndexedDB
          </span>
          <span className="hidden sm:inline">Enter to send · Shift+Enter for new line</span>
        </div>
      </div>
    </div>
  );
}
