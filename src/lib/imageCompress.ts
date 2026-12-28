/**
 * Pure client-side image compression utilities (no native server dependencies).
 * Compresses cropped PDF diagrams (<= 45 KB) and institute logos (<= 40 KB)
 * so they fit comfortably inside Firestore's 1 MB document limit.
 */

export function estimateDataUrlBytes(dataUrl: string): number {
  return dataUrl.length;
}

function encodeCanvas(
  canvas: HTMLCanvasElement,
  mimeType: 'image/webp' | 'image/jpeg',
  quality: number
): string {
  try {
    const out = canvas.toDataURL(mimeType, quality);
    // Older Safari may fall back silently to PNG when WebP isn't supported
    if (mimeType === 'image/webp' && !out.startsWith('data:image/webp')) {
      return canvas.toDataURL('image/jpeg', quality);
    }
    return out;
  } catch {
    return canvas.toDataURL('image/jpeg', quality);
  }
}

export interface CompressResult {
  dataUrl: string;
  sizeBytes: number;
  width: number;
  height: number;
  mimeType: string;
}

/**
 * Compresses a source HTMLCanvasElement to stay under maxBytes (default 45 KB).
 * Progressively lowers quality, then downscales dimensions if still too large.
 */
export function compressCanvasToDataUrl(
  sourceCanvas: HTMLCanvasElement,
  maxBytes = 45 * 1024,
  preferredMaxWidth = 960
): CompressResult {
  const workCanvas = document.createElement('canvas');
  const ctx = workCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context for compression.');
  }

  let width = sourceCanvas.width;
  let height = sourceCanvas.height;

  if (width > preferredMaxWidth) {
    const ratio = preferredMaxWidth / width;
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);
  }

  let bestUrl = '';

  for (let scaleStep = 0; scaleStep < 5; scaleStep++) {
    workCanvas.width = Math.max(80, width);
    workCanvas.height = Math.max(60, height);
    // Fill white background so transparent PDFs/PNGs look crisp in JPEG/WebP
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, workCanvas.width, workCanvas.height);
    ctx.drawImage(sourceCanvas, 0, 0, workCanvas.width, workCanvas.height);

    for (const quality of [0.82, 0.7, 0.58, 0.46, 0.36]) {
      const candidate = encodeCanvas(workCanvas, 'image/webp', quality);
      bestUrl = candidate;
      if (candidate.length <= maxBytes) {
        return {
          dataUrl: candidate,
          sizeBytes: candidate.length,
          width: workCanvas.width,
          height: workCanvas.height,
          mimeType: candidate.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg',
        };
      }
    }

    // Try JPEG too if WebP exceeded limit
    for (const quality of [0.65, 0.5, 0.38]) {
      const candidate = encodeCanvas(workCanvas, 'image/jpeg', quality);
      if (candidate.length < bestUrl.length) bestUrl = candidate;
      if (candidate.length <= maxBytes) {
        return {
          dataUrl: candidate,
          sizeBytes: candidate.length,
          width: workCanvas.width,
          height: workCanvas.height,
          mimeType: 'image/jpeg',
        };
      }
    }

    // Downscale further for next pass
    width = Math.round(width * 0.75);
    height = Math.round(height * 0.75);
  }

  return {
    dataUrl: bestUrl,
    sizeBytes: bestUrl.length,
    width: workCanvas.width,
    height: workCanvas.height,
    mimeType: bestUrl.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg',
  };
}

/**
 * Compresses an uploaded image File (e.g. institute logo) strictly in the browser
 * to a data URL under maxBytes (default 40 KB).
 */
export async function compressImageFile(
  file: File,
  maxBytes = 40 * 1024,
  maxDimension = 320
): Promise<CompressResult> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    return compressCanvasToDataUrl(canvas, maxBytes, maxDimension);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
