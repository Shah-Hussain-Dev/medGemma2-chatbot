export interface ProcessedMedicalImage {
  previewUrl: string;
  imageBytes: Uint8Array;
  width: number;
  height: number;
  normalizedMimeType: string;
}

const MAX_IMAGE_DIMENSION = 1536;

function loadImageElement(objectUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode uploaded image file.'));
    img.src = objectUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Failed to normalize image bytes for local vision input.'));
        }
      },
      mimeType,
      quality,
    );
  });
}

export async function processMedicalImage(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<ProcessedMedicalImage> {
  onProgress?.(15);
  const previewUrl = URL.createObjectURL(file);

  try {
    const img = await loadImageElement(previewUrl);
    onProgress?.(45);

    const naturalWidth = img.naturalWidth || img.width;
    const naturalHeight = img.naturalHeight || img.height;

    const needsResize =
      naturalWidth > MAX_IMAGE_DIMENSION || naturalHeight > MAX_IMAGE_DIMENSION;
    const needsFormatConversion = file.type === 'image/webp';

    if (!needsResize && !needsFormatConversion) {
      const arrayBuffer = await file.arrayBuffer();
      onProgress?.(100);
      return {
        previewUrl,
        imageBytes: new Uint8Array(arrayBuffer),
        width: naturalWidth,
        height: naturalHeight,
        normalizedMimeType: file.type || 'image/png',
      };
    }

    const scale = needsResize
      ? Math.min(MAX_IMAGE_DIMENSION / naturalWidth, MAX_IMAGE_DIMENSION / naturalHeight)
      : 1;
    const targetWidth = Math.max(1, Math.round(naturalWidth * scale));
    const targetHeight = Math.max(1, Math.round(naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');

    if (!ctx) {
      const fallbackBuffer = await file.arrayBuffer();
      onProgress?.(100);
      return {
        previewUrl,
        imageBytes: new Uint8Array(fallbackBuffer),
        width: naturalWidth,
        height: naturalHeight,
        normalizedMimeType: file.type || 'image/png',
      };
    }

    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
    onProgress?.(75);

    const targetMime = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    const normalizedBlob = await canvasToBlob(canvas, targetMime, 0.92);
    const normalizedBuffer = await normalizedBlob.arrayBuffer();
    onProgress?.(100);

    return {
      previewUrl,
      imageBytes: new Uint8Array(normalizedBuffer),
      width: targetWidth,
      height: targetHeight,
      normalizedMimeType: targetMime,
    };
  } catch (err) {
    URL.revokeObjectURL(previewUrl);
    throw err;
  }
}
