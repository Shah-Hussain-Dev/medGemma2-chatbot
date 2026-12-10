import type { ContentPart, Conversation, Message, MessageLike } from '@litert-lm/core';
import { liteRtClient } from '@/src/services/ai/litertClient';
import {
  buildDocumentContextBlock,
  buildFirstAnalysisInstruction,
  MEDICAL_ASSISTANT_SYSTEM_PROMPT,
} from '@/src/services/ai/promptTemplates';
import { useChatStore } from '@/src/stores/chatStore';
import { useModelStore } from '@/src/stores/modelStore';
import type { ChatMessage, UploadedMedicalDocument } from '@/src/types/medical';
import { createId } from '@/src/utils/format';

interface SessionBinding {
  conversationId: string;
  docSignature: string;
  historyCount: number;
}

let sessionBinding: SessionBinding | null = null;
let stopRequested = false;

function getDocSignature(docs: UploadedMedicalDocument[]): string {
  return docs.map((d) => `${d.id}:${d.parseStatus}:${d.extractedText.length}`).join('|');
}

function buildSystemPreface(docs: UploadedMedicalDocument[]): string {
  const docContext = buildDocumentContextBlock(docs);
  if (!docContext) {
    return MEDICAL_ASSISTANT_SYSTEM_PROMPT;
  }
  return `${MEDICAL_ASSISTANT_SYSTEM_PROMPT}\n\n${docContext}`;
}

function convertHistoryToPrefaceMessages(
  messages: ChatMessage[],
  docs: UploadedMedicalDocument[],
): Message[] {
  const prefaceMessages: Message[] = [
    {
      role: 'system',
      content: buildSystemPreface(docs),
    },
  ];

  // Keep the most recent turns to preserve context window on edge devices
  const recent = messages.slice(-10);
  for (const msg of recent) {
    if (!msg.content.trim() || msg.error) continue;
    prefaceMessages.push({
      role: msg.role,
      content: msg.content,
    });
  }

  return prefaceMessages;
}

async function ensureConversationForThread(
  conversationId: string,
  priorMessages: ChatMessage[],
  docs: UploadedMedicalDocument[],
): Promise<Conversation> {
  const signature = getDocSignature(docs);
  const existing = liteRtClient.getActiveConversation();
  const modelConfig = useModelStore.getState().config;
  const runtimeInfo = liteRtClient.getRuntimeInfo();

  if (
    existing &&
    sessionBinding &&
    sessionBinding.conversationId === conversationId &&
    sessionBinding.docSignature === signature &&
    sessionBinding.historyCount === priorMessages.length
  ) {
    return existing;
  }

  const prefaceMessages = convertHistoryToPrefaceMessages(priorMessages, docs);
  const conversation = await liteRtClient.createConversation({
    preface: {
      messages: prefaceMessages,
    },
    sessionConfig: {
      visionModalityEnabled: runtimeInfo?.visionSupported ?? false,
      maxOutputTokens: modelConfig.maxOutputTokens,
      samplerParams: {
        temperature: modelConfig.temperature,
      },
    },
  });

  sessionBinding = {
    conversationId,
    docSignature: signature,
    historyCount: priorMessages.length,
  };

  return conversation;
}

export function resetInferenceSessionBinding(): void {
  sessionBinding = null;
  void liteRtClient.disposeConversation();
}

export function stopActiveGeneration(): void {
  stopRequested = true;
  const conversation = liteRtClient.getActiveConversation();
  if (conversation) {
    try {
      conversation.cancel();
    } catch {
      // Safe no-op if generation already stopped
    }
  }
}

export interface SendMedicalMessageOptions {
  conversationId: string;
  userText: string;
  newlyAttachedDocIds?: string[];
  skipAppendingUserMessage?: boolean;
}

