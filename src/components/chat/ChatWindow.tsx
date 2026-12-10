import { useEffect, useMemo, useRef } from 'react';
import {
  Cpu,
  FileText,
  PanelRightOpen,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { ChatInput } from '@/src/components/chat/ChatInput';
import { ChatMessage } from '@/src/components/chat/ChatMessage';
import { SuggestedPrompts } from '@/src/components/chat/SuggestedPrompts';
import { FileUpload } from '@/src/components/upload/FileUpload';
import { UploadedFiles } from '@/src/components/upload/UploadedFiles';
import { Button } from '@/src/components/ui/button';
import { MODEL_STATUS_LABELS } from '@/src/config/appConfig';
import {
  regenerateAssistantMessage,
  resetInferenceSessionBinding,
  sendMedicalMessage,
  stopActiveGeneration,
} from '@/src/services/ai/inferenceService';
import { initializeCachedModelByKey } from '@/src/services/ai/modelManager';
import { useChatStore } from '@/src/stores/chatStore';
import { useModelStore } from '@/src/stores/modelStore';
import type { SuggestedPromptItem, UploadedMedicalDocument } from '@/src/types/medical';

export function ChatWindow() {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const conversations = useChatStore((s) => s.conversations);
  const activeConversationId = useChatStore((s) => s.activeConversationId);
  const documents = useChatStore((s) => s.documents);
  const stagedDocumentIds = useChatStore((s) => s.stagedDocumentIds);
  const activeInspectDocumentId = useChatStore((s) => s.activeInspectDocumentId);
  const createConversation = useChatStore((s) => s.createConversation);
  const clearActiveConversationMessages = useChatStore((s) => s.clearActiveConversationMessages);
  const removeDocument = useChatStore((s) => s.removeDocument);
  const unstageDocumentId = useChatStore((s) => s.unstageDocumentId);
  const setActiveInspectDocumentId = useChatStore((s) => s.setActiveInspectDocumentId);
  const setInsightsDrawerOpen = useChatStore((s) => s.setInsightsDrawerOpen);

  const modelStatus = useModelStore((s) => s.status);
  const runtimeInfo = useModelStore((s) => s.runtimeInfo);
  const cachedModels = useModelStore((s) => s.cachedModels);
  const diagnostics = useModelStore((s) => s.diagnostics);
  const setModelDialogOpen = useModelStore((s) => s.setModelDialogOpen);

  const latestCachedModel = cachedModels[0] ?? null;

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId],
  );

  const threadDocuments = useMemo(() => {
    if (!activeConversation) return [];
    return activeConversation.documentIds
      .map((id) => documents[id])
      .filter((d): d is UploadedMedicalDocument => Boolean(d));
  }, [activeConversation, documents]);

  const stagedDocuments = useMemo(
    () =>
      stagedDocumentIds
        .map((id) => documents[id])
        .filter((d): d is UploadedMedicalDocument => Boolean(d)),
    [stagedDocumentIds, documents],
  );

  const messages = activeConversation?.messages ?? [];
  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'assistant') return messages[i].id;
    }
    return null;
  }, [messages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, messages[messages.length - 1]?.content]);

  const handleInspectDocument = (docId: string) => {
    setActiveInspectDocumentId(docId);
    setInsightsDrawerOpen(true);
  };

  const handleSendText = async (text: string) => {
    if (modelStatus !== 'ready') {
      setModelDialogOpen(true);
      toast.info('Initialize MedGemma 2 E4B (or load your cached model from disk) to start chatting.');
      return;
    }

    const docsToAttach = [...stagedDocumentIds];
    let targetConversationId = activeConversationId;

    if (!targetConversationId) {
      targetConversationId = createConversation('New Medical Consultation', docsToAttach);
    }

    for (const docId of docsToAttach) {
      unstageDocumentId(docId);
    }

    try {
      await sendMedicalMessage({
        conversationId: targetConversationId,
        userText: text,
        newlyAttachedDocIds: docsToAttach,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to complete local inference.';
      toast.error(msg);
    }
  };

  const handleQuickLoadCached = async () => {
    if (!latestCachedModel) return;
    try {
      const info = await initializeCachedModelByKey(latestCachedModel.cacheKey);
      toast.success(`Loaded ${info.displayName} directly from laptop storage.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load cached model.';
      toast.error(msg);
    }
  };

  const handleSelectPrompt = (item: SuggestedPromptItem) => {
    void handleSendText(item.prompt);
  };

  const handleRegenerate = async (assistantMessageId: string) => {
    if (!activeConversationId) return;
    try {
      await regenerateAssistantMessage(activeConversationId, assistantMessageId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not regenerate response.';
      toast.error(msg);
    }
  };

  const handleClearConversation = () => {
    if (!activeConversation) return;
    stopActiveGeneration();
    resetInferenceSessionBinding();
    clearActiveConversationMessages();
    toast.success('Cleared messages in this conversation.');
  };

  const showWelcome = !activeConversation || messages.length === 0;
  const isModelLoading =
    modelStatus === 'initializing' ||
    modelStatus === 'downloading' ||
    modelStatus === 'loading';

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {/* Context strip when active conversation has messages or attached reports */}
      {(!showWelcome || threadDocuments.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            <FileText className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="truncate font-medium text-foreground">
              {activeConversation?.title ?? 'Medical Consultation'}
            </span>
            {threadDocuments.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => {
                    const first = threadDocuments[threadDocuments.length - 1];
                    if (first) handleInspectDocument(first.id);
                  }}
                  className="inline-flex items-center gap-1 font-medium text-clinical-blue hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>
                    {threadDocuments.length} report{threadDocuments.length === 1 ? '' : 's'} in
                    context
                  </span>
                  <PanelRightOpen className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>

          {!showWelcome && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleClearConversation}
              disabled={modelStatus === 'generating'}
              className="h-7 px-2.5 text-xs text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear chat</span>
            </Button>
          )}
        </div>
      )}

      {/* Main scrollable canvas */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6 sm:py-8">
        {showWelcome ? (
          <div className="mx-auto max-w-3xl space-y-8">
            {/* Hero Welcome Heading */}
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 font-medium text-primary">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  100% On-Device WebGPU Execution
                </span>
                <span aria-hidden="true">·</span>
                <span>Saved Locally in Browser IndexedDB</span>
                <span aria-hidden="true">·</span>
                <span>
                  Model:{' '}
                  <strong className="font-medium text-foreground">
                    {runtimeInfo ? runtimeInfo.displayName : MODEL_STATUS_LABELS[modelStatus]}
                  </strong>
                </span>
              </div>

              <h1 className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                Your Personal AI Health Assistant
              </h1>

              <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                Upload your medical reports or X-ray images and understand your health information
                with AI-powered assistance.
              </p>
            </div>

            {/* Model Readiness Action Strip when not yet ready */}
            {modelStatus !== 'ready' && (
              <div className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-muted/60 p-4 sm:flex-row sm:items-center">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-primary">
                    <Cpu className="h-4 w-4" />
                  </div>
                  <div className="space-y-0.5">
                    <p className="font-display text-sm font-semibold text-foreground">
                      {modelStatus === 'error'
                        ? 'Local model initialization encountered an issue'
                        : isModelLoading
                          ? `${MODEL_STATUS_LABELS[modelStatus]} local LiteRT-LM model...`
                          : latestCachedModel
                            ? `${latestCachedModel.displayName} is saved on your laptop`
                            : 'Initialize MedGemma 2 E4B locally to begin'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {latestCachedModel
                        ? 'Load directly from local laptop disk cache with zero download, or open Model Setup to switch models.'
                        : 'Download once and cache on your laptop (OPFS), or load a local .litertlm file for offline use.'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 self-start sm:self-center shrink-0">
                  {latestCachedModel && !isModelLoading && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={!diagnostics.supported}
                      onClick={() => void handleQuickLoadCached()}
                    >
                      Load from Disk
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant={latestCachedModel ? 'outline' : 'default'}
                    onClick={() => setModelDialogOpen(true)}
                  >
                    {latestCachedModel ? 'Model Setup' : 'Configure & Load Model'}
                  </Button>
                </div>
              </div>
            )}

            {/* Prominent Upload Section */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-foreground">
                  Upload Medical Reports or X-Rays
                </h2>
                <span className="text-xs text-muted-foreground">
                  Instant local PDF &amp; reference-range extraction
                </span>
              </div>

              <FileUpload />

              {stagedDocuments.length > 0 && (
                <div className="space-y-2 pt-1">
                  <p className="text-xs font-medium text-foreground">
                    Staged for this consultation ({stagedDocuments.length})
                  </p>
                  <UploadedFiles
                    documents={stagedDocuments}
                    activeInspectId={activeInspectDocumentId}
                    onInspect={handleInspectDocument}
                    onRemove={removeDocument}
                  />
                </div>
              )}
            </section>

            {/* Suggested Prompt Cards */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-foreground">
                  Suggested Questions
                </h2>
                <span className="text-xs text-muted-foreground">
                  Click any card to start an analysis
                </span>
              </div>

              <SuggestedPrompts
                onSelectPrompt={handleSelectPrompt}
                disabled={modelStatus === 'generating'}
              />
            </section>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-6 pb-4">
            {messages.map((msg) => (
              <ChatMessage
                key={msg.id}
                message={msg}
                isLatestAssistant={msg.id === lastAssistantId}
                canRegenerate={modelStatus === 'ready'}
                onRegenerate={handleRegenerate}
                onInspectDocument={handleInspectDocument}
              />
            ))}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Bottom Composer */}
      <ChatInput
        onSend={handleSendText}
        onStop={stopActiveGeneration}
        stagedDocuments={stagedDocuments}
        onInspectDocument={handleInspectDocument}
        onRemoveStagedDocument={removeDocument}
      />
    </div>
  );
}
