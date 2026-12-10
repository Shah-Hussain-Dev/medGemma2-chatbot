import { ArrowUpRight, FileSpreadsheet, Image as ImageIcon, Stethoscope } from 'lucide-react';
import { SUGGESTED_PROMPTS } from '@/src/config/appConfig';
import type { SuggestedPromptItem } from '@/src/types/medical';

interface SuggestedPromptsProps {
  onSelectPrompt: (item: SuggestedPromptItem) => void;
  disabled?: boolean;
}

export function SuggestedPrompts({ onSelectPrompt, disabled = false }: SuggestedPromptsProps) {
  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
      {SUGGESTED_PROMPTS.map((item) => {
        const Icon =
          item.category === 'imaging'
            ? ImageIcon
            : item.category === 'lab'
              ? FileSpreadsheet
              : Stethoscope;

        return (
          <button
            key={item.id}
            type="button"
            disabled={disabled}
            onClick={() => onSelectPrompt(item)}
            className="group flex flex-col justify-between rounded-xl border border-border bg-background p-4 text-left transition-colors duration-150 hover:border-primary/50 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 cursor-pointer"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted text-primary transition-colors group-hover:bg-teal-50">
                <Icon className="h-4 w-4" />
              </div>
              <ArrowUpRight className="h-4 w-4 text-slate-300 transition-transform duration-150 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" />
            </div>

            <div className="mt-3">
              <p className="font-display text-sm font-semibold text-foreground">{item.title}</p>
              <p className="mt-1 text-xs text-muted-foreground">{item.hint}</p>
            </div>
          </button>
        );
      })}
    </div>
  );
}
