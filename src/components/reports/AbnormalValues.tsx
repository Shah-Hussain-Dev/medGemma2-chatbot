import { AlertTriangle, ArrowDown, ArrowUp, MessageSquarePlus } from 'lucide-react';
import type { LabFinding } from '@/src/types/medical';

interface AbnormalValuesProps {
  findings: LabFinding[];
  onAskAboutFinding?: (finding: LabFinding) => void;
}

export function AbnormalValues({ findings, onAskAboutFinding }: AbnormalValuesProps) {
  if (findings.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-muted/40 px-3.5 py-3 text-xs text-muted-foreground">
        No values were flagged outside printed reference ranges in this document.
      </div>
    );
  }

  return (
    <div className="divide-y divide-border rounded-lg border border-red-200/80 bg-red-50/30">
      {findings.map((finding) => {
        const isHigh = finding.status === 'high';
        const isLow = finding.status === 'low';
        const directionLabel = isHigh ? 'High' : isLow ? 'Low' : 'Borderline';

        return (
          <div
            key={finding.id}
            className="flex items-start justify-between gap-3 px-3.5 py-2.5"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                {isHigh ? (
                  <ArrowUp className="h-3.5 w-3.5 shrink-0 text-clinical-abnormal" />
                ) : isLow ? (
                  <ArrowDown className="h-3.5 w-3.5 shrink-0 text-clinical-warning" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-clinical-warning" />
                )}
                <p className="truncate text-xs font-semibold text-foreground">
                  {finding.testName}
                </p>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {finding.value}
                  {finding.unit ? ` ${finding.unit}` : ''}
                </span>{' '}
                ·{' '}
                <span
                  className={
                    isHigh
                      ? 'font-medium text-clinical-abnormal'
                      : 'font-medium text-clinical-warning'
                  }
                >
                  {directionLabel}
                </span>{' '}
                · Printed ref:{' '}
                <span className="font-mono tabular-nums">{finding.referenceRange}</span>
              </p>
            </div>

            {onAskAboutFinding && (
              <button
                type="button"
                onClick={() => onAskAboutFinding(finding)}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-[11px] font-medium text-clinical-blue transition-colors hover:bg-accent whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MessageSquarePlus className="h-3 w-3" />
                <span>Ask AI</span>
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
