import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Cpu,
  FileWarning,
  HelpCircle,
  MessageSquarePlus,
  ScanLine,
  Stethoscope,
} from 'lucide-react';
import { DOCUMENT_CATEGORY_LABELS, MODEL_STATUS_LABELS } from '@/src/config/appConfig';
import { AbnormalValues } from '@/src/components/reports/AbnormalValues';
import { FindingsTable } from '@/src/components/reports/FindingsTable';
import { FilePreview } from '@/src/components/upload/FilePreview';
import { Button } from '@/src/components/ui/button';
import { Separator } from '@/src/components/ui/separator';
import { useModelStore } from '@/src/stores/modelStore';
import type { LabFinding, UploadedMedicalDocument } from '@/src/types/medical';

interface ReportSummaryProps {
  document: UploadedMedicalDocument;
  onInsertPrompt: (prompt: string) => void;
}

export function ReportSummary({ document, onInsertPrompt }: ReportSummaryProps) {
  const navigate = useNavigate();
  const modelStatus = useModelStore((s) => s.status);
  const runtimeInfo = useModelStore((s) => s.runtimeInfo);
  const { analysis } = document;
  const categoryLabel = DOCUMENT_CATEGORY_LABELS[document.category] ?? 'Health Report';

  const handleAskFinding = (finding: LabFinding) => {
    const prompt = `What does my ${finding.testName} value of ${finding.value}${finding.unit ? ` ${finding.unit}` : ''} mean compared to the report's printed reference range (${finding.referenceRange})?`;
    onInsertPrompt(prompt);
  };

  return (
    <div className="space-y-5 pb-6">
      <div>
        <p className="text-xs font-medium text-clinical-blue">{categoryLabel}</p>
        <h3 className="mt-0.5 truncate font-display text-base font-semibold text-foreground">
          {document.name}
        </h3>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          <span className="font-mono tabular-nums">
            {analysis.allFindings.length} markers
          </span>
          <span aria-hidden="true">·</span>
          <span
            className={
              analysis.abnormalValues.length > 0
                ? 'font-medium text-clinical-abnormal font-mono tabular-nums'
                : 'font-mono tabular-nums'
            }
          >
            {analysis.abnormalValues.length} flagged
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-clinical-normal">
            {analysis.normalValues.length} normal
          </span>
        </div>
      </div>

      <FilePreview document={document} />

      {document.kind === 'image' && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => navigate(`/xray-studio?docId=${encodeURIComponent(document.id)}`)}
          className="w-full"
        >
          <ScanLine className="h-3.5 w-3.5 text-primary" />
          <span>Open in X-Ray Studio (Draw Circles &amp; Info)</span>
        </Button>
      )}

      <section className="space-y-1.5">
        <h4 className="font-display text-xs font-semibold text-foreground">
          1. Report Summary
        </h4>
        <p className="text-xs leading-relaxed text-muted-foreground">{analysis.summary}</p>
      </section>

      <Separator />

      <section className="space-y-2">
        <h4 className="font-display text-xs font-semibold text-foreground">
          2. Important Findings
        </h4>
        <ul className="space-y-1.5 text-xs leading-relaxed text-slate-700">
          {analysis.importantFindings.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <Stethoscope className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>

      <Separator />

      <section className="space-y-2">
        <h4 className="font-display text-xs font-semibold text-foreground">
          3. Abnormal Values
        </h4>
        <AbnormalValues
          findings={analysis.abnormalValues}
          onAskAboutFinding={handleAskFinding}
        />
      </section>

      <Separator />

      <section className="space-y-2">
        <h4 className="font-display text-xs font-semibold text-foreground">
          4. Normal Values
        </h4>
        {analysis.normalValues.length > 0 ? (
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-700">
            {analysis.normalValues.slice(0, 12).map((item) => (
              <span key={item.id} className="inline-flex items-center gap-1">
                <CheckCircle2 className="h-3 w-3 text-clinical-normal" />
                <span>{item.testName}</span>
                <span className="font-mono tabular-nums text-muted-foreground">
                  ({item.value}
                  {item.unit ? ` ${item.unit}` : ''})
                </span>
              </span>
            ))}
            {analysis.normalValues.length > 12 && (
              <span className="text-muted-foreground">
                +{analysis.normalValues.length - 12} more in table below
              </span>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            No numeric values verified within a printed normal range yet.
          </p>
        )}
      </section>

      <Separator />

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-display text-xs font-semibold text-foreground">
            5. Reference Range Comparison
          </h4>
          <span className="text-[11px] text-muted-foreground">Printed report ranges</span>
        </div>
        <FindingsTable findings={analysis.allFindings} onSelectFinding={handleAskFinding} />
      </section>

      <Separator />

      <section className="space-y-2">
        <h4 className="font-display text-xs font-semibold text-foreground">
          6. Possible Health Implications
        </h4>
        <ul className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
          {analysis.possibleImplications.map((note, idx) => (
            <li key={idx}>{note}</li>
          ))}
        </ul>
      </section>

      <Separator />

      <section className="space-y-2">
        <h4 className="font-display text-xs font-semibold text-foreground">
          7. Recommended Questions to Ask a Doctor
        </h4>
        <div className="space-y-1.5">
          {analysis.doctorQuestions.map((question, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => onInsertPrompt(question)}
              className="group flex w-full items-start gap-2 rounded-lg border border-border bg-background px-3 py-2 text-left text-xs text-slate-700 transition-colors hover:border-primary/50 hover:bg-muted/60 cursor-pointer"
            >
              <HelpCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-clinical-blue" />
              <span className="flex-1 leading-relaxed">{question}</span>
              <MessageSquarePlus className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-primary" />
            </button>
          ))}
        </div>
      </section>

      <Separator />

      <section className="space-y-2">
        <h4 className="flex items-center gap-1.5 font-display text-xs font-semibold text-foreground">
          <FileWarning className="h-3.5 w-3.5 text-clinical-warning" />
          <span>Limitations &amp; Local Runtime</span>
        </h4>
        <ul className="space-y-1 text-[11px] leading-relaxed text-muted-foreground">
          {analysis.limitations.map((item, idx) => (
            <li key={idx}>• {item}</li>
          ))}
        </ul>
        <div className="mt-2 rounded-lg border border-border bg-muted/50 px-3 py-2 text-[11px] text-muted-foreground">
          <div className="flex items-center gap-1.5 font-medium text-foreground">
            <Cpu className="h-3.5 w-3.5 text-primary" />
            <span>
              {runtimeInfo
                ? `${runtimeInfo.displayName} · ${runtimeInfo.backendLabel}`
                : `Model status: ${MODEL_STATUS_LABELS[modelStatus]}`}
            </span>
          </div>
          <p className="mt-0.5">
            {runtimeInfo
              ? runtimeInfo.visionSupported
                ? 'Vision encoder active for medical images · Strictly on-device.'
                : 'Text-only bundle active · Vision image analysis unavailable.'
              : 'Initialize MedGemma 2 E4B locally to run conversational interpretation.'}
          </p>
        </div>
      </section>
    </div>
  );
}
