import type { ContentPart, Conversation, MessageLike } from '@litert-lm/core';
import { resetInferenceSessionBinding } from '@/src/services/ai/inferenceService';
import { liteRtClient } from '@/src/services/ai/litertClient';
import { useModelStore } from '@/src/stores/modelStore';
import type {
  UploadedMedicalDocument,
  XrayAnnotation,
  XrayAnnotationSeverity,
  XrayStudioSummary,
} from '@/src/types/medical';
import { createId } from '@/src/utils/format';

export interface XrayRegionDetectionResult {
  summary: XrayStudioSummary;
  annotations: XrayAnnotation[];
  rawText: string;
}

const XRAY_LOCALIZATION_SYSTEM_PROMPT = `You are MedGemma AI running locally on-device as a medical imaging visual inspection assistant.
Analyze the attached X-ray / medical radiograph carefully and localize any notable findings, asymmetries, opacities, fractures, effusions, hardware, or key anatomical landmarks so they can be circled on the image.

Strict Honesty & Safety Rules:
- Only describe visual features directly observable in the image. Never invent findings.
- If the image is not a radiograph, is blurry/cropped, or lacks diagnostic quality, state that clearly in "limitations" and keep "regions" minimal or empty.
- Express coordinates as percentages of the image width and height from the TOP-LEFT corner:
  - x: 0 (left edge) to 100 (right edge)
  - y: 0 (top edge) to 100 (bottom edge)
  - radius: circle radius as percentage of image width (typically 6 to 22)
- Severity must be one of: "urgent", "moderate", "attention", "normal_landmark".
- Provide non-diagnostic, plain-English explanations suitable for patient education and clinician review.

Respond ONLY with valid JSON matching this exact schema (no markdown commentary outside JSON):
{
  "modality": "e.g., Chest X-Ray (PA/AP view) or Hand/Wrist X-Ray",
  "overallImpression": "Concise 1-2 sentence plain-English visual summary.",
  "limitations": "Image quality, projection, or non-diagnostic limitations.",
  "regions": [
    {
      "x": 50,
      "y": 45,
      "radius": 12,
      "severity": "attention",
      "title": "Short 2-5 word label",
      "finding": "What is visually observed inside this circle.",
      "clinicalNote": "Plain-language explanation and a question to discuss with a doctor."
    }
  ]
}`;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function normalizeSeverity(raw: unknown): XrayAnnotationSeverity {
  if (typeof raw !== 'string') return 'attention';
  const lower = raw.toLowerCase().trim();
  if (lower === 'urgent' || lower === 'high' || lower === 'critical') return 'urgent';
  if (lower === 'moderate' || lower === 'medium' || lower === 'warning') return 'moderate';
  if (lower === 'normal_landmark' || lower === 'normal' || lower === 'landmark') {
    return 'normal_landmark';
  }
  return 'attention';
}

interface ParsedRegionPayload {
  x?: unknown;
  y?: unknown;
  radius?: unknown;
  severity?: unknown;
  title?: unknown;
  finding?: unknown;
  clinicalNote?: unknown;
}

interface ParsedXrayJson {
  modality?: unknown;
  overallImpression?: unknown;
  limitations?: unknown;
  regions?: ParsedRegionPayload[];
}

function extractJsonObject(rawText: string): ParsedXrayJson | null {
  const cleaned = rawText
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }

  const candidate = cleaned.slice(firstBrace, lastBrace + 1);
  try {
    return JSON.parse(candidate) as ParsedXrayJson;
  } catch {
    // Attempt cleanup of trailing commas before closing brackets/braces
    const withoutTrailingCommas = candidate.replace(/,\s*([}\]])/g, '$1');
    try {
      return JSON.parse(withoutTrailingCommas) as ParsedXrayJson;
    } catch {
      return null;
    }
  }
}

