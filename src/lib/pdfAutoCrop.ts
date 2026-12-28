'use client';

import { DiagramBox, OptionId, Question } from './types';
import { compressCanvasToDataUrl } from './imageCompress';

export interface RenderedPagePreview {
  page: number; // 1-based
  data: string; // raw base64 (without data: prefix)
  mimeType: string;
}

export interface RenderedPdfResult {
  canvases: HTMLCanvasElement[]; // 1-based page N lives at index N - 1 (rendered at 2.0x)
  previewImages: RenderedPagePreview[]; // lightweight 1.0x JPEGs for Gemini page-batch parsing
  numPages: number;
}

const STEM_MAX_BYTES = 35 * 1024;
const STEM_MAX_WIDTH = 720;
const OPTION_MAX_BYTES = 18 * 1024;
const OPTION_MAX_WIDTH = 380;

const VALID_OPTION_IDS: OptionId[] = ['A', 'B', 'C', 'D'];

let workerInitialized = false;

/**
 * Reliably loads pdfjs-dist in Next.js 16 + Turbopack client bundles.
 * Uses import.meta.url resolution first, falling back to /pdf.worker.min.mjs in public/.
 */
export async function loadPdfJs() {
  const pdfjsLib = await import('pdfjs-dist');
  if (!workerInitialized) {
    try {
      const resolvedUrl = new URL(
        'pdfjs-dist/build/pdf.worker.min.mjs',
        import.meta.url
      ).toString();
      // In Next.js/Turbopack some paths resolve to virtual/opaque URLs — prefer public worker if not http/blob
      if (resolvedUrl.startsWith('http') || resolvedUrl.startsWith('blob:') || resolvedUrl.startsWith('/_next/')) {
        pdfjsLib.GlobalWorkerOptions.workerSrc = resolvedUrl;
      } else {
        pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
      }
    } catch {
      pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
    }
    workerInitialized = true;
  }
  return pdfjsLib;
}

/**
 * Renders every page of a PDF onto offscreen canvases at scale 2.0 (for crisp chemical bonds
 * & subscripts) and creates lightweight 1.0x JPEG previews for Gemini page-batch parsing.
 */
export async function renderPdfPages(
  file: File,
  onProgress?: (page: number, total: number) => void
): Promise<RenderedPdfResult> {
  const pdfjsLib = await loadPdfJs();
  const data = await file.arrayBuffer();

  let doc;
  try {
    doc = await pdfjsLib.getDocument({ data }).promise;
  } catch {
    // Fallback to public worker if bundled worker failed to load
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
    doc = await pdfjsLib.getDocument({ data }).promise;
  }

  const numPages = doc.numPages;
  const canvases: HTMLCanvasElement[] = [];
  const previewImages: RenderedPagePreview[] = [];

  for (let pageNum = 1; pageNum <= numPages; pageNum++) {
    onProgress?.(pageNum, numPages);
    const page = await doc.getPage(pageNum);

    // 1. High-resolution 2.0x offscreen canvas for crisp diagram & bond cropping
    const hiViewport = page.getViewport({ scale: 2.0 });
    const hiCanvas = document.createElement('canvas');
    hiCanvas.width = Math.floor(hiViewport.width);
    hiCanvas.height = Math.floor(hiViewport.height);
    const hiCtx = hiCanvas.getContext('2d');
    if (!hiCtx) throw new Error('Canvas 2D context unavailable.');
    hiCtx.fillStyle = '#ffffff';
    hiCtx.fillRect(0, 0, hiCanvas.width, hiCanvas.height);

    await page.render({
      canvasContext: hiCtx,
      viewport: hiViewport,
      canvas: hiCanvas,
    }).promise;
    canvases.push(hiCanvas);

    // 2. Lightweight ~1.0x JPEG preview (max 1100px wide) for Gemini bounding-box accuracy
    const targetScale = Math.min(1.1, 1100 / Math.max(1, hiViewport.width / 2));
    const prevViewport = page.getViewport({ scale: targetScale });
    const prevCanvas = document.createElement('canvas');
    prevCanvas.width = Math.floor(prevViewport.width);
    prevCanvas.height = Math.floor(prevViewport.height);
    const prevCtx = prevCanvas.getContext('2d');
    if (prevCtx) {
      prevCtx.fillStyle = '#ffffff';
      prevCtx.fillRect(0, 0, prevCanvas.width, prevCanvas.height);
      prevCtx.drawImage(hiCanvas, 0, 0, prevCanvas.width, prevCanvas.height);
      const dataUrl = prevCanvas.toDataURL('image/jpeg', 0.78);
      const commaIdx = dataUrl.indexOf(',');
      previewImages.push({
        page: pageNum,
        data: commaIdx !== -1 ? dataUrl.slice(commaIdx + 1) : dataUrl,
        mimeType: 'image/jpeg',
      });
    }
  }

  await doc.cleanup?.();
  return { canvases, previewImages, numPages };
}

