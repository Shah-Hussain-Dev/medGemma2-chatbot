import type { ModelPresetConfig, SuggestedPromptItem } from '@/src/types/medical';

export const APP_CONFIG = {
  name: 'MedGemma AI',
  tagline: 'On-Device Medical Report & X-Ray Assistant',
  maxFileSizeBytes: 25 * 1024 * 1024, // 25 MB
  maxFilesPerUpload: 8,
  defaultMaxNumTokens: 8192,
  defaultMaxNumImages: 4,
  defaultMaxOutputTokens: 1536,
  defaultTemperature: 0.25,
  supportedImageMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] as const,
  supportedDocumentMimeTypes: ['application/pdf'] as const,
  wasmCdnFallbackPath: 'https://cdn.jsdelivr.net/npm/@litert-lm/core@0.20.1/wasm/',
} as const;

export const MODEL_PRESETS: Record<ModelPresetConfig['id'], ModelPresetConfig> = {
  medgemma_hf: {
    id: 'medgemma_hf',
    label: 'MedGemma 2 E4B (Hugging Face)',
    shortLabel: 'MedGemma 2 E4B',
    modelUri: 'hf://litert-community/medgemma-2-e4b-it-litert-lm',
    requiresToken: true,
    estimatedMemoryGb: '4–5 GB RAM / WebGPU',
    multimodalExpected: true,
    description:
      'Google Health AI medical foundation model (quantized .litertlm). Requires accepting HAI-DEF terms on Hugging Face and providing a read access token.',
    licenseUrl: 'https://huggingface.co/litert-community/medgemma-2-e4b-it-litert-lm',
  },
  medgemma_local_file: {
    id: 'medgemma_local_file',
    label: 'Local .litertlm Model File',
    shortLabel: 'Local .litertlm',
    modelUri: '',
    requiresToken: false,
    estimatedMemoryGb: 'Depends on bundle (4–5 GB for E4B)',
    multimodalExpected: true,
    description:
      'Load a downloaded MedGemma 2 E4B or compatible .litertlm model file directly from your device with zero network download.',
  },
  gemma4_e2b_preset: {
    id: 'gemma4_e2b_preset',
    label: 'Gemma 4 E2B WebGPU (Ungated Test Preset)',
    shortLabel: 'Gemma 4 E2B',
    modelUri: 'hf://litert-community/gemma-4-E2B-it-litert-lm',
    requiresToken: false,
    estimatedMemoryGb: '2.5–3.5 GB RAM / WebGPU',
    multimodalExpected: true,
    description:
      'Ungated LiteRT-LM WebGPU model for immediate local verification without a Hugging Face token. General-purpose model, not medically fine-tuned like MedGemma.',
    licenseUrl: 'https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm',
  },
  custom_url: {
    id: 'custom_url',
    label: 'Custom .litertlm URL or hf:// URI',
    shortLabel: 'Custom URL',
    modelUri: '',
    requiresToken: false,
    estimatedMemoryGb: 'Depends on selected artifact',
    multimodalExpected: true,
    description:
      'Point LiteRT-LM to any CORS-enabled HTTPS .litertlm artifact or Hugging Face URI (optional Bearer token for private or gated repos).',
  },
};

export const SUGGESTED_PROMPTS: SuggestedPromptItem[] = [
  {
    id: 'blood-report',
    title: 'Analyze my blood report.',
    prompt:
      'Please analyze my uploaded blood report in plain language, highlighting abnormal values against the printed reference ranges and what I should ask my doctor.',
    category: 'lab',
    hint: 'CBC, metabolic, lipid & organ panels',
  },
  {
    id: 'cbc-results',
    title: 'Explain my CBC results.',
    prompt:
      'Explain each component of my Complete Blood Count (hemoglobin, WBC, RBC, platelets, MCV) based on the uploaded report and whether each value falls inside the report reference range.',
    category: 'lab',
    hint: 'Red cells, white cells & platelets',
  },
  {
    id: 'understand-xray',
    title: 'Help me understand my X-ray.',
    prompt:
      'Help me understand the visible structures and any notable findings in my uploaded X-ray image in plain language, clearly noting limitations and what a radiologist should confirm.',
    category: 'imaging',
    hint: 'Chest, bone & joint radiographs',
  },
  {
    id: 'summarize-report',
    title: 'Summarize my health report.',
    prompt:
      'Provide a clear, structured summary of my uploaded medical report, separating key observations, normal findings, and questions for my next appointment.',
    category: 'summary',
    hint: 'Plain-language clinical overview',
  },
  {
    id: 'abnormal-results',
    title: 'Explain abnormal test results.',
    prompt:
      'Focus specifically on the out-of-range or flagged values in my uploaded report, explain what each marker measures, and outline possible non-diagnostic reasons to discuss with my doctor.',
    category: 'lab',
    hint: 'Flagged high & low lab markers',
  },
];

export const DOCUMENT_CATEGORY_LABELS: Record<string, string> = {
  blood_test: 'Blood Test Report',
  cbc: 'CBC Report',
  lft: 'Liver Function (LFT)',
  kft: 'Kidney Function (KFT)',
  lipid_profile: 'Lipid Profile',
  thyroid: 'Thyroid Panel',
  diabetes: 'Diabetes / Glycemic',
  urine: 'Urine Analysis',
  xray: 'Medical X-Ray / Imaging',
  general_report: 'Health Report',
};

export const MODEL_STATUS_LABELS: Record<string, string> = {
  not_initialized: 'Not Initialized',
  initializing: 'Initializing',
  downloading: 'Downloading',
  loading: 'Loading',
  ready: 'Ready',
  generating: 'Generating Response',
  error: 'Error',
};
