import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertCircle,
  Check,
  Copy,
  FileText,
  Image as ImageIcon,
  RefreshCw,
  Stethoscope,
  User,
} from 'lucide-react';
import { toast } from 'sonner';
import { TypingIndicator } from '@/src/components/chat/TypingIndicator';
import type { ChatMessage as ChatMessageType } from '@/src/types/medical';
import { formatTimestamp } from '@/src/utils/format';

interface ChatMessageProps {
  message: ChatMessageType;
  isLatestAssistant: boolean;
  canRegenerate: boolean;
  onRegenerate?: (messageId: string) => void;
  onInspectDocument?: (docId: string) => void;
}

export function ChatMessage({
  message,
  isLatestAssistant,
  canRegenerate,
  onRegenerate,
  onInspectDocument,
}: ChatMessageProps) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === 'user';

  const handleCopy = async () => {
    if (!message.content.trim()) return;
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      toast.success('Copied response to clipboard.');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Clipboard access is unavailable in this browser.');
    }
  };

  if (isUser) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] space-y-2 sm:max-w-[75%]">
          {message.attachments.length > 0 && (
            <div className="flex flex-wrap justify-end gap-2">
              {message.attachments.map((att) => (
                <button
                  key={att.documentId}
                  type="button"
                  onClick={() => onInspectDocument?.(att.documentId)}
                  className="flex items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5 text-left text-xs transition-colors hover:border-primary/50 hover:bg-muted cursor-pointer"
                >
                  {att.kind === 'image' && att.previewUrl ? (
                    <img
                      src={att.previewUrl}
                      alt={att.name}
                      referrerPolicy="no-referrer"
                      className="h-7 w-7 rounded object-cover bg-slate-950"
                    />
                  ) : (
                    <span className="flex h-7 w-7 items-center justify-center rounded bg-muted text-clinical-blue">
                      {att.kind === 'pdf' ? (
                        <FileText className="h-3.5 w-3.5" />
                      ) : (
                        <ImageIcon className="h-3.5 w-3.5" />
                      )}
                    </span>
                  )}
                  <span className="max-w-[180px] truncate font-medium text-foreground">
                    {att.name}
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="flex items-start justify-end gap-2.5">
            <div className="rounded-2xl rounded-tr-sm border border-teal-200/80 bg-teal-50/70 px-4 py-3 text-sm leading-relaxed text-slate-900">
              <p className="whitespace-pre-wrap break-words">{message.content}</p>
            </div>
            <div
              className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-slate-600"
              aria-hidden="true"
            >
              <User className="h-4 w-4" />
            </div>
          </div>

          <p className="pr-11 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
            You · {formatTimestamp(message.createdAt)}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-3">
      <div
        className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-teal-200 bg-teal-50 text-primary"
        aria-hidden="true"
      >
        <Stethoscope className="h-4 w-4" />
      </div>

      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          <span className="font-display font-semibold text-foreground">MedGemma AI</span>
          <span aria-hidden="true">·</span>
          <span>{message.modelName ?? 'On-Device LiteRT-LM'}</span>
          {message.usedVision && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-clinical-blue">Vision input</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{formatTimestamp(message.createdAt)}</span>
        </div>

        <div className="rounded-xl border border-border bg-background px-4 py-3.5 sm:px-5 sm:py-4">
          {message.error ? (
            <div className="flex items-start gap-2.5 text-sm text-clinical-abnormal">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-1">
                <p className="font-medium">Local inference interrupted</p>
                <p className="text-xs leading-relaxed text-slate-700">{message.error}</p>
              </div>
            </div>
          ) : message.content.trim().length > 0 ? (
            <div className="clinical-prose">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
            </div>
          ) : (
            <TypingIndicator />
          )}

          {message.isStreaming && message.content.trim().length > 0 && (
            <div className="mt-3 border-t border-border pt-2.5">
              <TypingIndicator label="Streaming local response" />
            </div>
          )}

          {message.finishReason === 'max_tokens' && !message.isStreaming && (
            <p className="mt-3 border-t border-border pt-2 text-xs text-clinical-warning">
              Reached the configured on-device context or output token limit. Ask a focused
              follow-up question to continue.
            </p>
          )}
        </div>

        {!message.isStreaming && (
          <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs text-muted-foreground">
            {message.content.trim().length > 0 && (
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-clinical-normal" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            )}

            {isLatestAssistant && canRegenerate && onRegenerate && (
              <button
                type="button"
                onClick={() => onRegenerate(message.id)}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Regenerate</span>
              </button>
            )}

            <span className="text-[11px] text-slate-400">
              Informational only — verify with a qualified clinician
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
