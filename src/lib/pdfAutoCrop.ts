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

    // 2. Lightweight ~1.0x JPEG preview (max 1100px wide) matching EXACT hiCanvas aspect ratio
    const prevWidth = Math.min(1100, Math.max(1, Math.round(hiCanvas.width / 2)));
    const prevHeight = Math.max(1, Math.round(hiCanvas.height * (prevWidth / hiCanvas.width)));
    const prevCanvas = document.createElement('canvas');
    prevCanvas.width = prevWidth;
    prevCanvas.height = prevHeight;
    const prevCtx = prevCanvas.getContext('2d');
    if (prevCtx) {
      prevCtx.fillStyle = '#ffffff';
      prevCtx.fillRect(0, 0, prevWidth, prevHeight);
      prevCtx.drawImage(hiCanvas, 0, 0, prevWidth, prevHeight);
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

interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const DARK_INK_LUMINANCE = 175; // Ignores light-blue/gray watermarks (typically > 210)
const STRIP_THICKNESS = 3;
const EXPAND_STEP_PX = 6;
const CLEAN_GUTTER_PX = 14;
const FINAL_MARGIN_PX = 10;

function hasDarkInk(
  data: Uint8ClampedArray,
  bufWidth: number,
  bufHeight: number,
  x: number,
  y: number,
  w: number,
  h: number
): boolean {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(bufWidth, Math.ceil(x + w));
  const y1 = Math.min(bufHeight, Math.ceil(y + h));

  for (let py = y0; py < y1; py++) {
    const rowOffset = py * bufWidth * 4;
    for (let px = x0; px < x1; px++) {
      const idx = rowOffset + px * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      if (lum < DARK_INK_LUMINANCE) return true;
    }
  }
  return false;
}

/**
 * Expands a crop box outward on the right, left, and bottom edges whenever dark
 * diagram ink touches a border (e.g. clipped `μ₂ = 1.5` labels or dimension arrows),
 * stopping once a clean white gutter (>= 14px) is reached. Never blindly expands
 * the top edge upward so question prose above the diagram is not pulled in.
 */
function expandCropToInkBounds(sourceCanvas: HTMLCanvasElement, initial: PixelRect): PixelRect {
  const cw = sourceCanvas.width;
  const ch = sourceCanvas.height;
  const ctx = sourceCanvas.getContext('2d');
  if (!ctx) return initial;

  const maxExpandX = Math.round(cw * 0.18);
  const maxExpandBottom = Math.round(ch * 0.08);

  // Read one single bounding buffer covering initial rect + max possible expansions
  const bufX = Math.max(0, Math.floor(initial.x - maxExpandX - FINAL_MARGIN_PX));
  const bufY = Math.max(0, Math.floor(initial.y - FINAL_MARGIN_PX));
  const bufX2 = Math.min(cw, Math.ceil(initial.x + initial.w + maxExpandX + FINAL_MARGIN_PX));
  const bufY2 = Math.min(ch, Math.ceil(initial.y + initial.h + maxExpandBottom + FINAL_MARGIN_PX));
  const bufW = Math.max(1, bufX2 - bufX);
  const bufH = Math.max(1, bufY2 - bufY);

  let imgData: ImageData;
  try {
    imgData = ctx.getImageData(bufX, bufY, bufW, bufH);
  } catch {
    return initial;
  }
  const data = imgData.data;

  // Work in buffer-local coordinates
  let left = Math.max(0, Math.floor(initial.x) - bufX);
  let top = Math.max(0, Math.floor(initial.y) - bufY);
  let right = Math.min(bufW, Math.ceil(initial.x + initial.w) - bufX);
  let bottom = Math.min(bufH, Math.ceil(initial.y + initial.h) - bufY);

  // 1. Expand RIGHT edge if dark ink touches right 3px strip
  if (hasDarkInk(data, bufW, bufH, right - STRIP_THICKNESS, top, STRIP_THICKNESS, bottom - top)) {
    const limitRight = Math.min(bufW, right + maxExpandX);
    let cleanStreak = 0;
    while (right < limitRight) {
      const nextRight = Math.min(limitRight, right + EXPAND_STEP_PX);
      const stripHasInk = hasDarkInk(data, bufW, bufH, right, top, nextRight - right, bottom - top);
      right = nextRight;
      if (!stripHasInk) {
        cleanStreak += EXPAND_STEP_PX;
        if (cleanStreak >= CLEAN_GUTTER_PX) {
          right = Math.max(left + 16, right - cleanStreak);
          break;
        }
      } else {
        cleanStreak = 0;
      }
    }
  }

  // 2. Expand LEFT edge if dark ink touches left 3px strip
  if (hasDarkInk(data, bufW, bufH, left, top, STRIP_THICKNESS, bottom - top)) {
    const limitLeft = Math.max(0, left - maxExpandX);
    let cleanStreak = 0;
    while (left > limitLeft) {
      const nextLeft = Math.max(limitLeft, left - EXPAND_STEP_PX);
      const stripHasInk = hasDarkInk(data, bufW, bufH, nextLeft, top, left - nextLeft, bottom - top);
      left = nextLeft;
      if (!stripHasInk) {
        cleanStreak += EXPAND_STEP_PX;
        if (cleanStreak >= CLEAN_GUTTER_PX) {
          left = Math.min(right - 16, left + cleanStreak);
          break;
        }
      } else {
        cleanStreak = 0;
      }
    }
  }

  // 3. Expand BOTTOM edge if dark ink touches bottom 3px strip
  if (hasDarkInk(data, bufW, bufH, left, bottom - STRIP_THICKNESS, right - left, STRIP_THICKNESS)) {
    const limitBottom = Math.min(bufH, bottom + maxExpandBottom);
    let cleanStreak = 0;
    while (bottom < limitBottom) {
      const nextBottom = Math.min(limitBottom, bottom + EXPAND_STEP_PX);
      const stripHasInk = hasDarkInk(data, bufW, bufH, left, bottom, right - left, nextBottom - bottom);
      bottom = nextBottom;
      if (!stripHasInk) {
        cleanStreak += EXPAND_STEP_PX;
        if (cleanStreak >= CLEAN_GUTTER_PX) {
          bottom = Math.max(top + 16, bottom - cleanStreak);
          break;
        }
      } else {
        cleanStreak = 0;
      }
    }
  }

  // 4. Trim stray full-width printed prose line at the very top ONLY when clearly separated
  //    by a horizontal blank gutter (>= 14px) above the actual diagram graphic.
  const boxH = bottom - top;
  const boxW = right - left;
  if (boxH > 90 && boxW > 180) {
    const scanLimitY = top + Math.min(54, Math.floor(boxH * 0.3));
    let firstInkY = -1;
    for (let py = top; py < scanLimitY; py++) {
      if (hasDarkInk(data, bufW, bufH, left, py, boxW, 1)) {
        firstInkY = py;
        break;
      }
    }
    if (firstInkY !== -1) {
      // Find end of that top ink band and measure its horizontal ink span
      let bandEndY = firstInkY;
      let minInkX = right;
      let maxInkX = left;
      let gapRows = 0;
      for (let py = firstInkY; py < scanLimitY + 18 && py < bottom - 24; py++) {
        let rowHasInk = false;
        const rowOffset = py * bufW * 4;
        for (let px = left; px < right; px++) {
          const idx = rowOffset + px * 4;
          const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
          if (lum < DARK_INK_LUMINANCE) {
            rowHasInk = true;
            if (px < minInkX) minInkX = px;
            if (px > maxInkX) maxInkX = px;
          }
        }
        if (rowHasInk) {
          bandEndY = py;
          gapRows = 0;
        } else {
          gapRows++;
          if (gapRows >= 14) {
            const bandHeight = bandEndY - firstInkY;
            const bandSpanRatio = (maxInkX - minInkX) / Math.max(1, boxW);
            if (bandHeight >= 8 && bandHeight <= 44 && bandSpanRatio >= 0.62) {
              // Ensure actual graphic ink exists below the gutter
              if (hasDarkInk(data, bufW, bufH, left, py, boxW, bottom - py)) {
                top = py;
              }
            }
            break;
          }
        }
      }
    }
  }

  // 5. Apply final 10px clean white breathing margin (keep top conservative)
  const finalLeft = Math.max(0, bufX + left - FINAL_MARGIN_PX);
  const finalTop = Math.max(0, bufY + top - Math.min(6, FINAL_MARGIN_PX));
  const finalRight = Math.min(cw, bufX + right + FINAL_MARGIN_PX);
  const finalBottom = Math.min(ch, bufY + bottom + FINAL_MARGIN_PX);

  return {
    x: finalLeft,
    y: finalTop,
    w: Math.max(16, finalRight - finalLeft),
    h: Math.max(16, finalBottom - finalTop),
  };
}

function isCanvasNearlyBlank(canvas: HTMLCanvasElement): boolean {
  const ctx = canvas.getContext('2d');
  if (!ctx || canvas.width < 4 || canvas.height < 4) return true;
  try {
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const totalPixels = width * height;
    const step = Math.max(1, Math.floor(totalPixels / 4000));
    let nonWhite = 0;
    let sampled = 0;
    for (let p = 0; p < totalPixels; p += step) {
      const idx = p * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      sampled++;
      if (lum < 235) nonWhite++;
    }
    return sampled === 0 || nonWhite < 4;
  } catch {
    return false;
  }
}

/**
 * Crops a normalized [ymin, xmin, ymax, xmax] (0..1000) box from a rendered page canvas,
 * using 2.0% H / 1.5% V padding plus optional ink-aware auto-expansion on left/right/bottom
 * so labels like `μ₂ = 1.5` and dimension arrows are never clipped.
 */
export function cropNormalizedBox(
  sourceCanvas: HTMLCanvasElement,
  box2d: [number, number, number, number],
  opts: {
    maxBytes: number;
    maxWidth: number;
    paddingRatioX?: number;
    paddingRatioY?: number;
    inkExpand?: boolean;
  }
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
  const padX = Math.round(cw * (opts.paddingRatioX ?? 0.02));
  const padY = Math.round(ch * (opts.paddingRatioY ?? 0.015));

  const rawX = Math.max(0, Math.floor((Math.max(0, xmin) / 1000) * cw) - padX);
  const rawY = Math.max(0, Math.floor((Math.max(0, ymin) / 1000) * ch) - padY);
  const rawEx = Math.min(cw, Math.ceil((Math.min(1000, xmax) / 1000) * cw) + padX);
  const rawEy = Math.min(ch, Math.ceil((Math.min(1000, ymax) / 1000) * ch) + padY);

  let rect: PixelRect = {
    x: rawX,
    y: rawY,
    w: rawEx - rawX,
    h: rawEy - rawY,
  };
  if (rect.w < 16 || rect.h < 16) return null;

  if (opts.inkExpand) {
    rect = expandCropToInkBounds(sourceCanvas, rect);
  }

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = Math.round(rect.w);
  cropCanvas.height = Math.round(rect.h);
  const ctx = cropCanvas.getContext('2d');
  if (!ctx) return null;

  // Pure white background so transparent/gray PDF pixels look crisp
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cropCanvas.width, cropCanvas.height);
  ctx.drawImage(
    sourceCanvas,
    rect.x,
    rect.y,
    rect.w,
    rect.h,
    0,
    0,
    cropCanvas.width,
    cropCanvas.height
  );

  // Skip empty/pure-white crops so failed option crops never overwrite extracted text
  if (isCanvasNearlyBlank(cropCanvas)) {
    return null;
  }

  const compressed = compressCanvasToDataUrl(cropCanvas, opts.maxBytes, opts.maxWidth);
  return compressed.dataUrl;
}

