import { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  FileText,
  Image as ImageIcon,
  MessageSquare,
  PanelRightOpen,
  Plus,
  ScanLine,
  Search,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { DOCUMENT_CATEGORY_LABELS } from '@/src/config/appConfig';
import { FileUpload } from '@/src/components/upload/FileUpload';
import { Button } from '@/src/components/ui/button';
import { Input } from '@/src/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/src/components/ui/tabs';
import {
  resetInferenceSessionBinding,
  stopActiveGeneration,
} from '@/src/services/ai/inferenceService';
import { useChatStore } from '@/src/stores/chatStore';
import { formatBytes, formatDateTime, formatRelativeTime } from '@/src/utils/format';

export function HistoryPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const activeTab: 'conversations' | 'reports' = location.pathname.startsWith('/reports')
    ? 'reports'
    : 'conversations';
  const [searchQuery, setSearchQuery] = useState('');

  const conversations = useChatStore((s) => s.conversations);
  const documents = useChatStore((s) => s.documents);
  const createConversation = useChatStore((s) => s.createConversation);
  const setActiveConversation = useChatStore((s) => s.setActiveConversation);
  const deleteConversation = useChatStore((s) => s.deleteConversation);
  const removeDocument = useChatStore((s) => s.removeDocument);
  const clearAllSessionData = useChatStore((s) => s.clearAllSessionData);
  const setActiveInspectDocumentId = useChatStore((s) => s.setActiveInspectDocumentId);
  const setInsightsDrawerOpen = useChatStore((s) => s.setInsightsDrawerOpen);

  const documentList = useMemo(
    () => Object.values(documents).sort((a, b) => b.uploadedAt - a.uploadedAt),
    [documents],
  );

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q)),
    );
  }, [conversations, searchQuery]);

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return documentList;
    return documentList.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        (DOCUMENT_CATEGORY_LABELS[d.category] ?? '').toLowerCase().includes(q),
    );
  }, [documentList, searchQuery]);

  const handleOpenConversation = (id: string) => {
    setActiveConversation(id);
    navigate(`/chat/${id}`);
  };

  const handleStartChatWithReport = (docId: string, docName: string) => {
    stopActiveGeneration();
    resetInferenceSessionBinding();
    const convId = createConversation(`Analysis: ${docName}`, [docId]);
    setActiveInspectDocumentId(docId);
    setInsightsDrawerOpen(true);
    navigate(`/chat/${convId}`);
  };

  const handleClearAll = () => {
    stopActiveGeneration();
    resetInferenceSessionBinding();
    clearAllSessionData();
    toast.success('Deleted all conversations and uploaded reports from browser IndexedDB.');
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
              {activeTab === 'reports' ? 'Uploaded Reports' : 'Chat History'}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Stored locally in your browser&apos;s IndexedDB on this device. Clearing history
              removes saved transcripts and reports without deleting cached AI model weights.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {(conversations.length > 0 || documentList.length > 0) && (
              <Button type="button" variant="outline" size="sm" onClick={handleClearAll}>
                <Trash2 className="h-3.5 w-3.5 text-destructive" />
                <span>Clear IndexedDB History</span>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              onClick={() => {
                const id = createConversation('New Medical Consultation');
                navigate(`/chat/${id}`);
              }}
            >
              <Plus className="h-4 w-4" />
              <span>New Chat</span>
            </Button>
          </div>
        </div>

        <Tabs
          value={activeTab}
          onValueChange={(value) => {
            const next = value === 'reports' ? 'reports' : 'conversations';
            navigate(next === 'reports' ? '/reports' : '/history', { replace: true });
          }}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <TabsList>
              <TabsTrigger value="conversations">
                Conversations ({conversations.length})
              </TabsTrigger>
              <TabsTrigger value="reports">
                Uploaded Reports ({documentList.length})
              </TabsTrigger>
            </TabsList>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  activeTab === 'reports' ? 'Search uploaded files...' : 'Search conversations...'
                }
                className="h-9 pl-9 text-xs"
              />
            </div>
          </div>

          <TabsContent value="conversations" className="mt-4">
            {filteredConversations.length === 0 ? (
              <div className="rounded-xl border border-border bg-muted/40 px-6 py-12 text-center">
                <MessageSquare className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-3 font-display text-sm font-semibold text-foreground">
                  {conversations.length === 0
                    ? 'No conversations in this session yet'
                    : 'No conversations match your search'}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Upload a lab report or X-ray in the assistant view to start a context-aware
                  medical consultation.
                </p>
                {conversations.length === 0 && (
                  <Button type="button" size="sm" onClick={() => navigate('/')} className="mt-4">
                    Go to Assistant
                  </Button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-border rounded-xl border border-border bg-background">
                {filteredConversations.map((conv) => (
                  <div
                    key={conv.id}
                    className="flex flex-col justify-between gap-3 p-4 transition-colors hover:bg-muted/40 sm:flex-row sm:items-center"
                  >
                    <button
                      type="button"
                      onClick={() => handleOpenConversation(conv.id)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <p className="truncate font-display text-sm font-semibold text-foreground">
                        {conv.title}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        <span className="font-mono tabular-nums">{conv.messages.length}</span>{' '}
                        message{conv.messages.length === 1 ? '' : 's'} ·{' '}
                        <span className="font-mono tabular-nums">{conv.documentIds.length}</span>{' '}
                        attached report{conv.documentIds.length === 1 ? '' : 's'} · Updated{' '}
                        {formatRelativeTime(conv.updatedAt)}
                      </p>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleOpenConversation(conv.id)}
                      >
                        Open
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${conv.title}`}
                        onClick={() => {
                          deleteConversation(conv.id);
                          toast.success('Conversation deleted.');
                        }}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="reports" className="mt-4 space-y-5">
            <FileUpload />

            {filteredDocuments.length === 0 ? (
              <div className="rounded-xl border border-border bg-muted/40 px-6 py-10 text-center">
                <FileText className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-3 font-display text-sm font-semibold text-foreground">
                  {documentList.length === 0
                    ? 'No medical reports uploaded in this session'
                    : 'No uploaded reports match your search'}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Drop a PDF blood report or X-ray image above to extract laboratory values locally.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border rounded-xl border border-border bg-background">
                {filteredDocuments.map((doc) => {
                  const categoryLabel = DOCUMENT_CATEGORY_LABELS[doc.category] ?? 'Health Report';
                  const abnormalCount = doc.analysis.abnormalValues.length;
                  return (
                    <div
                      key={doc.id}
                      className="flex flex-col justify-between gap-3 p-4 transition-colors hover:bg-muted/40 sm:flex-row sm:items-center"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        {doc.kind === 'image' && doc.previewUrl ? (
                          <img
                            src={doc.previewUrl}
                            alt={doc.name}
                            referrerPolicy="no-referrer"
                            className="h-12 w-12 shrink-0 rounded-lg border border-border object-cover bg-slate-950"
                          />
                        ) : (
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-clinical-blue">
                            {doc.kind === 'pdf' ? (
                              <FileText className="h-5 w-5" />
                            ) : (
                              <ImageIcon className="h-5 w-5" />
                            )}
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <p className="truncate font-display text-sm font-semibold text-foreground">
                            {doc.name}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {categoryLabel} ·{' '}
                            <span className="font-mono tabular-nums">
                              {formatBytes(doc.sizeBytes)}
                            </span>{' '}
                            · <span className="font-mono tabular-nums">{formatDateTime(doc.uploadedAt)}</span>
                            {doc.analysis.allFindings.length > 0 && (
                              <>
                                {' '}
                                ·{' '}
                                <span className="font-mono tabular-nums">
                                  {doc.analysis.allFindings.length} values
                                </span>
                              </>
                            )}
                            {abnormalCount > 0 && (
                              <>
                                {' '}
                                ·{' '}
                                <span className="font-medium text-clinical-abnormal">
                                  {abnormalCount} flagged
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {doc.kind === 'image' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              navigate(`/xray-studio?docId=${encodeURIComponent(doc.id)}`)
                            }
                          >
                            <ScanLine className="h-3.5 w-3.5 text-primary" />
                            <span>Studio</span>
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setActiveInspectDocumentId(doc.id);
                            setInsightsDrawerOpen(true);
                          }}
                        >
                          <PanelRightOpen className="h-3.5 w-3.5" />
                          <span>Inspect</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => handleStartChatWithReport(doc.id, doc.name)}
                        >
                          Chat
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Remove ${doc.name}`}
                          onClick={() => {
                            removeDocument(doc.id);
                            toast.success(`Removed ${doc.name} from memory.`);
                          }}
                          className="text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
