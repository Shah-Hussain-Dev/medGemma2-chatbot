import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { LabFinding, LabValueStatus } from '@/src/types/medical';
import { cn } from '@/src/utils/cn';

interface FindingsTableProps {
  findings: LabFinding[];
  onSelectFinding?: (finding: LabFinding) => void;
}

type StatusFilter = 'all' | 'abnormal' | 'normal';

function getStatusMeta(status: LabValueStatus): { label: string; className: string } {
  switch (status) {
    case 'high':
      return { label: 'High', className: 'text-clinical-abnormal font-semibold' };
    case 'low':
      return { label: 'Low', className: 'text-clinical-warning font-semibold' };
    case 'borderline':
      return { label: 'Borderline', className: 'text-clinical-warning font-semibold' };
    case 'normal':
      return { label: 'Normal', className: 'text-clinical-normal font-medium' };
    default:
      return { label: 'Unverified', className: 'text-muted-foreground' };
  }
}

export function FindingsTable({ findings, onSelectFinding }: FindingsTableProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('all');

  const counts = useMemo(() => {
    const abnormal = findings.filter(
      (f) => f.status === 'high' || f.status === 'low' || f.status === 'borderline',
    ).length;
    const normal = findings.filter((f) => f.status === 'normal').length;
    return { all: findings.length, abnormal, normal };
  }, [findings]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return findings.filter((item) => {
      if (filter === 'abnormal') {
        if (item.status !== 'high' && item.status !== 'low' && item.status !== 'borderline') {
          return false;
        }
      } else if (filter === 'normal' && item.status !== 'normal') {
        return false;
      }

      if (!q) return true;
      return (
        item.testName.toLowerCase().includes(q) ||
        item.value.toLowerCase().includes(q) ||
        item.unit.toLowerCase().includes(q)
      );
    });
  }, [findings, filter, query]);

  if (findings.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-muted/40 px-4 py-5 text-center text-xs text-muted-foreground">
        No structured tabular laboratory values were detected in this file. Full document text or
        imaging remains attached to chat context.
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter lab tests..."
            className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-2.5 text-xs text-foreground placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <div className="inline-flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 self-start">
          {(['all', 'abnormal', 'normal'] as const).map((tab) => {
            const label =
              tab === 'all'
                ? `All (${counts.all})`
                : tab === 'abnormal'
                  ? `Flagged (${counts.abnormal})`
                  : `Normal (${counts.normal})`;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                  filter === tab
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-border bg-background">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-border bg-muted/70 text-[11px] font-semibold text-muted-foreground">
              <th className="px-3 py-2 font-display">Test</th>
              <th className="px-3 py-2 text-right font-display">Result</th>
              <th className="px-3 py-2 font-display">Printed Ref</th>
              <th className="px-3 py-2 text-right font-display">Flag</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-4 text-center text-xs text-muted-foreground">
                  No laboratory rows match your filter.
                </td>
              </tr>
            ) : (
              filtered.map((row) => {
                const statusMeta = getStatusMeta(row.status);
                return (
                  <tr
                    key={row.id}
                    onClick={() => onSelectFinding?.(row)}
                    className={cn(
                      'transition-colors hover:bg-muted/60',
                      onSelectFinding && 'cursor-pointer',
                    )}
                    title={onSelectFinding ? 'Click to ask MedGemma about this test' : undefined}
                  >
                    <td className="max-w-[135px] px-3 py-2 font-medium text-foreground">
                      <span className="block truncate">{row.testName}</span>
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-foreground whitespace-nowrap">
                      {row.value}
                      {row.unit ? (
                        <span className="ml-1 text-[11px] text-muted-foreground">{row.unit}</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] tabular-nums text-muted-foreground whitespace-nowrap">
                      {row.referenceRange}
                    </td>
                    <td className={cn('px-3 py-2 text-right whitespace-nowrap', statusMeta.className)}>
                      {statusMeta.label}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
