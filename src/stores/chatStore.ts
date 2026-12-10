import { create } from 'zustand';
import {
  idbClearAllConversationsAndDocuments,
  idbDeleteConversation,
  idbDeleteDocument,
  idbGetAllConversations,
  idbGetAllDocuments,
  idbGetMeta,
  idbSaveConversation,
  idbSaveDocument,
  idbSetMeta,
} from '@/src/services/storage/indexedDbService';
import type {
  ChatMessage,
  ConversationThread,
  UploadedMedicalDocument,
} from '@/src/types/medical';
import { createId } from '@/src/utils/format';

interface ChatStoreState {
  conversations: ConversationThread[];
  activeConversationId: string | null;
  documents: Record<string, UploadedMedicalDocument>;
  stagedDocumentIds: string[];
  activeInspectDocumentId: string | null;
  insightsDrawerOpen: boolean;
  composerDraft: string;
  hydrated: boolean;
  storageError: string | null;

  hydrateFromIndexedDb: () => Promise<void>;

  createConversation: (initialTitle?: string, documentIds?: string[]) => string;
  setActiveConversation: (id: string | null) => void;
  deleteConversation: (id: string) => void;
  clearActiveConversationMessages: () => void;
  clearAllSessionData: () => void;

  addDocument: (doc: UploadedMedicalDocument) => void;
  updateDocument: (id: string, patch: Partial<UploadedMedicalDocument>) => void;
  removeDocument: (id: string) => void;
  stageDocumentId: (id: string) => void;
  unstageDocumentId: (id: string) => void;
  attachDocumentsToConversation: (conversationId: string, docIds: string[]) => void;

  appendMessage: (conversationId: string, message: ChatMessage) => void;
  updateMessage: (
    conversationId: string,
    messageId: string,
    updater: (msg: ChatMessage) => ChatMessage,
  ) => void;
  removeMessagesFromIndex: (conversationId: string, startIndex: number) => void;
  updateConversationTitle: (conversationId: string, title: string) => void;

  setActiveInspectDocumentId: (id: string | null) => void;
  setInsightsDrawerOpen: (open: boolean) => void;
  setComposerDraft: (draft: string) => void;
}

const pendingStreamWriteTimers = new Map<string, ReturnType<typeof setTimeout>>();

function scheduleConversationPersist(conversation: ConversationThread, immediate = true) {
  const existingTimer = pendingStreamWriteTimers.get(conversation.id);
  if (existingTimer) {
    clearTimeout(existingTimer);
    pendingStreamWriteTimers.delete(conversation.id);
  }

  if (immediate) {
    void idbSaveConversation(conversation).catch(() => undefined);
    return;
  }

  const timer = setTimeout(() => {
    pendingStreamWriteTimers.delete(conversation.id);
    const latest = useChatStore
      .getState()
      .conversations.find((c) => c.id === conversation.id);
    if (latest) {
      void idbSaveConversation(latest).catch(() => undefined);
    }
  }, 450);

  pendingStreamWriteTimers.set(conversation.id, timer);
}

function revokeDocumentUrl(doc: UploadedMedicalDocument | undefined) {
  if (doc?.previewUrl) {
    try {
      URL.revokeObjectURL(doc.previewUrl);
    } catch {
      // Ignore revoke errors
    }
  }
}

