import { z } from 'zod';
import { APP_CONFIG } from '@/src/config/appConfig';
import { processMedicalImage } from '@/src/services/document/imageProcessor';
import { parseMedicalPdf } from '@/src/services/document/pdfParser';
import {
  classifyMedicalDocument,
  extractStructuredReport,
} from '@/src/services/document/reportExtractor';
import type { DocumentKind, UploadedMedicalDocument } from '@/src/types/medical';
import { createId, formatBytes } from '@/src/utils/format';

const ALLOWED_MIME_TYPES = new Set<string>([
  ...APP_CONFIG.supportedDocumentMimeTypes,
  ...APP_CONFIG.supportedImageMimeTypes,
]);

const ALLOWED_EXTENSIONS = /\.(pdf|jpe?g|png|webp)$/i;

const uploadedFileSchema = z.object({
  name: z.string().min(1, 'File must have a valid filename.'),
  size: z
    .number()
    .positive('File is empty.')
    .max(
      APP_CONFIG.maxFileSizeBytes,
      `File exceeds maximum size of ${formatBytes(APP_CONFIG.maxFileSizeBytes)}.`,
    ),
  type: z.string(),
});

export function validateMedicalFile(file: File): { ok: true; kind: DocumentKind } | { ok: false; error: string } {
  const parsed = uploadedFileSchema.safeParse({
    name: file.name,
    size: file.size,
    type: file.type,
  });

  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid file.' };
  }

  const hasValidMime = ALLOWED_MIME_TYPES.has(file.type.toLowerCase());
  const hasValidExt = ALLOWED_EXTENSIONS.test(file.name);

  if (!hasValidMime && !hasValidExt) {
    return {
      ok: false,
      error: 'Unsupported file type. Upload PDF, JPG, JPEG, PNG, or WebP files only.',
    };
  }

  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  return { ok: true, kind: isPdf ? 'pdf' : 'image' };
}

export async function processUploadedMedicalFile(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<UploadedMedicalDocument> {
  const validation = validateMedicalFile(file);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const id = createId('doc');
  const { kind } = validation;

  if (kind === 'pdf') {
    const parsedPdf = await parseMedicalPdf(file, onProgress);
    const category = classifyMedicalDocument(file.name, parsedPdf.text, 'pdf');
    const analysis = extractStructuredReport({
      fileName: file.name,
      extractedText: parsedPdf.text,
      kind: 'pdf',
      category,
      pageCount: parsedPdf.pageCount,
    });

    return {
      id,
      name: file.name,
      mimeType: file.type || 'application/pdf',
      sizeBytes: file.size,
      kind: 'pdf',
      category,
      uploadedAt: Date.now(),
      previewUrl: null,
      imageBytes: null,
      imageWidth: null,
      imageHeight: null,
      extractedText: parsedPdf.text,
      pageCount: parsedPdf.pageCount,
      parseProgress: 100,
      parseStatus: 'ready',
      parseError: null,
      analysis,
    };
  }

  const processedImage = await processMedicalImage(file, onProgress);
  const category = classifyMedicalDocument(file.name, '', 'image');
  const analysis = extractStructuredReport({
    fileName: file.name,
    extractedText: '',
    kind: 'image',
    category,
    pageCount: null,
  });

  return {
    id,
    name: file.name,
    mimeType: processedImage.normalizedMimeType,
    sizeBytes: file.size,
    kind: 'image',
    category,
    uploadedAt: Date.now(),
    previewUrl: processedImage.previewUrl,
    imageBytes: processedImage.imageBytes,
    imageWidth: processedImage.width,
    imageHeight: processedImage.height,
    extractedText: '',
    pageCount: null,
    parseProgress: 100,
    parseStatus: 'ready',
    parseError: null,
    analysis,
  };
}
