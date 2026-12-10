export type ModelLifecycleStatus =
  | 'not_initialized'
  | 'initializing'
  | 'downloading'
  | 'loading'
  | 'ready'
  | 'generating'
  | 'error';

export type ModelSourceType =
  | 'medgemma_hf'
  | 'medgemma_local_file'
  | 'gemma4_e2b_preset'
  | 'custom_url';

export interface ModelPresetConfig {
  id: ModelSourceType;
  label: string;
  shortLabel: string;
  modelUri: string;
  requiresToken: boolean;
  estimatedMemoryGb: string;
  multimodalExpected: boolean;
  description: string;
  licenseUrl?: string;
}

export interface WebGpuDiagnostics {
  checked: boolean;
  supported: boolean;
  adapterName: string | null;
  vendor: string | null;
  architecture: string | null;
  maxBufferSizeMb: number | null;
  deviceMemoryGb: number | null;
  hardwareConcurrency: number | null;
  wasmSimdSupported: boolean;
  issues: string[];
}

export interface ModelProgressInfo {
  percent: number;
  loadedBytes: number;
  totalBytes: number | null;
  stageMessage: string;
}

export interface ModelRuntimeInfo {
  sourceType: ModelSourceType;
  displayName: string;
  resolvedFileName: string | null;
  resolvedUrl: string | null;
  backendLabel: string;
  visionSupported: boolean;
  maxNumTokens: number;
  maxNumImages: number;
  executionMode: 'local_webgpu';
  loadedAt: number | null;
  loadedFromCache: boolean;
  cacheKey: string | null;
  cachedSizeBytes: number | null;
}

export type DocumentKind = 'pdf' | 'image';

export type ClinicalDocumentCategory =
  | 'blood_test'
  | 'cbc'
  | 'lft'
  | 'kft'
  | 'lipid_profile'
  | 'thyroid'
  | 'diabetes'
  | 'urine'
  | 'xray'
  | 'general_report';

export type LabValueStatus = 'normal' | 'high' | 'low' | 'borderline' | 'unknown';

export interface LabFinding {
  id: string;
  testName: string;
  value: string;
  numericValue: number | null;
  unit: string;
  referenceRange: string;
  status: LabValueStatus;
  rawLine?: string;
}

export interface StructuredReportAnalysis {
  summary: string;
  importantFindings: string[];
  abnormalValues: LabFinding[];
  normalValues: LabFinding[];
  allFindings: LabFinding[];
  possibleImplications: string[];
  doctorQuestions: string[];
  limitations: string[];
  hasPrintedReferenceRanges: boolean;
  extractedAt: number;
}

export type XrayAnnotationSeverity = 'urgent' | 'moderate' | 'attention' | 'normal_landmark';

export type XrayAnnotationSource = 'ai' | 'user';

export interface XrayAnnotation {
  id: string;
  /** Horizontal center in normalized 0..100 image coordinates */
  x: number;
  /** Vertical center in normalized 0..100 image coordinates */
  y: number;
  /** Circle radius as percentage of image width (3..35) */
  radius: number;
  shape: 'circle' | 'pin';
  title: string;
  finding: string;
  clinicalNote: string;
  severity: XrayAnnotationSeverity;
  source: XrayAnnotationSource;
  createdAt: number;
  visible?: boolean;
}

export interface XrayStudioSummary {
  modality: string;
  overallImpression: string;
  limitations: string;
  analyzedAt: number;
  modelName: string;
}

export interface UploadedMedicalDocument {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: DocumentKind;
  category: ClinicalDocumentCategory;
  uploadedAt: number;
  previewUrl: string | null;
  imageBytes: Uint8Array | null;
  imageWidth: number | null;
  imageHeight: number | null;
  extractedText: string;
  pageCount: number | null;
  parseProgress: number;
  parseStatus: 'processing' | 'ready' | 'error';
  parseError: string | null;
  analysis: StructuredReportAnalysis;
  xrayAnnotations?: XrayAnnotation[];
  xrayStudioSummary?: XrayStudioSummary | null;
}

export type ChatRole = 'user' | 'assistant';

export interface ChatMessageAttachment {
  documentId: string;
  name: string;
  kind: DocumentKind;
  category: ClinicalDocumentCategory;
  previewUrl: string | null;
}

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: number;
  attachments: ChatMessageAttachment[];
  isStreaming?: boolean;
  error?: string | null;
  finishReason?: 'stop' | 'max_tokens' | 'appended' | 'cancelled' | 'error';
  usedVision?: boolean;
  modelName?: string;
}

export interface ConversationThread {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  documentIds: string[];
  messages: ChatMessage[];
}

export interface SuggestedPromptItem {
  id: string;
  title: string;
  prompt: string;
  category: 'lab' | 'imaging' | 'summary';
  hint: string;
}
