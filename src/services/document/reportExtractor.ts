import type {
  ClinicalDocumentCategory,
  DocumentKind,
  LabFinding,
  LabValueStatus,
  StructuredReportAnalysis,
} from '@/src/types/medical';
import { createId } from '@/src/utils/format';

const IGNORED_TEST_NAMES = new Set([
  'page',
  'date',
  'time',
  'age',
  'sex',
  'gender',
  'patient',
  'patient id',
  'sample',
  'sample id',
  'specimen',
  'collected',
  'received',
  'reported',
  'phone',
  'mobile',
  'address',
  'doctor',
  'referred by',
  'ref by',
  'laboratory',
  'test name',
  'parameter',
  'investigation',
  'result',
  'observed value',
  'reference range',
  'bio ref interval',
  'biological reference interval',
  'unit',
  'units',
]);

export function classifyMedicalDocument(
  fileName: string,
  extractedText: string,
  kind: DocumentKind,
): ClinicalDocumentCategory {
  const haystack = `${fileName} ${extractedText}`.toLowerCase();

  if (
    kind === 'image' &&
    (/\b(x-?ray|cxr|radiograph|chest|thorax|bone|joint|knee|spine|wrist|ankle|fracture|dicom|pelvis|shoulder)\b/.test(
      haystack,
    ) ||
      extractedText.trim().length < 40)
  ) {
    return 'xray';
  }

  if (/\b(cbc|complete blood count|hemoglobin|haemoglobin|hematocrit|mcv|mchc|platelets|wbc)\b/.test(haystack)) {
    return 'cbc';
  }
  if (/\b(lft|liver function|bilirubin|sgot|sgpt|alt|ast|alkaline phosphatase|alp)\b/.test(haystack)) {
    return 'lft';
  }
  if (/\b(kft|rft|kidney function|renal|creatinine|egfr|bun|blood urea|uric acid)\b/.test(haystack)) {
    return 'kft';
  }
  if (/\b(lipid|cholesterol|hdl|ldl|triglycerides|vldl)\b/.test(haystack)) {
    return 'lipid_profile';
  }
  if (/\b(thyroid|tsh|free t4|free t3|ft4|ft3|triiodothyronine|thyroxine)\b/.test(haystack)) {
    return 'thyroid';
  }
  if (/\b(hba1c|a1c|fasting blood glucose|fasting plasma glucose|postprandial|diabetes|glucose)\b/.test(haystack)) {
    return 'diabetes';
  }
  if (/\b(urinalysis|urine routine|urine culture|specific gravity|leukocyte esterase|nitrite)\b/.test(haystack)) {
    return 'urine';
  }
  if (/\b(blood|serum|plasma|mg\/dl|g\/dl|mmol\/l|iu\/l|u\/l)\b/.test(haystack)) {
    return 'blood_test';
  }
  return kind === 'image' ? 'xray' : 'general_report';
}

function evaluateAgainstPrintedRange(
  numericValue: number | null,
  referenceRange: string,
  explicitFlag: string | null,
): LabValueStatus {
  const flag = explicitFlag?.trim().toUpperCase() ?? '';
  if (flag === 'H' || flag === 'HIGH' || flag === 'HH' || flag === 'ABOVE') {
    return 'high';
  }
  if (flag === 'L' || flag === 'LOW' || flag === 'LL' || flag === 'BELOW') {
    return 'low';
  }

  if (numericValue === null || !referenceRange.trim()) {
    return 'unknown';
  }

  const normalizedRange = referenceRange.replace(/[–—]/g, '-').trim();

  // Pattern: min - max (e.g. 12.0 - 15.5)
  const rangeMatch = normalizedRange.match(/(-?\d+(?:\.\d+)?)\s*(?:-|to)\s*(-?\d+(?:\.\d+)?)/i);
  if (rangeMatch) {
    const low = Number.parseFloat(rangeMatch[1]);
    const high = Number.parseFloat(rangeMatch[2]);
    if (Number.isFinite(low) && Number.isFinite(high) && high >= low) {
      if (numericValue < low) return 'low';
      if (numericValue > high) return 'high';
      return 'normal';
    }
  }

  // Pattern: < max or <= max
  const upperOnlyMatch = normalizedRange.match(/(?:<=?|up\s+to|below)\s*(-?\d+(?:\.\d+)?)/i);
  if (upperOnlyMatch) {
    const max = Number.parseFloat(upperOnlyMatch[1]);
    if (Number.isFinite(max)) {
      return numericValue > max ? 'high' : 'normal';
    }
  }

  // Pattern: > min or >= min
  const lowerOnlyMatch = normalizedRange.match(/(?:>=?|above)\s*(-?\d+(?:\.\d+)?)/i);
  if (lowerOnlyMatch) {
    const min = Number.parseFloat(lowerOnlyMatch[1]);
    if (Number.isFinite(min)) {
      return numericValue < min ? 'low' : 'normal';
    }
  }

  return 'unknown';
}