export const useChatStore = create<ChatStoreState>((set, get) => ({
  conversations: [],
  activeConversationId: null,
  documents: {},
  stagedDocumentIds: [],
  activeInspectDocumentId: null,
  insightsDrawerOpen: false,
  composerDraft: '',
  hydrated: false,
  storageError: null,

  hydrateFromIndexedDb: async () => {
    if (get().hydrated) return;
    try {
      const [savedConversations, savedDocuments, savedActiveId] = await Promise.all([
        idbGetAllConversations(),
        idbGetAllDocuments(),
        idbGetMeta<string>('activeConversationId'),
      ]);

      const documentsMap: Record<string, UploadedMedicalDocument> = {};
      for (const doc of savedDocuments) {
        documentsMap[doc.id] = doc;
      }

      // Re-hydrate live previewUrls on message attachments from restored image blobs
      const hydratedConversations = savedConversations.map((conv) => ({
        ...conv,
        messages: conv.messages.map((msg) => ({
          ...msg,
          isStreaming: false,
          attachments: msg.attachments.map((att) => ({
            ...att,
            previewUrl: documentsMap[att.documentId]?.previewUrl ?? null,
          })),
        })),
      }));

      const validActiveId =
        savedActiveId && hydratedConversations.some((c) => c.id === savedActiveId)
          ? savedActiveId
          : (hydratedConversations[0]?.id ?? null);

      const activeThread =
        hydratedConversations.find((c) => c.id === validActiveId) ?? null;
      const latestDocId =
        activeThread?.documentIds[activeThread.documentIds.length - 1] ?? null;

      set({
        conversations: hydratedConversations,
        documents: documentsMap,
        activeConversationId: validActiveId,
        activeInspectDocumentId: latestDocId && documentsMap[latestDocId] ? latestDocId : null,
        hydrated: true,
        storageError: null,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to read local IndexedDB conversation store.';
      set({
        hydrated: true,
        storageError: msg,
      });
    }
  },

  createConversation: (initialTitle = 'New Medical Consultation', documentIds = []) => {
    const id = createId('conv');
    const now = Date.now();
    const thread: ConversationThread = {
      id,
      title: initialTitle,
      createdAt: now,
      updatedAt: now,
      documentIds: Array.from(new Set(documentIds)),
      messages: [],
    };
    set((state) => ({
      conversations: [thread, ...state.conversations],
      activeConversationId: id,
    }));
    scheduleConversationPersist(thread, true);
    void idbSetMeta('activeConversationId', id).catch(() => undefined);
    return id;
  },

  setActiveConversation: (id) => {
    const thread = get().conversations.find((c) => c.id === id) ?? null;
    const latestDocId = thread?.documentIds[thread.documentIds.length - 1] ?? null;
    set({
      activeConversationId: id,
      activeInspectDocumentId: latestDocId,
    });
    void idbSetMeta('activeConversationId', id ?? '').catch(() => undefined);
  },

  deleteConversation: (id) => {
    const timer = pendingStreamWriteTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      pendingStreamWriteTimers.delete(id);
    }

    let nextActiveId: string | null = null;
    set((state) => {
      const remaining = state.conversations.filter((c) => c.id !== id);
      nextActiveId =
        state.activeConversationId === id ? (remaining[0]?.id ?? null) : state.activeConversationId;
      return {
        conversations: remaining,
        activeConversationId: nextActiveId,
      };
    });

    void idbDeleteConversation(id).catch(() => undefined);
    void idbSetMeta('activeConversationId', nextActiveId ?? '').catch(() => undefined);
  },

  clearActiveConversationMessages: () => {
    const activeId = get().activeConversationId;
    if (!activeId) return;
    let updatedThread: ConversationThread | null = null;
    set((state) => ({
      conversations: state.conversations.map((c) => {
        if (c.id !== activeId) return c;
        updatedThread = {
          ...c,
          messages: [],
          updatedAt: Date.now(),
        };
        return updatedThread;
      }),
    }));
    if (updatedThread) {
      scheduleConversationPersist(updatedThread, true);
    }
  },

  clearAllSessionData: () => {
    for (const timer of pendingStreamWriteTimers.values()) {
      clearTimeout(timer);
    }
    pendingStreamWriteTimers.clear();

    const docs = get().documents;
    Object.values(docs).forEach(revokeDocumentUrl);
    set({
      conversations: [],
      activeConversationId: null,
      documents: {},
      stagedDocumentIds: [],
      activeInspectDocumentId: null,
      insightsDrawerOpen: false,
      composerDraft: '',
    });
    void idbClearAllConversationsAndDocuments().catch(() => undefined);
  },

  addDocument: (doc) => {
    set((state) => ({
      documents: {
        ...state.documents,
        [doc.id]: doc,
      },
      activeInspectDocumentId: doc.id,
      insightsDrawerOpen: true,
    }));
    void idbSaveDocument(doc).catch(() => undefined);
  },

  updateDocument: (id, patch) => {
    let nextDoc: UploadedMedicalDocument | null = null;
    set((state) => {
      const existing = state.documents[id];
      if (!existing) return state;
      nextDoc = { ...existing, ...patch };
      return {
        documents: {
          ...state.documents,
          [id]: nextDoc,
        },
      };
    });
    if (nextDoc) {
      void idbSaveDocument(nextDoc).catch(() => undefined);
    }
  },

  removeDocument: (id) => {
    const existing = get().documents[id];
    revokeDocumentUrl(existing);
    const affectedThreads: ConversationThread[] = [];

    set((state) => {
      const nextDocuments = { ...state.documents };
      delete nextDocuments[id];

      const remainingIds = Object.keys(nextDocuments);
      const nextInspectId =
        state.activeInspectDocumentId === id
          ? (remainingIds[remainingIds.length - 1] ?? null)
          : state.activeInspectDocumentId;

      const updatedConversations = state.conversations.map((c) => {
        if (!c.documentIds.includes(id)) return c;
        const nextThread = {
          ...c,
          documentIds: c.documentIds.filter((docId) => docId !== id),
        };
        affectedThreads.push(nextThread);
        return nextThread;
      });

      return {
        documents: nextDocuments,
        stagedDocumentIds: state.stagedDocumentIds.filter((docId) => docId !== id),
        conversations: updatedConversations,
        activeInspectDocumentId: nextInspectId,
        insightsDrawerOpen: nextInspectId ? state.insightsDrawerOpen : false,
      };
    });

    void idbDeleteDocument(id).catch(() => undefined);
    for (const thread of affectedThreads) {
      scheduleConversationPersist(thread, true);
    }
  },

  stageDocumentId: (id) => {
    set((state) => ({
      stagedDocumentIds: state.stagedDocumentIds.includes(id)
        ? state.stagedDocumentIds
        : [...state.stagedDocumentIds, id],
    }));
  },

  unstageDocumentId: (id) => {
    set((state) => ({
      stagedDocumentIds: state.stagedDocumentIds.filter((docId) => docId !== id),
    }));
  },

  attachDocumentsToConversation: (conversationId, docIds) => {
    if (docIds.length === 0) return;
    let updatedThread: ConversationThread | null = null;
    set((state) => ({
      conversations: state.conversations.map((c) => {
        if (c.id !== conversationId) return c;
        updatedThread = {
          ...c,
          documentIds: Array.from(new Set([...c.documentIds, ...docIds])),
          updatedAt: Date.now(),
        };
        return updatedThread;
      }),
    }));
    if (updatedThread) {
      scheduleConversationPersist(updatedThread, true);
    }
  },

  appendMessage: (conversationId, message) => {
    let updatedThread: ConversationThread | null = null;
    set((state) => ({
      conversations: state.conversations.map((c) => {
        if (c.id !== conversationId) return c;
        updatedThread = {
          ...c,
          messages: [...c.messages, message],
          updatedAt: Date.now(),
        };
        return updatedThread;
      }),
    }));
    if (updatedThread) {
      scheduleConversationPersist(updatedThread, !message.isStreaming);
    }
  },

  updateMessage: (conversationId, messageId, updater) => {
    let updatedThread: ConversationThread | null = null;
    let isStillStreaming = false;
    set((state) => ({
      conversations: state.conversations.map((c) => {
        if (c.id !== conversationId) return c;
        const nextMessages = c.messages.map((m) => {
          if (m.id !== messageId) return m;
          const next = updater(m);
          isStillStreaming = Boolean(next.isStreaming);
          return next;
        });
        updatedThread = {
          ...c,
          messages: nextMessages,
          updatedAt: Date.now(),
        };
        return updatedThread;
      }),
    }));
    if (updatedThread) {
      scheduleConversationPersist(updatedThread, !isStillStreaming);
    }
  },

  removeMessagesFromIndex: (conversationId, startIndex) => {
    let updatedThread: ConversationThread | null = null;
    set((state) => ({
      conversations: state.conversations.map((c) => {
        if (c.id !== conversationId) return c;
        updatedThread = {
          ...c,
          messages: c.messages.slice(0, startIndex),
          updatedAt: Date.now(),
        };
        return updatedThread;
      }),
    }));
    if (updatedThread) {
      scheduleConversationPersist(updatedThread, true);
    }
  },

  updateConversationTitle: (conversationId, title) => {
    let updatedThread: ConversationThread | null = null;
    set((state) => ({
      conversations: state.conversations.map((c) => {
        if (c.id !== conversationId) return c;
        updatedThread = { ...c, title };
        return updatedThread;
      }),
    }));
    if (updatedThread) {
      scheduleConversationPersist(updatedThread, true);
    }
  },

  setActiveInspectDocumentId: (activeInspectDocumentId) => set({ activeInspectDocumentId }),
  setInsightsDrawerOpen: (insightsDrawerOpen) => set({ insightsDrawerOpen }),
  setComposerDraft: (composerDraft) => set({ composerDraft }),
}));
