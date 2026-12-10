import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ParsedPdfResult {
  text: string;
  pageCount: number;
}

interface PositionedTextItem {
  str: string;
  x: number;
  y: number;
}

function isTextItemWithTransform(
  item: unknown,
): item is { str: string; transform: number[] } {
  return (
    typeof item === 'object' &&
    item !== null &&
    'str' in item &&
    typeof (item as { str: unknown }).str === 'string' &&
    'transform' in item &&
    Array.isArray((item as { transform: unknown }).transform)
  );
}

function reconstructPageLines(items: PositionedTextItem[]): string {
  if (items.length === 0) return '';

  // Sort top-to-bottom (higher Y first in PDF coordinate space), then left-to-right
  const sorted = [...items].sort((a, b) => {
    const yDiff = b.y - a.y;
    if (Math.abs(yDiff) > 3.5) return yDiff;
    return a.x - b.x;
  });

  const rows: PositionedTextItem[][] = [];
  for (const item of sorted) {
    const lastRow = rows[rows.length - 1];
    if (!lastRow) {
      rows.push([item]);
      continue;
    }
    const rowY = lastRow[0].y;
    if (Math.abs(item.y - rowY) <= 3.5) {
      lastRow.push(item);
    } else {
      rows.push([item]);
    }
  }

  return rows
    .map((row) => {
      row.sort((a, b) => a.x - b.x);
      let line = '';
      let prevX: number | null = null;
      for (const piece of row) {
        const cleaned = piece.str.trim();
        if (!cleaned) continue;
        if (prevX !== null) {
          const gap = piece.x - prevX;
          line += gap > 18 ? '   ' : ' ';
        }
        line += cleaned;
        prevX = piece.x + cleaned.length * 4.2;
      }
      return line.trim();
    })
    .filter((line) => line.length > 0)
    .join('\n');
}

export async function parseMedicalPdf(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<ParsedPdfResult> {
  onProgress?.(10);
  const buffer = await file.arrayBuffer();
  onProgress?.(25);

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
  });

  const pdf = await loadingTask.promise;
  const pageCount = pdf.numPages;
  const pagesText: string[] = [];

  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();

    const positioned: PositionedTextItem[] = [];
    for (const rawItem of content.items) {
      if (!isTextItemWithTransform(rawItem)) continue;
      if (!rawItem.str.trim()) continue;
      positioned.push({
        str: rawItem.str,
        x: rawItem.transform[4] ?? 0,
        y: rawItem.transform[5] ?? 0,
      });
    }

    const pageLines = reconstructPageLines(positioned);
    if (pageLines.trim().length > 0) {
      pagesText.push(pageCount > 1 ? `--- Page ${pageNumber} ---\n${pageLines}` : pageLines);
    }

    const percent = 25 + Math.round((pageNumber / Math.max(pageCount, 1)) * 70);
    onProgress?.(percent);
  }

  await loadingTask.destroy();
  onProgress?.(100);

  return {
    text: pagesText.join('\n\n'),
    pageCount,
  };
}
