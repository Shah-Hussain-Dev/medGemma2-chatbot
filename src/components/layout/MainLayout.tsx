import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { Header } from '@/src/components/layout/Header';
import { Sidebar } from '@/src/components/layout/Sidebar';
import { ModelSetupDialog } from '@/src/components/model/ModelSetupDialog';
import { ReportSummary } from '@/src/components/reports/ReportSummary';
import {
  initializeCachedModelByKey,
  refreshCachedModels,
  refreshHardwareDiagnostics,
} from '@/src/services/ai/modelManager';
import { useChatStore } from '@/src/stores/chatStore';
import { useModelStore } from '@/src/stores/modelStore';
import { cn } from '@/src/utils/cn';

interface MainLayoutProps {
  children: ReactNode;
}

export function MainLayout({ children }: MainLayoutProps) {
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const autoLoadAttemptedRef = useRef(false);

  const documents = useChatStore((s) => s.documents);
  const activeInspectDocumentId = useChatStore((s) => s.activeInspectDocumentId);
  const insightsDrawerOpen = useChatStore((s) => s.insightsDrawerOpen);
  const setActiveInspectDocumentId = useChatStore((s) => s.setActiveInspectDocumentId);
  const setInsightsDrawerOpen = useChatStore((s) => s.setInsightsDrawerOpen);
  const setComposerDraft = useChatStore((s) => s.setComposerDraft);
  const activeConversationId = useChatStore((s) => s.activeConversationId);
  const hydrateFromIndexedDb = useChatStore((s) => s.hydrateFromIndexedDb);
  const hydrateModelPrefs = useModelStore((s) => s.hydrateModelPrefs);

  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      const [, , diagnostics, cacheState] = await Promise.all([
        hydrateFromIndexedDb(),
        hydrateModelPrefs(),
        refreshHardwareDiagnostics(),
        refreshCachedModels(),
      ]);

      if (cancelled || autoLoadAttemptedRef.current) return;

      const storeState = useModelStore.getState();
      if (
        storeState.config.autoLoadCachedModel &&
        diagnostics.supported &&
        storeState.status === 'not_initialized' &&
        cacheState.models.length > 0
      ) {
        autoLoadAttemptedRef.current = true;
        try {
          const info = await initializeCachedModelByKey(cacheState.models[0].cacheKey);
          if (!cancelled) {
            toast.success(`Auto-loaded ${info.displayName} from laptop cache.`);
          }
        } catch (err) {
          if (!cancelled) {
            const msg = err instanceof Error ? err.message : 'Auto-load from laptop cache failed.';
            toast.error(msg);
          }
        }
      }
    };

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, [hydrateFromIndexedDb, hydrateModelPrefs]);

  const documentList = useMemo(
    () => Object.values(documents).sort((a, b) => b.uploadedAt - a.uploadedAt),
    [documents],
  );

  const activeDocument = useMemo(() => {
    if (activeInspectDocumentId && documents[activeInspectDocumentId]) {
      return documents[activeInspectDocumentId];
    }
    return documentList[0] ?? null;
  }, [activeInspectDocumentId, documents, documentList]);

  const handleInsertPrompt = (prompt: string) => {
    setComposerDraft(prompt);
    if (activeConversationId) {
      navigate(`/chat/${activeConversationId}`);
    } else {
      navigate('/');
    }
    if (window.innerWidth < 1280) {
      setInsightsDrawerOpen(false);
    }
  };

  const insightsBody = activeDocument ? (
    <div className="flex h-full flex-col bg-background">
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
        <div className="min-w-0">
          <h2 className="font-display text-sm font-semibold text-foreground">Clinical Insights</h2>
          <p className="text-[11px] text-muted-foreground">
            Structured extraction &amp; printed ranges
          </p>
        </div>
        <button
          type="button"
          onClick={() => setInsightsDrawerOpen(false)}
          aria-label="Close clinical insights drawer"
          className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {documentList.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-border bg-muted/40 px-4 py-2">
          {documentList.map((doc) => {
            const selected = doc.id === activeDocument.id;
            return (
              <button
                key={doc.id}
                type="button"
                onClick={() => setActiveInspectDocumentId(doc.id)}
                className={cn(
                  'max-w-[160px] truncate rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                  selected
                    ? 'bg-background text-foreground border border-border'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {doc.name}
              </button>
            );
          })}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4">
        <ReportSummary document={activeDocument} onInsertPrompt={handleInsertPrompt} />
      </div>
    </div>
  ) : null;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      <Sidebar mobileOpen={mobileMenuOpen} onCloseMobile={() => setMobileMenuOpen(false)} />

      <div className="flex min-w-0 flex-1 flex-col">
        <Header onOpenMobileMenu={() => setMobileMenuOpen(true)} />

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <main className="min-w-0 flex-1 overflow-hidden">{children}</main>

          {/* Desktop Collapsible Right Clinical Insights Drawer */}
          {insightsDrawerOpen && activeDocument && (
            <aside className="hidden w-[380px] shrink-0 border-l border-border xl:block">
              {insightsBody}
            </aside>
          )}
        </div>
      </div>

      {/* Tablet / Mobile Slide-Over Clinical Insights Drawer */}
      {insightsDrawerOpen && activeDocument && (
        <div className="fixed inset-0 z-40 flex justify-end xl:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-slate-950/35 backdrop-blur-[1px]"
            onClick={() => setInsightsDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-[400px] max-w-[92vw] flex-col border-l border-border bg-background shadow-xl">
            {insightsBody}
          </aside>
        </div>
      )}

      <ModelSetupDialog />
    </div>
  );
}