/**
 * Crops a normalized [ymin, xmin, ymax, xmax] (0..1000) box from a rendered page canvas,
 * adding 1.2% safety padding clamped to bounds, painting a crisp white background,
 * and compressing to WebP (JPEG fallback) within maxBytes & maxWidth.
 */
export function cropNormalizedBox(
  sourceCanvas: HTMLCanvasElement,
  box2d: [number, number, number, number],
  opts: { maxBytes: number; maxWidth: number; paddingRatio?: number }
): string | null {
  const [ymin, xmin, ymax, xmax] = box2d;
  if (
    ![ymin, xmin, ymax, xmax].every((n) => typeof n === 'number' && Number.isFinite(n)) ||
    ymax <= ymin ||
    xmax <= xmin
  ) {
    return null;
  }

  const cw = sourceCanvas.width;
  const ch = sourceCanvas.height;
  const padRatio = opts.paddingRatio ?? 0.012; // 1.2% safety padding for -CH3, -OH, Br labels
  const padX = Math.round(cw * padRatio);
  const padY = Math.round(ch * padRatio);

  const sx = Math.max(0, Math.floor((Math.max(0, xmin) / 1000) * cw) - padX);
  const sy = Math.max(0, Math.floor((Math.max(0, ymin) / 1000) * ch) - padY);
  const ex = Math.min(cw, Math.ceil((Math.min(1000, xmax) / 1000) * cw) + padX);
  const ey = Math.min(ch, Math.ceil((Math.min(1000, ymax) / 1000) * ch) + padY);

  const sw = ex - sx;
  const sh = ey - sy;
  if (sw < 16 || sh < 16) return null;

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = sw;
  cropCanvas.height = sh;
  const ctx = cropCanvas.getContext('2d');
  if (!ctx) return null;

  // Pure white background so transparent/gray PDF pixels look crisp
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, sw, sh);
  ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

  const compressed = compressCanvasToDataUrl(cropCanvas, opts.maxBytes, opts.maxWidth);
  return compressed.dataUrl;
}

function getCanvasForBox(
  canvases: HTMLCanvasElement[],
  box?: DiagramBox | null
): HTMLCanvasElement | null {
  if (!box || typeof box.page !== 'number') return null;
  const idx = Math.round(box.page) - 1;
  if (idx < 0 || idx >= canvases.length) return null;
  return canvases[idx] || null;
}

export interface AutoCropStats {
  questions: Question[];
  croppedStemCount: number;
  croppedOptionCount: number;
}

/**
 * Automatically crops stem diagrams (<= 35 KB, 720px max) and option chemical
 * structures/diagrams (<= 18 KB, 380px max) directly from rendered PDF canvases.
 */
export function autoCropQuestionsFromPdf(
  questions: Question[],
  renderedCanvases: HTMLCanvasElement[]
): AutoCropStats {
  let croppedStemCount = 0;
  let croppedOptionCount = 0;

  const updated = questions.map((q) => {
    let imageUrl = q.imageUrl;
    let hasImage = q.hasImage;
    const optionImages: Partial<Record<OptionId, string>> = { ...(q.optionImages || {}) };

    // 1. Stem diagram / reaction scheme
    if (q.diagramBox && !imageUrl) {
      const canvas = getCanvasForBox(renderedCanvases, q.diagramBox);
      if (canvas) {
        const cropped = cropNormalizedBox(canvas, q.diagramBox.box_2d, {
          maxBytes: STEM_MAX_BYTES,
          maxWidth: STEM_MAX_WIDTH,
          paddingRatio: 0.012,
        });
        if (cropped) {
          imageUrl = cropped;
          hasImage = true;
          croppedStemCount++;
        }
      }
    }

    // 2. Option A/B/C/D chemical structures / visual options
    if (q.optionDiagramBoxes) {
      for (const optId of VALID_OPTION_IDS) {
        const optBox = q.optionDiagramBoxes[optId];
        if (!optBox || optionImages[optId]) continue;
        const canvas = getCanvasForBox(renderedCanvases, optBox);
        if (!canvas) continue;
        const cropped = cropNormalizedBox(canvas, optBox.box_2d, {
          maxBytes: OPTION_MAX_BYTES,
          maxWidth: OPTION_MAX_WIDTH,
          paddingRatio: 0.012,
        });
        if (cropped) {
          optionImages[optId] = cropped;
          croppedOptionCount++;
        }
      }
    }

    return {
      ...q,
      hasImage,
      imageUrl,
      optionImages: Object.keys(optionImages).length > 0 ? optionImages : undefined,
    };
  });

  return { questions: updated, croppedStemCount, croppedOptionCount };
}
