import { NavLink, useNavigate } from 'react-router-dom';
import {
  Cpu,
  FileText,
  History,
  MessageSquare,
  Plus,
  ScanLine,
  Settings,
  Stethoscope,
  Trash2,
  X,
} from 'lucide-react';
import { MODEL_STATUS_LABELS } from '@/src/config/appConfig';
import { Button } from '@/src/components/ui/button';
import { Progress } from '@/src/components/ui/progress';
import { Separator } from '@/src/components/ui/separator';
import {
  resetInferenceSessionBinding,
  stopActiveGeneration,
} from '@/src/services/ai/inferenceService';
import { useChatStore } from '@/src/stores/chatStore';
import { useModelStore } from '@/src/stores/modelStore';
import { cn } from '@/src/utils/cn';

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({ mobileOpen, onCloseMobile }: SidebarProps) {
  const navigate = useNavigate();
  const conversations = useChatStore((s) => s.conversations);
  const activeConversationId = useChatStore((s) => s.activeConversationId);
  const documents = useChatStore((s) => s.documents);
  const createConversation = useChatStore((s) => s.createConversation);
  const setActiveConversation = useChatStore((s) => s.setActiveConversation);
  const deleteConversation = useChatStore((s) => s.deleteConversation);

  const modelStatus = useModelStore((s) => s.status);
  const modelProgress = useModelStore((s) => s.progress);
  const runtimeInfo = useModelStore((s) => s.runtimeInfo);
  const setModelDialogOpen = useModelStore((s) => s.setModelDialogOpen);

  const uploadedCount = Object.keys(documents).length;
  const imageCount = Object.values(documents).filter((d) => d.kind === 'image').length;
  const isModelBusy =
    modelStatus === 'initializing' ||
    modelStatus === 'downloading' ||
    modelStatus === 'loading';

  const handleNewChat = () => {
    stopActiveGeneration();
    resetInferenceSessionBinding();
    const newId = createConversation('New Medical Consultation');
    navigate(`/chat/${newId}`);
    onCloseMobile();
  };

  const handleSelectConversation = (id: string) => {
    setActiveConversation(id);
    navigate(`/chat/${id}`);
    onCloseMobile();
  };

  const handleDeleteConversation = (id: string) => {
    if (activeConversationId === id) {
      stopActiveGeneration();
      resetInferenceSessionBinding();
    }
    deleteConversation(id);
  };

  const statusTextColor =
    modelStatus === 'ready'
      ? 'text-clinical-normal'
      : modelStatus === 'error'
        ? 'text-clinical-abnormal'
        : modelStatus === 'generating' || isModelBusy
          ? 'text-clinical-blue'
          : 'text-muted-foreground';

  const navItemClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      'flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap',
      isActive
        ? 'bg-teal-50/80 text-primary'
        : 'text-slate-600 hover:bg-muted hover:text-foreground',
    );

  const sidebarContent = (
    <div className="flex h-full flex-col bg-muted/40">
      {/* Brand Header */}
      <div className="flex h-14 items-center justify-between border-b border-border px-4">
        <button
          type="button"
          onClick={() => {
            navigate('/');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-white">
            <Stethoscope className="h-4 w-4" />
          </span>
          <span className="font-display text-base font-bold tracking-tight text-foreground whitespace-nowrap">
            MedGemma AI
          </span>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary Action */}
      <div className="p-3">
        <Button type="button" onClick={handleNewChat} className="w-full justify-start">
          <Plus className="h-4 w-4" />
          <span>New Chat</span>
        </Button>
      </div>

      {/* Primary Navigation */}
      <nav aria-label="Primary navigation" className="space-y-1 px-3">
        <NavLink to="/" end className={navItemClass} onClick={onCloseMobile}>
          <span className="flex items-center gap-2.5">
            <MessageSquare className="h-4 w-4" />
            <span>Assistant</span>
          </span>
        </NavLink>

        <NavLink to="/xray-studio" className={navItemClass} onClick={onCloseMobile}>
          <span className="flex items-center gap-2.5">
            <ScanLine className="h-4 w-4" />
            <span>X-Ray Studio</span>
          </span>
          {imageCount > 0 && (
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {imageCount}
            </span>
          )}
        </NavLink>

        <NavLink to="/history" className={navItemClass} onClick={onCloseMobile}>
          <span className="flex items-center gap-2.5">
            <History className="h-4 w-4" />
            <span>Chat History</span>
          </span>
          {conversations.length > 0 && (
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {conversations.length}
            </span>
          )}
        </NavLink>

        <NavLink to="/reports" className={navItemClass} onClick={onCloseMobile}>
          <span className="flex items-center gap-2.5">
            <FileText className="h-4 w-4" />
            <span>Uploaded Reports</span>
          </span>
          {uploadedCount > 0 && (
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {uploadedCount}
            </span>
          )}
        </NavLink>

        <NavLink to="/settings" className={navItemClass} onClick={onCloseMobile}>
          <span className="flex items-center gap-2.5">
            <Settings className="h-4 w-4" />
            <span>Settings</span>
          </span>
        </NavLink>
      </nav>

      <div className="px-3 py-3">
        <Separator />
      </div>

      {/* Recent Saved Conversations */}
      <div className="flex min-h-0 flex-1 flex-col px-3">
        <p className="px-2 pb-1.5 font-display text-xs font-semibold text-muted-foreground">
          Saved Conversations
        </p>

        {conversations.length === 0 ? (
          <p className="px-2 py-2 text-xs leading-relaxed text-muted-foreground">
            Your conversations are saved locally in your browser&apos;s IndexedDB and remain
            available across refreshes.
          </p>
        ) : (
          <div className="flex-1 space-y-0.5 overflow-y-auto pr-1">
            {conversations.map((thread) => {
              const isSelected = activeConversationId === thread.id;
              return (
                <div
                  key={thread.id}
                  className={cn(
                    'group flex items-center gap-1 rounded-lg px-2 py-1.5 transition-colors',
                    isSelected
                      ? 'bg-background text-foreground border border-border'
                      : 'text-slate-600 hover:bg-muted/80 hover:text-foreground',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectConversation(thread.id)}
                    className="min-w-0 flex-1 truncate text-left text-xs font-medium cursor-pointer"
                  >
                    {thread.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteConversation(thread.id)}
                    aria-label={`Delete ${thread.title}`}
                    className="rounded p-1 text-slate-400 opacity-0 transition-opacity hover:bg-red-50 hover:text-destructive group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Model Status Module */}
      <div className="border-t border-border p-3">
        <button
          type="button"
          onClick={() => {
            setModelDialogOpen(true);
            onCloseMobile();
          }}
          className="w-full rounded-lg border border-border bg-background p-3 text-left transition-colors hover:border-primary/50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-display text-xs font-semibold text-foreground">
              <Cpu className="h-3.5 w-3.5 text-primary" />
              <span>Model Status</span>
            </span>
            <span className={cn('text-xs font-semibold whitespace-nowrap', statusTextColor)}>
              {MODEL_STATUS_LABELS[modelStatus]}
            </span>
          </div>

          <p className="mt-1 truncate text-[11px] text-muted-foreground">
            {runtimeInfo
              ? `${runtimeInfo.displayName} · ${runtimeInfo.visionSupported ? 'Vision On' : 'Text Only'}`
              : 'Click to load or manage local models'}
          </p>

          {isModelBusy && (
            <div className="mt-2 space-y-1">
              <Progress value={modelProgress.percent} className="h-1.5" />
              <p className="truncate font-mono text-[10px] tabular-nums text-muted-foreground">
                {modelProgress.percent > 0 ? `${modelProgress.percent}% · ` : ''}
                {modelProgress.stageMessage}
              </p>
            </div>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden w-[260px] shrink-0 border-r border-border lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-slate-950/35 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-[276px] max-w-[85vw] flex-col border-r border-border bg-background shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