function getCanvasForBox(
  canvasByPage: Map<number, HTMLCanvasElement>,
  box?: DiagramBox | null,
  label?: string
): HTMLCanvasElement | null {
  if (!box || typeof box.page !== 'number' || !Number.isFinite(box.page)) return null;
  const pageNum = Math.round(box.page);
  const canvas = canvasByPage.get(pageNum) || null;
  if (!canvas) {
    console.warn(
      `[pdfAutoCrop] Skipping ${label || 'diagram'}: page ${pageNum} is out of bounds (1–${canvasByPage.size}).`
    );
    return null;
  }
  return canvas;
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
  const canvasByPage = new Map<number, HTMLCanvasElement>();
  renderedCanvases.forEach((canvas, idx) => {
    canvasByPage.set(idx + 1, canvas);
  });

  let croppedStemCount = 0;
  let croppedOptionCount = 0;

  const updated = questions.map((q) => {
    let imageUrl = q.imageUrl;
    let hasImage = q.hasImage;
    const optionImages: Partial<Record<OptionId, string>> = { ...(q.optionImages || {}) };

    // 1. Stem diagram / reaction scheme (ink-aware expansion on right/left/bottom)
    if (q.diagramBox && !imageUrl) {
      const canvas = getCanvasForBox(canvasByPage, q.diagramBox, `${q.id} stem`);
      if (canvas) {
        const cropped = cropNormalizedBox(canvas, q.diagramBox.box_2d, {
          maxBytes: STEM_MAX_BYTES,
          maxWidth: STEM_MAX_WIDTH,
          paddingRatioX: 0.02,
          paddingRatioY: 0.015,
          inkExpand: true,
        });
        if (cropped) {
          imageUrl = cropped;
          hasImage = true;
          croppedStemCount++;
        }
      }
    }

    // 2. Option A/B/C/D chemical structures / visual options (tight padding so neighbors don't merge)
    if (q.optionDiagramBoxes) {
      for (const optId of VALID_OPTION_IDS) {
        const optBox = q.optionDiagramBoxes[optId];
        if (!optBox || optionImages[optId]) continue;
        const canvas = getCanvasForBox(canvasByPage, optBox, `${q.id} opt ${optId}`);
        if (!canvas) continue;
        const cropped = cropNormalizedBox(canvas, optBox.box_2d, {
          maxBytes: OPTION_MAX_BYTES,
          maxWidth: OPTION_MAX_WIDTH,
          paddingRatioX: 0.012,
          paddingRatioY: 0.012,
          inkExpand: false,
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