function cleanTestName(raw: string): string {
  return raw
    .replace(/^[-•*\d.)\s]+/, '')
    .replace(/[:|]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractLabFindingsFromText(text: string): LabFinding[] {
  if (!text.trim()) return [];

  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 6 && line.length <= 220);

  const findings: LabFinding[] = [];
  const seenKeys = new Set<string>();

  // Pattern A: Test Name   Value [Flag]   Unit   RefRange (e.g. "Hemoglobin   11.4 L   g/dL   12.0 - 15.5")
  const patternWithRange =
    /^([A-Za-z][A-Za-z0-9\s/(),.%'-]{1,48}?)(?:\s{2,}|\s*[:|]\s*|\t+)(-?\d+(?:\.\d+)?)\s*(?:\(?\b(H|L|HIGH|LOW|HH|LL)\b\)?)?\s*([A-Za-zµμ%][A-Za-z0-9/%µμ^.*-]{0,16})?\s*(?:\s{2,}|\t+|\s+(?:ref(?:erence)?(?:\s*range)?:?\s*)?|\s*\()((?:<=?|>=?|<|>)?\s*-?\d+(?:\.\d+)?(?:\s*(?:-|–|—|to)\s*-?\d+(?:\.\d+)?)?)\)?(?:\s*[A-Za-z/%µμ^.*-]+)?\s*(?:\(?\b(H|L|HIGH|LOW)\b\)?)?$/i;

  // Pattern B: Test Name   Value   RefRange   Unit (common in some hospital PDFs)
  const patternRangeBeforeUnit =
    /^([A-Za-z][A-Za-z0-9\s/(),.%'-]{1,48}?)(?:\s{2,}|\s*[:|]\s*|\t+)(-?\d+(?:\.\d+)?)\s+(?:(H|L|HIGH|LOW)\s+)?((?:<=?|>=?|<|>)?\s*-?\d+(?:\.\d+)?\s*(?:-|–|—|to)\s*-?\d+(?:\.\d+)?)\s+([A-Za-zµμ%][A-Za-z0-9/%µμ^.*-]{0,16})$/i;

  // Pattern C: Test Name : Value Unit (no printed reference range)
  const patternValueUnitOnly =
    /^([A-Za-z][A-Za-z0-9\s/(),.%'-]{2,44}?)(?:\s{2,}|\s*[:|]\s*)(-?\d+(?:\.\d+)?)\s*(g\/dL|mg\/dL|mmol\/L|U\/L|IU\/L|mIU\/L|uIU\/mL|ng\/mL|pg\/mL|fL|pg|%|K\/uL|M\/uL|10\^[369]\/[uµ]?L|cells\/mcL|mEq\/L|mm\/hr|sec|seconds)\s*(?:\(?\b(H|L|HIGH|LOW)\b\)?)?$/i;

  for (const line of lines) {
    let testName = '';
    let valueStr = '';
    let unit = '';
    let referenceRange = '';
    let flag: string | null = null;

    const matchA = line.match(patternWithRange);
    if (matchA) {
      testName = cleanTestName(matchA[1]);
      valueStr = matchA[2];
      flag = matchA[3] ?? matchA[6] ?? null;
      unit = (matchA[4] ?? '').trim();
      referenceRange = (matchA[5] ?? '').trim();
    } else {
      const matchB = line.match(patternRangeBeforeUnit);
      if (matchB) {
        testName = cleanTestName(matchB[1]);
        valueStr = matchB[2];
        flag = matchB[3] ?? null;
        referenceRange = (matchB[4] ?? '').trim();
        unit = (matchB[5] ?? '').trim();
      } else {
        const matchC = line.match(patternValueUnitOnly);
        if (matchC) {
          testName = cleanTestName(matchC[1]);
          valueStr = matchC[2];
          unit = (matchC[3] ?? '').trim();
          flag = matchC[4] ?? null;
          referenceRange = '';
        }
      }
    }

    if (!testName || !valueStr) continue;
    const normalizedName = testName.toLowerCase();
    if (IGNORED_TEST_NAMES.has(normalizedName)) continue;
    if (testName.length < 2 || /^\d+$/.test(testName)) continue;

    const dedupeKey = `${normalizedName}::${valueStr}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const numericValue = Number.parseFloat(valueStr);
    const parsedNumeric = Number.isFinite(numericValue) ? numericValue : null;
    const status = evaluateAgainstPrintedRange(parsedNumeric, referenceRange, flag);

    findings.push({
      id: createId('lab'),
      testName,
      value: valueStr,
      numericValue: parsedNumeric,
      unit,
      referenceRange: referenceRange || 'Not printed',
      status,
      rawLine: line,
    });
  }

  return findings;
}

function buildDoctorQuestions(
  category: ClinicalDocumentCategory,
  abnormalValues: LabFinding[],
  kind: DocumentKind,
): string[] {
  const questions: string[] = [];

  if (abnormalValues.length > 0) {
    const markerNames = abnormalValues
      .slice(0, 3)
      .map((f) => `${f.testName} (${f.value}${f.unit ? ` ${f.unit}` : ''})`)
      .join(', ');
    questions.push(
      `What might explain my out-of-range result${abnormalValues.length > 1 ? 's' : ''} for ${markerNames}, given my overall health history?`,
    );
    questions.push(
      'Should any of these flagged tests be repeated, or are follow-up confirmatory tests recommended?',
    );
  }

  if (kind === 'image' || category === 'xray') {
    questions.push(
      'What did the formal radiologist report conclude about this image, and do any visible findings correlate with my symptoms?',
    );
    questions.push(
      'Are additional views or another imaging modality (such as ultrasound, CT, or MRI) needed for a clearer look?',
    );
  } else {
    questions.push(
      'How do these results compare with my previous baseline labs, and what trend should we watch over time?',
    );
    questions.push(
      'Are there any lifestyle, hydration, nutrition, or follow-up steps you recommend before my next checkup?',
    );
  }

  questions.push('What warning symptoms should prompt me to seek earlier or urgent medical evaluation?');
  return questions;
}

function buildPossibleImplications(
  category: ClinicalDocumentCategory,
  abnormalValues: LabFinding[],
  kind: DocumentKind,
): string[] {
  if (kind === 'image' || category === 'xray') {
    return [
      'Medical imaging requires correlation with your physical exam, symptoms, and prior films by a licensed radiologist or ordering clinician.',
      'Ask MedGemma AI in the chat to describe visible anatomical landmarks and clarify terminology while noting image quality constraints.',
    ];
  }

  if (abnormalValues.length === 0) {
    return [
      'No numeric values were flagged outside printed reference ranges during local extraction. Even normal results should be interpreted alongside your symptoms and medical history.',
    ];
  }

  const implications: string[] = [
    `${abnormalValues.length} extracted value${abnormalValues.length === 1 ? ' falls' : 's fall'} outside the reference range printed on this report. Out-of-range values can occur from temporary factors (hydration, fasting status, recent illness, medications) as well as underlying health conditions.`,
  ];

  const highNames = abnormalValues
    .filter((f) => f.status === 'high')
    .map((f) => f.testName);
  const lowNames = abnormalValues
    .filter((f) => f.status === 'low')
    .map((f) => f.testName);

  if (highNames.length > 0) {
    implications.push(
      `Elevated marker${highNames.length > 1 ? 's' : ''} relative to the printed report range: ${highNames.slice(0, 5).join(', ')}.`,
    );
  }
  if (lowNames.length > 0) {
    implications.push(
      `Lower-than-range marker${lowNames.length > 1 ? 's' : ''} relative to the printed report range: ${lowNames.slice(0, 5).join(', ')}.`,
    );
  }

  implications.push(
    'Use the chat assistant to explore what each specific marker measures in plain language, and confirm clinical significance with your physician.',
  );
  return implications;
}

export function extractStructuredReport(params: {
  fileName: string;
  extractedText: string;
  kind: DocumentKind;
  category: ClinicalDocumentCategory;
  pageCount: number | null;
}): StructuredReportAnalysis {
  const { fileName, extractedText, kind, category, pageCount } = params;
  const allFindings = kind === 'pdf' ? extractLabFindingsFromText(extractedText) : [];

  const abnormalValues = allFindings.filter(
    (f) => f.status === 'high' || f.status === 'low' || f.status === 'borderline',
  );
  const normalValues = allFindings.filter((f) => f.status === 'normal');
  const hasPrintedReferenceRanges = allFindings.some(
    (f) => f.referenceRange && f.referenceRange !== 'Not printed',
  );

  let summary: string;
  if (kind === 'image') {
    summary = `Uploaded medical image "${fileName}" is staged locally in browser memory. When a vision-capable MedGemma 2 E4B model is initialized on WebGPU, you can ask questions about visible structures, imaging terminology, and radiologist follow-up questions.`;
  } else if (allFindings.length > 0) {
    summary = `Extracted ${allFindings.length} laboratory measurement${allFindings.length === 1 ? '' : 's'} from "${fileName}"${pageCount ? ` (${pageCount} page${pageCount === 1 ? '' : 's'})` : ''}. ${abnormalValues.length} value${abnormalValues.length === 1 ? ' was' : 's were'} flagged outside printed reference ranges and ${normalValues.length} fell within printed ranges.`;
  } else if (extractedText.trim().length > 0) {
    summary = `Extracted ${extractedText.trim().length.toLocaleString()} characters of clinical text from "${fileName}"${pageCount ? ` (${pageCount} page${pageCount === 1 ? '' : 's'})` : ''}. No standard numeric lab-table rows with printed ranges were detected automatically, so the full report text is preserved for MedGemma AI chat analysis.`;
  } else {
    summary = `"${fileName}" appears to be a scanned or image-only PDF with no embedded text layer. You can still reference it in chat or upload clear page images if using a vision-enabled MedGemma model.`;
  }

  const importantFindings: string[] = [];
  if (abnormalValues.length > 0) {
    for (const item of abnormalValues.slice(0, 6)) {
      const direction = item.status === 'high' ? 'High' : item.status === 'low' ? 'Low' : 'Flagged';
      importantFindings.push(
        `${item.testName}: ${item.value}${item.unit ? ` ${item.unit}` : ''} (${direction} vs. printed range ${item.referenceRange})`,
      );
    }
  } else if (normalValues.length > 0) {
    importantFindings.push(
      `All ${normalValues.length} extracted markers with printed ranges fall inside the report's listed limits.`,
    );
  } else if (kind === 'image') {
    importantFindings.push(
      'Image prepared locally for multimodal WebGPU vision analysis (no cloud upload).',
    );
  } else {
    importantFindings.push(
      'Full document narrative is available in conversation context for plain-language summarization.',
    );
  }

  const limitations: string[] = [
    'Automated extraction relies strictly on text and reference ranges printed in the uploaded document; universal reference ranges are never assumed.',
    'This tool provides educational medical information only—not a formal clinical diagnosis, radiology read, or treatment prescription.',
  ];
  if (kind === 'image') {
    limitations.push(
      'Standard compressed browser images (JPG/PNG/WebP) contain lower bit-depth than clinical DICOM radiographs and cannot replace a board-certified radiologist evaluation.',
    );
  }
  if (!hasPrintedReferenceRanges && allFindings.length > 0) {
    limitations.push(
      'Some extracted measurements did not include a printed reference range on the same line and are marked as Unverified.',
    );
  }

  return {
    summary,
    importantFindings,
    abnormalValues,
    normalValues,
    allFindings,
    possibleImplications: buildPossibleImplications(category, abnormalValues, kind),
    doctorQuestions: buildDoctorQuestions(category, abnormalValues, kind),
    limitations,
    hasPrintedReferenceRanges,
    extractedAt: Date.now(),
  };
}