export async function sendMedicalMessage(options: SendMedicalMessageOptions): Promise<void> {
  const modelStore = useModelStore.getState();
  const chatStore = useChatStore.getState();

  if (!liteRtClient.isReady() || modelStore.status === 'not_initialized') {
    modelStore.setModelDialogOpen(true);
    throw new Error(
      'No local model is loaded yet. Initialize MedGemma 2 E4B (or the ungated test preset) in Model Setup to start chatting.',
    );
  }

  if (modelStore.status === 'generating') {
    throw new Error('A response is already being generated. Wait or stop the current response.');
  }

  const { conversationId, userText, newlyAttachedDocIds = [], skipAppendingUserMessage = false } =
    options;

  if (newlyAttachedDocIds.length > 0) {
    chatStore.attachDocumentsToConversation(conversationId, newlyAttachedDocIds);
  }

  const thread = useChatStore
    .getState()
    .conversations.find((c) => c.id === conversationId);

  if (!thread) {
    throw new Error('Active conversation not found.');
  }

  const allDocsMap = useChatStore.getState().documents;
  const threadDocs = thread.documentIds
    .map((id) => allDocsMap[id])
    .filter((d): d is UploadedMedicalDocument => Boolean(d));

  const newImageDocs = newlyAttachedDocIds
    .map((id) => allDocsMap[id])
    .filter((d): d is UploadedMedicalDocument => Boolean(d) && d.kind === 'image');

  const allThreadImageDocs = threadDocs.filter((d) => d.kind === 'image');
  const runtimeInfo = liteRtClient.getRuntimeInfo();

  // Honest multimodal verification: never pretend to analyze an image on a text-only bundle
  const hasImageQuery =
    newImageDocs.length > 0 ||
    (allThreadImageDocs.length > 0 &&
      /\b(x-?ray|radiograph|image|scan|chest|bone|joint|fracture|lung|picture|photo)\b/i.test(
        userText,
      ));

  const priorMessagesSnapshot = [...thread.messages];

  if (!skipAppendingUserMessage) {
    const userMessage: ChatMessage = {
      id: createId('msg'),
      role: 'user',
      content: userText,
      createdAt: Date.now(),
      attachments: newlyAttachedDocIds
        .map((id) => allDocsMap[id])
        .filter((d): d is UploadedMedicalDocument => Boolean(d))
        .map((d) => ({
          documentId: d.id,
          name: d.name,
          kind: d.kind,
          category: d.category,
          previewUrl: d.previewUrl,
        })),
    };
    chatStore.appendMessage(conversationId, userMessage);

    if (thread.messages.length === 0) {
      const cleanTitle =
        userText.trim().length > 52
          ? `${userText.trim().slice(0, 52).trim()}...`
          : userText.trim() || 'Medical Consultation';
      chatStore.updateConversationTitle(conversationId, cleanTitle);
    }
  }

  const assistantMessageId = createId('msg');
  const assistantModelName = runtimeInfo?.displayName ?? 'LiteRT-LM';

  // If images are involved and active model lacks a vision encoder, report honestly instead of hallucinating
  if (hasImageQuery && !runtimeInfo?.visionSupported) {
    const textOnlyWarning: ChatMessage = {
      id: assistantMessageId,
      role: 'assistant',
      content: [
        '## Vision Encoder Not Available in Active Model',
        '',
        'An uploaded medical image or X-ray cannot be reliably interpreted right now because the currently loaded `.litertlm` bundle does not expose an active vision encoder on this WebGPU session.',
        '',
        'To avoid fabricating visual findings, MedGemma AI will not guess what appears in the image from text alone.',
        '',
        '**Next steps:**',
        '- Load a multimodal vision-enabled **MedGemma 2 E4B** `.litertlm` bundle with **Enable Vision Encoder** turned on in **Settings**.',
        '- If your report is a scanned laboratory report image, upload the original PDF when available so exact laboratory values and printed reference ranges can be extracted locally.',
      ].join('\n'),
      createdAt: Date.now(),
      attachments: [],
      isStreaming: false,
      finishReason: 'stop',
      usedVision: false,
      modelName: assistantModelName,
    };
    useChatStore.getState().appendMessage(conversationId, textOnlyWarning);
    return;
  }

  const placeholderAssistant: ChatMessage = {
    id: assistantMessageId,
    role: 'assistant',
    content: '',
    createdAt: Date.now(),
    attachments: [],
    isStreaming: true,
    error: null,
    usedVision: Boolean(
      runtimeInfo?.visionSupported && (newImageDocs.length > 0 || allThreadImageDocs.length > 0),
    ),
    modelName: assistantModelName,
  };
  useChatStore.getState().appendMessage(conversationId, placeholderAssistant);

  stopRequested = false;
  useModelStore.getState().setStatus('generating');

  let conversation: Conversation | null = null;
  let checkpoint: Conversation | null = null;
  let wasCancelled = false;
  let accumulatedText = '';
  let finishReason: ChatMessage['finishReason'] = 'stop';

  try {
    conversation = await ensureConversationForThread(
      conversationId,
      priorMessagesSnapshot,
      threadDocs,
    );

    // Clone checkpoint before streaming so user cancellation leaves a healthy conversation
    try {
      checkpoint = await conversation.clone();
    } catch {
      checkpoint = null;
    }

    const imagesToSend =
      runtimeInfo?.visionSupported
        ? (newImageDocs.length > 0 ? newImageDocs : priorMessagesSnapshot.length === 0 ? allThreadImageDocs : []).slice(
            0,
            runtimeInfo.maxNumImages || 4,
          )
        : [];

    const isFirstTurnWithDocs = priorMessagesSnapshot.length === 0 && threadDocs.length > 0;
    const promptText = isFirstTurnWithDocs
      ? buildFirstAnalysisInstruction(userText, threadDocs, imagesToSend.length > 0)
      : userText;

    let payload: MessageLike;
    if (imagesToSend.length > 0) {
      const contentParts: ContentPart[] = [];
      for (const imgDoc of imagesToSend) {
        if (imgDoc.imageBytes) {
          contentParts.push({
            type: 'image',
            data: imgDoc.imageBytes,
          });
        }
      }
      contentParts.push({
        type: 'text',
        text: promptText,
      });
      payload = {
        role: 'user',
        content: contentParts,
      };
    } else {
      payload = {
        role: 'user',
        content: promptText,
      };
    }

    const stream = conversation.sendMessageStreaming(payload);
    const reader = stream.getReader();

    try {
      while (true) {
        if (stopRequested) {
          wasCancelled = true;
          await reader.cancel();
          break;
        }

        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;

        if (value.finish_reason) {
          finishReason = value.finish_reason;
        }

        if (typeof value.content === 'string') {
          accumulatedText += value.content;
        } else if (Array.isArray(value.content)) {
          for (const part of value.content) {
            if (part.type === 'text' && typeof part.text === 'string') {
              accumulatedText += part.text;
            }
          }
        }

        const snapshot = accumulatedText;
        useChatStore.getState().updateMessage(conversationId, assistantMessageId, (msg) => ({
          ...msg,
          content: snapshot,
          isStreaming: true,
        }));
      }
    } finally {
      reader.releaseLock();
    }

    useChatStore.getState().updateMessage(conversationId, assistantMessageId, (msg) => ({
      ...msg,
      content:
        accumulatedText.trim().length > 0
          ? accumulatedText
          : wasCancelled
            ? '_Response generation stopped._'
            : '_The model returned an empty response. Try rephrasing your question or checking the uploaded document._',
      isStreaming: false,
      finishReason: wasCancelled ? 'cancelled' : finishReason,
    }));

    if (wasCancelled) {
      if (conversation && checkpoint) {
        await conversation.delete().catch(() => undefined);
        liteRtClient.setActiveConversation(checkpoint);
        checkpoint = null;
      } else {
        sessionBinding = null;
        await liteRtClient.disposeConversation();
      }
    } else {
      if (checkpoint) {
        await checkpoint.delete().catch(() => undefined);
        checkpoint = null;
      }
      if (sessionBinding) {
        sessionBinding = {
          ...sessionBinding,
          historyCount: priorMessagesSnapshot.length + 2,
        };
      }
    }
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const isCancelErr = stopRequested || rawMsg.toLowerCase().includes('cancel');

    if (isCancelErr) {
      useChatStore.getState().updateMessage(conversationId, assistantMessageId, (msg) => ({
        ...msg,
        content: accumulatedText.trim() || '_Response generation stopped._',
        isStreaming: false,
        finishReason: 'cancelled',
      }));
    } else {
      const friendlyError = rawMsg.toLowerCase().includes('decode image')
        ? 'The vision encoder could not decode the uploaded image format. Try re-exporting as a standard PNG or JPEG.'
        : rawMsg || 'Local inference failed while generating a response.';

      useChatStore.getState().updateMessage(conversationId, assistantMessageId, (msg) => ({
        ...msg,
        content: accumulatedText.trim() || '',
        isStreaming: false,
        error: friendlyError,
        finishReason: 'error',
      }));
    }

    if (checkpoint) {
      if (conversation) {
        await conversation.delete().catch(() => undefined);
      }
      liteRtClient.setActiveConversation(checkpoint);
      checkpoint = null;
    } else {
      sessionBinding = null;
      await liteRtClient.disposeConversation();
    }
  } finally {
    if (useModelStore.getState().status === 'generating') {
      useModelStore.getState().setStatus(liteRtClient.isReady() ? 'ready' : 'not_initialized');
    }
    stopRequested = false;
  }
}

export async function regenerateAssistantMessage(
  conversationId: string,
  assistantMessageId: string,
): Promise<void> {
  const chatStore = useChatStore.getState();
  const thread = chatStore.conversations.find((c) => c.id === conversationId);
  if (!thread) return;

  const targetIndex = thread.messages.findIndex((m) => m.id === assistantMessageId);
  if (targetIndex <= 0) return;

  const previousUserMessage = thread.messages[targetIndex - 1];
  if (!previousUserMessage || previousUserMessage.role !== 'user') return;

  // Trim from the assistant message onward and force fresh session binding
  chatStore.removeMessagesFromIndex(conversationId, targetIndex);
  sessionBinding = null;

  await sendMedicalMessage({
    conversationId,
    userText: previousUserMessage.content,
    newlyAttachedDocIds: previousUserMessage.attachments.map((a) => a.documentId),
    skipAppendingUserMessage: true,
  });
}
