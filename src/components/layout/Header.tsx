import { useLocation } from 'react-router-dom';
import { Cpu, Menu, PanelRightClose, PanelRightOpen } from 'lucide-react';
import { MODEL_STATUS_LABELS } from '@/src/config/appConfig';
import { Button } from '@/src/components/ui/button';
import { useChatStore } from '@/src/stores/chatStore';
import { useModelStore } from '@/src/stores/modelStore';

interface HeaderProps {
  onOpenMobileMenu: () => void;
}

function getBreadcrumbLabel(pathname: string): string {
  if (pathname.startsWith('/chat')) return 'Consultation';
  if (pathname.startsWith('/xray-studio')) return 'X-Ray Studio';
  if (pathname.startsWith('/history')) return 'Chat History';
  if (pathname.startsWith('/reports')) return 'Uploaded Reports';
  if (pathname.startsWith('/settings')) return 'Model & Privacy Settings';
  return 'Health Assistant';
}

export function Header({ onOpenMobileMenu }: HeaderProps) {
  const location = useLocation();
  const documents = useChatStore((s) => s.documents);
  const insightsDrawerOpen = useChatStore((s) => s.insightsDrawerOpen);
  const setInsightsDrawerOpen = useChatStore((s) => s.setInsightsDrawerOpen);

  const modelStatus = useModelStore((s) => s.status);
  const runtimeInfo = useModelStore((s) => s.runtimeInfo);
  const setModelDialogOpen = useModelStore((s) => s.setModelDialogOpen);

  const docCount = Object.keys(documents).length;
  const pageTitle = getBreadcrumbLabel(location.pathname);

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border bg-background px-4 sm:px-6">
      {/* Left: Mobile Trigger + Clean Breadcrumb */}
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border text-foreground hover:bg-muted lg:hidden cursor-pointer shrink-0"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div className="flex min-w-0 items-center gap-2 text-sm">
          <span className="hidden font-display font-semibold text-muted-foreground sm:inline whitespace-nowrap">
            MedGemma AI
          </span>
          <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
            /
          </span>
          <span className="truncate font-display font-semibold text-foreground">{pageTitle}</span>
        </div>
      </div>

      {/* Right: At most 2 crisp single-line workspace actions */}
      <div className="flex items-center gap-2 shrink-0">
        {docCount > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setInsightsDrawerOpen(!insightsDrawerOpen)}
            className="h-9 px-3 text-xs"
          >
            {insightsDrawerOpen ? (
              <PanelRightClose className="h-4 w-4 text-primary" />
            ) : (
              <PanelRightOpen className="h-4 w-4 text-primary" />
            )}
            <span className="hidden sm:inline">
              {insightsDrawerOpen ? 'Hide Insights' : `Clinical Insights (${docCount})`}
            </span>
          </Button>
        )}

        <Button
          type="button"
          variant={modelStatus === 'ready' ? 'outline' : 'default'}
          size="sm"
          onClick={() => setModelDialogOpen(true)}
          className="h-9 px-3 text-xs"
        >
          <Cpu className="h-3.5 w-3.5" />
          <span>
            {runtimeInfo && modelStatus === 'ready'
              ? runtimeInfo.displayName
              : modelStatus === 'not_initialized'
                ? 'Load Model'
                : MODEL_STATUS_LABELS[modelStatus]}
          </span>
        </Button>
      </div>
    </header>
  );
}