export async function analyzeXrayRegionsOnDevice(
  doc: UploadedMedicalDocument,
  onProgressChunk?: (partialText: string) => void,
): Promise<XrayRegionDetectionResult> {
  const modelStore = useModelStore.getState();
  const runtimeInfo = liteRtClient.getRuntimeInfo();

  if (!liteRtClient.isReady() || !runtimeInfo) {
    modelStore.setModelDialogOpen(true);
    throw new Error(
      'No local model is loaded yet. Load a vision-capable MedGemma 2 E4B model in Model Setup to detect regions on X-rays.',
    );
  }

  if (!runtimeInfo.visionSupported) {
    throw new Error(
      'The active local model does not have an active vision encoder. Enable Vision Encoder in Model Setup or switch to a multimodal MedGemma 2 E4B bundle—you can still draw circles and clinical notes manually on the X-ray.',
    );
  }

  if (modelStore.status === 'generating') {
    throw new Error('Another local inference turn is currently running. Please wait for it to finish.');
  }

  if (!doc.imageBytes || doc.imageBytes.byteLength === 0) {
    throw new Error('Image byte data is missing for this X-ray. Please re-upload the image.');
  }

  resetInferenceSessionBinding();
  modelStore.setStatus('generating');

  let conversation: Conversation | null = null;
  let accumulatedText = '';

  try {
    conversation = await liteRtClient.createStandaloneConversation({
      preface: {
        messages: [
          {
            role: 'system',
            content: XRAY_LOCALIZATION_SYSTEM_PROMPT,
          },
        ],
      },
      sessionConfig: {
        visionModalityEnabled: true,
        maxOutputTokens: Math.min(Math.max(modelStore.config.maxOutputTokens, 1024), 2048),
        samplerParams: {
          temperature: Math.min(modelStore.config.temperature, 0.25),
        },
      },
    });

    const contentParts: ContentPart[] = [
      {
        type: 'image',
        data: doc.imageBytes,
      },
      {
        type: 'text',
        text: `Inspect this medical image ("${doc.name}") and identify up to 6 key regions or potential issues with exact percentage coordinates (x, y, radius) as JSON.`,
      },
    ];

    const payload: MessageLike = {
      role: 'user',
      content: contentParts,
    };

    const stream = conversation.sendMessageStreaming(payload);
    const reader = stream.getReader();

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;

        if (typeof value.content === 'string') {
          accumulatedText += value.content;
        } else if (Array.isArray(value.content)) {
          for (const part of value.content) {
            if (part.type === 'text' && typeof part.text === 'string') {
              accumulatedText += part.text;
            }
          }
        }
        onProgressChunk?.(accumulatedText);
      }
    } finally {
      reader.releaseLock();
    }

    const parsed = extractJsonObject(accumulatedText);
    const now = Date.now();

    if (!parsed) {
      const fallbackSummary: XrayStudioSummary = {
        modality: 'Medical Image',
        overallImpression:
          accumulatedText.trim() ||
          'Model completed visual review but did not return structured coordinates. You can draw circles manually on the X-ray.',
        limitations:
          'Structured JSON coordinates could not be parsed from the on-device output; add or refine circles directly on the image.',
        analyzedAt: now,
        modelName: runtimeInfo.displayName,
      };
      return {
        summary: fallbackSummary,
        annotations: [],
        rawText: accumulatedText,
      };
    }

    const regions = Array.isArray(parsed.regions) ? parsed.regions.slice(0, 8) : [];
    const annotations: XrayAnnotation[] = regions.map((region, idx) => {
      const rawX = typeof region.x === 'number' ? region.x : Number(region.x);
      const rawY = typeof region.y === 'number' ? region.y : Number(region.y);
      const rawRadius = typeof region.radius === 'number' ? region.radius : Number(region.radius);

      const x = clamp(Number.isFinite(rawX) ? rawX : 50, 5, 95);
      const y = clamp(Number.isFinite(rawY) ? rawY : 50, 5, 95);
      const radius = clamp(Number.isFinite(rawRadius) ? rawRadius : 11, 5, 28);

      return {
        id: createId('xroi'),
        x: Math.round(x * 10) / 10,
        y: Math.round(y * 10) / 10,
        radius: Math.round(radius * 10) / 10,
        shape: 'circle',
        title:
          typeof region.title === 'string' && region.title.trim()
            ? region.title.trim()
            : `Region ${idx + 1}`,
        finding:
          typeof region.finding === 'string' && region.finding.trim()
            ? region.finding.trim()
            : 'Localized area flagged for visual review.',
        clinicalNote:
          typeof region.clinicalNote === 'string' && region.clinicalNote.trim()
            ? region.clinicalNote.trim()
            : 'Discuss this highlighted region with a radiologist or clinician.',
        severity: normalizeSeverity(region.severity),
        source: 'ai',
        createdAt: now + idx,
        visible: true,
      };
    });

    const summary: XrayStudioSummary = {
      modality:
        typeof parsed.modality === 'string' && parsed.modality.trim()
          ? parsed.modality.trim()
          : 'Medical Radiograph',
      overallImpression:
        typeof parsed.overallImpression === 'string' && parsed.overallImpression.trim()
          ? parsed.overallImpression.trim()
          : 'Visual inspection complete.',
      limitations:
        typeof parsed.limitations === 'string' && parsed.limitations.trim()
          ? parsed.limitations.trim()
          : 'On-device AI localization is informational only and does not replace radiologist interpretation.',
      analyzedAt: now,
      modelName: runtimeInfo.displayName,
    };

    return {
      summary,
      annotations,
      rawText: accumulatedText,
    };
  } finally {
    if (conversation) {
      await conversation.delete().catch(() => undefined);
    }
    resetInferenceSessionBinding();
    if (useModelStore.getState().status === 'generating') {
      useModelStore.getState().setStatus(liteRtClient.isReady() ? 'ready' : 'not_initialized');
    }
  }
}
