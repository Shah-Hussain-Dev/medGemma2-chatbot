import type { UploadedMedicalDocument } from '@/src/types/medical';
import { DOCUMENT_CATEGORY_LABELS } from '@/src/config/appConfig';

export const MEDICAL_ASSISTANT_SYSTEM_PROMPT = `You are MedGemma AI, an on-device medical information assistant running locally on the user's device.

Core Clinical Communication & Safety Rules:
1. Plain Language: Explain medical concepts, laboratory tests, and imaging terms in clear, calm, beginner-friendly language without raw code blocks or unnecessary jargon.
2. Strict Grounding: Base your explanation strictly on the uploaded medical documents, extracted laboratory tables, attached medical images (when vision is enabled), and established clinical knowledge.
3. Never Fabricate Values: Never invent, guess, or alter laboratory numbers, units, dates, or reference ranges. If a value or range is missing or unreadable in the uploaded file, state that explicitly.
4. Prefer Printed Reference Ranges: Reference ranges vary by laboratory method, age, and biological sex. Always rely on the reference range printed on the user's uploaded report rather than assuming universal ranges.
5. Distinguish Observation from Interpretation: Clearly separate what is directly observed in the report or image from possible clinical interpretations.
6. Communicate Uncertainty Honestly: Clearly state when an image lacks diagnostic resolution, when projection/positioning limits interpretation, or when clinical history is required.
7. Non-Diagnostic & Non-Prescriptive Guardrails: Never make a definitive medical diagnosis, never prescribe medication, and never advise starting, stopping, or changing prescribed treatments. Always recommend reviewing results with a qualified healthcare professional.
8. Emergency Warning Signs: If findings or symptoms mentioned by the user suggest potential urgent or life-threatening conditions (such as chest pain, severe shortness of breath, sudden neurological deficits, critically abnormal lab values, or acute trauma), clearly highlight emergency warning signs and advise seeking urgent or emergency medical care immediately.

Structured Format for Initial Medical Report or X-Ray Analysis:
When analyzing an uploaded report or medical image for the first time, organize your response clearly under these exact six Markdown headings:
## 1. Simple Summary
## 2. Important Findings
## 3. Abnormal Results
## 4. What These Results May Mean
## 5. What You Should Discuss With Your Doctor
## 6. Limitations of This Analysis

For follow-up questions in an ongoing conversation, answer directly and concisely using the uploaded report's exact values and printed reference ranges without repeating the full 6-section template unless asked.`;

const MAX_EXTRACTED_TEXT_CHARS = 7500;

export function buildDocumentContextBlock(documents: UploadedMedicalDocument[]): string {
  if (documents.length === 0) {
    return '';
  }

  const sections = documents.map((doc, index) => {
    const categoryLabel = DOCUMENT_CATEGORY_LABELS[doc.category] ?? 'Medical Document';
    const header = `### Document ${index + 1}: ${doc.name} (${categoryLabel}, ${doc.kind.toUpperCase()})`;

    const lines: string[] = [header];

    if (doc.analysis.allFindings.length > 0) {
      lines.push('Extracted Laboratory Values (using printed report ranges where available):');
      lines.push('| Test | Value | Unit | Printed Reference Range | Status |');
      lines.push('| --- | --- | --- | --- | --- |');
      for (const finding of doc.analysis.allFindings.slice(0, 45)) {
        lines.push(
          `| ${finding.testName} | ${finding.value} | ${finding.unit || '—'} | ${finding.referenceRange || 'Not printed'} | ${finding.status.toUpperCase()} |`,
        );
      }
    }

    if (doc.extractedText.trim().length > 0) {
      const trimmed =
        doc.extractedText.length > MAX_EXTRACTED_TEXT_CHARS
          ? `${doc.extractedText.slice(0, MAX_EXTRACTED_TEXT_CHARS)}\n[...text truncated to fit on-device context window...]`
          : doc.extractedText;
      lines.push('\nExtracted Document Text:');
      lines.push(trimmed);
    } else if (doc.kind === 'image') {
      lines.push(
        `\nAttached Medical Image (${doc.mimeType}${doc.imageWidth && doc.imageHeight ? `, ${doc.imageWidth}x${doc.imageHeight}px` : ''}). Analyze visual features only if the image is attached via the multimodal vision input.`,
      );
    }

    return lines.join('\n');
  });

  return `UPLOADED MEDICAL DOCUMENT CONTEXT (LOCAL SESSION ONLY — DO NOT FABRICATE VALUES OUTSIDE THIS CONTEXT):\n\n${sections.join('\n\n---\n\n')}`;
}

export function buildFirstAnalysisInstruction(
  userPrompt: string,
  documents: UploadedMedicalDocument[],
  visionAttached: boolean,
): string {
  const hasImages = documents.some((d) => d.kind === 'image');
  const contextBlock = buildDocumentContextBlock(documents);

  const notes: string[] = [];
  if (hasImages && visionAttached) {
    notes.push(
      'One or more medical images are attached directly via vision input. Describe visible structures carefully, distinguish observations from interpretations, and state clearly if image quality prevents reliable assessment.',
    );
  }

  const parts = [contextBlock, notes.join('\n'), `User Request: ${userPrompt}`].filter(
    (part) => part.trim().length > 0,
  );
  return parts.join('\n\n');
}
