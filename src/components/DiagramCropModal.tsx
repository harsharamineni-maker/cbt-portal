'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  X,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Crop,
  Trash2,
  Loader2,
  AlertCircle,
  Check,
  ImageIcon,
} from 'lucide-react';
import { DiagramBox, OptionId, Question } from '@/lib/types';
import { compressCanvasToDataUrl } from '@/lib/imageCompress';
import { loadPdfJs } from '@/lib/pdfAutoCrop';
import { InlineMath } from 'react-katex';

interface DiagramCropModalProps {
  isOpen: boolean;
  pdfFile: File | null;
  question: Question | null;
  targetOption?: OptionId | null; // null/undefined = question stem diagram
  initialBox?: DiagramBox | null;
  initialImageUrl?: string | null;
  onClose: () => void;
  onSave: (questionId: string, imageDataUrl: string | null, targetOption?: OptionId | null) => void;
}

interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type DragMode = 'none' | 'draw' | 'move' | 'resize';

interface PdfDocLike {
  numPages: number;
  getPage: (pageNumber: number) => Promise<{
    getViewport: (opts: { scale: number }) => { width: number; height: number };
    render: (opts: {
      canvasContext: CanvasRenderingContext2D;
      viewport: { width: number; height: number };
      canvas?: HTMLCanvasElement;
    }) => { promise: Promise<void>; cancel: () => void };
  }>;
  destroy?: () => Promise<void> | void;
}

export function DiagramCropModal({
  isOpen,
  pdfFile,
  question,
  targetOption = null,
  initialBox = null,
  initialImageUrl = null,
  onClose,
  onSave,
}: DiagramCropModalProps) {
  const isOptionMode = Boolean(targetOption);
  const maxBytes = isOptionMode ? 18 * 1024 : 35 * 1024;
  const maxWidth = isOptionMode ? 380 : 720;

  const [pdfDoc, setPdfDoc] = useState<PdfDocLike | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(initialBox?.page || 1);
  const [scale, setScale] = useState(1.5);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [renderingPage, setRenderingPage] = useState(false);
  const [error, setError] = useState('');

  // Crop rectangle in rendered canvas pixel space
  const [cropRect, setCropRect] = useState<CropRect | null>(null);
  const dragModeRef = useRef<DragMode>('none');
  const dragStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const initialRectRef = useRef<CropRect | null>(null);
  const appliedInitialBoxRef = useRef(false);

  const [previewUrl, setPreviewUrl] = useState<string | null>(
    initialImageUrl ?? (targetOption ? question?.optionImages?.[targetOption] ?? null : question?.imageUrl ?? null)
  );
  const [previewBytes, setPreviewBytes] = useState<number>(
    (initialImageUrl ?? (targetOption ? question?.optionImages?.[targetOption] : question?.imageUrl))?.length || 0
  );
  const [canvasDims, setCanvasDims] = useState<{ width: number; height: number }>({
    width: 1,
    height: 1,
  });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);

  const generateCropPreview = useCallback(
    (rect: CropRect) => {
      const canvas = canvasRef.current;
      if (!canvas || rect.w < 12 || rect.h < 12) return;

      const cropCanvas = document.createElement('canvas');
      cropCanvas.width = Math.round(rect.w);
      cropCanvas.height = Math.round(rect.h);
      const ctx = cropCanvas.getContext('2d');
      if (!ctx) return;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cropCanvas.width, cropCanvas.height);
      ctx.drawImage(canvas, rect.x, rect.y, rect.w, rect.h, 0, 0, cropCanvas.width, cropCanvas.height);

      const compressed = compressCanvasToDataUrl(cropCanvas, maxBytes, maxWidth);
      setPreviewUrl(compressed.dataUrl);
      setPreviewBytes(compressed.sizeBytes);
    },
    [maxBytes, maxWidth]
  );

  // Load PDF document client-side with reliable pdfjs-dist worker
  useEffect(() => {
    if (!isOpen || !pdfFile) return;

    let cancelled = false;
    let loadedDoc: PdfDocLike | null = null;

    async function load() {
      setLoadingDoc(true);
      setError('');
      try {
        const pdfjsLib = await loadPdfJs();
        const bytes = await pdfFile!.arrayBuffer();
        let doc: PdfDocLike;
        try {
          doc = (await pdfjsLib.getDocument({ data: bytes }).promise) as unknown as PdfDocLike;
        } catch {
          pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
          doc = (await pdfjsLib.getDocument({ data: bytes }).promise) as unknown as PdfDocLike;
        }

        if (cancelled) {
          await doc.destroy?.();
          return;
        }
        loadedDoc = doc;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        const startPage =
          initialBox?.page && initialBox.page >= 1 && initialBox.page <= doc.numPages
            ? Math.round(initialBox.page)
            : 1;
        setCurrentPage(startPage);
      } catch (err: unknown) {
        if (!cancelled) {
          setError(
            err instanceof Error ? `Failed to load PDF: ${err.message}` : 'Failed to load PDF.'
          );
        }
      } finally {
        if (!cancelled) setLoadingDoc(false);
      }
    }

    load();

    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
      loadedDoc?.destroy?.();
    };
  }, [isOpen, pdfFile, initialBox?.page]);

  // Render active page and pre-draw initialBox when landing on its page
  useEffect(() => {
    if (!isOpen || !pdfDoc || !canvasRef.current) return;

    let cancelled = false;

    async function renderPage() {
      if (!pdfDoc || !canvasRef.current) return;
      renderTaskRef.current?.cancel();
      setRenderingPage(true);
      setError('');

      try {
        const page = await pdfDoc.getPage(currentPage);
        if (cancelled || !canvasRef.current) return;

        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D context unavailable.');

        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        setCanvasDims({ width: canvas.width || 1, height: canvas.height || 1 });

        const task = page.render({ canvasContext: ctx, viewport, canvas });
        renderTaskRef.current = task;
        await task.promise;

        if (cancelled) return;

        // Pre-draw draggable/resizable box from Gemini box_2d once when on matching page
        if (
          initialBox &&
          !appliedInitialBoxRef.current &&
          Math.round(initialBox.page) === currentPage
        ) {
          appliedInitialBoxRef.current = true;
          const [ymin, xmin, ymax, xmax] = initialBox.box_2d;
          const padX = canvas.width * 0.012;
          const padY = canvas.height * 0.012;
          const x = Math.max(0, (xmin / 1000) * canvas.width - padX);
          const y = Math.max(0, (ymin / 1000) * canvas.height - padY);
          const ex = Math.min(canvas.width, (xmax / 1000) * canvas.width + padX);
          const ey = Math.min(canvas.height, (ymax / 1000) * canvas.height + padY);
          const rect = { x, y, w: Math.max(20, ex - x), h: Math.max(20, ey - y) };
          setCropRect(rect);
          generateCropPreview(rect);
        } else if (appliedInitialBoxRef.current) {
          setCropRect(null);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err);
          if (!msg.toLowerCase().includes('cancel')) {
            setError(`Could not render page ${currentPage}: ${msg}`);
          }
        }
      } finally {
        if (!cancelled) setRenderingPage(false);
      }
    }

    renderPage();

    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
    };
  }, [isOpen, pdfDoc, currentPage, scale, initialBox, generateCropPreview]);

  const getPointerPos = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: Math.max(0, Math.min(canvas.width, (e.clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(canvas.height, (e.clientY - rect.top) * scaleY)),
    };
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (renderingPage) return;
    const pos = getPointerPos(e);
    dragStartRef.current = pos;

    if (cropRect && cropRect.w >= 12 && cropRect.h >= 12) {
      const handleTol = 20;
      const nearRight = Math.abs(pos.x - (cropRect.x + cropRect.w)) <= handleTol;
      const nearBottom = Math.abs(pos.y - (cropRect.y + cropRect.h)) <= handleTol;
      const inside =
        pos.x >= cropRect.x &&
        pos.x <= cropRect.x + cropRect.w &&
        pos.y >= cropRect.y &&
        pos.y <= cropRect.y + cropRect.h;

      if (nearRight && nearBottom) {
        dragModeRef.current = 'resize';
        initialRectRef.current = { ...cropRect };
        return;
      }
      if (inside) {
        dragModeRef.current = 'move';
        initialRectRef.current = { ...cropRect };
        return;
      }
    }

    dragModeRef.current = 'draw';
    initialRectRef.current = null;
    setCropRect({ x: pos.x, y: pos.y, w: 0, h: 0 });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const mode = dragModeRef.current;
    if (mode === 'none') return;
    const pos = getPointerPos(e);
    const sx = dragStartRef.current.x;
    const sy = dragStartRef.current.y;
    const maxW = canvasDims.width;
    const maxH = canvasDims.height;

    if (mode === 'draw') {
      setCropRect({
        x: Math.min(sx, pos.x),
        y: Math.min(sy, pos.y),
        w: Math.abs(pos.x - sx),
        h: Math.abs(pos.y - sy),
      });
    } else if (mode === 'move' && initialRectRef.current) {
      const orig = initialRectRef.current;
      const nx = Math.max(0, Math.min(maxW - orig.w, orig.x + (pos.x - sx)));
      const ny = Math.max(0, Math.min(maxH - orig.h, orig.y + (pos.y - sy)));
      setCropRect({ x: nx, y: ny, w: orig.w, h: orig.h });
    } else if (mode === 'resize' && initialRectRef.current) {
      const orig = initialRectRef.current;
      const nw = Math.max(20, Math.min(maxW - orig.x, orig.w + (pos.x - sx)));
      const nh = Math.max(20, Math.min(maxH - orig.y, orig.h + (pos.y - sy)));
      setCropRect({ x: orig.x, y: orig.y, w: nw, h: nh });
    }
  };

  const handleMouseUp = () => {
    if (dragModeRef.current === 'none') return;
    dragModeRef.current = 'none';
    initialRectRef.current = null;
    if (cropRect && cropRect.w >= 12 && cropRect.h >= 12) {
      generateCropPreview(cropRect);
    }
  };

  const handleSave = () => {
    if (!question) return;
    onSave(question.id, previewUrl, targetOption);
    onClose();
  };

  const handleRemoveImage = () => {
    setPreviewUrl(null);
    setPreviewBytes(0);
    setCropRect(null);
  };

  if (!isOpen || !question) return null;

  const canvasWidth = canvasDims.width;
  const canvasHeight = canvasDims.height;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F1D3A]/60 backdrop-blur-xs flex items-center justify-center p-3 md:p-6"
      onClick={onClose}
    >
      <div
        className="inst-card rounded-2xl w-full max-w-6xl h-[90vh] flex flex-col overflow-hidden bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#0F1D3A] border-b-2 border-[#C89D46] text-white shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-white/10 border border-[#C89D46]/50 text-[#E6C77A] flex items-center justify-center">
              <Crop className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-semibold text-sm md:text-base">
                {targetOption
                  ? `Crop Option (${targetOption}) Structure — ${question.subject} Q${question.questionNumber}`
                  : `Crop Stem Diagram — ${question.subject} Q${question.questionNumber}`}
              </h2>
              <p className="text-[11px] text-white/70 font-mono">
                Drag inside to move · Drag corner to resize · Compressed &le;{' '}
                {Math.round(maxBytes / 1024)} KB
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-white/70 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            aria-label="Close diagram cropper"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
          {/* Left Panel */}
          <div className="w-full lg:w-80 shrink-0 border-b lg:border-b-0 lg:border-r border-[#E5DFD3] bg-[#FAF8F4] p-4 flex flex-col gap-4 overflow-y-auto">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1.5">
                {targetOption ? `Target: Option (${targetOption})` : 'Question Reference'}
              </p>
              <div className="bg-white border border-[#E5DFD3] rounded-xl p-3 text-xs text-slate-900 leading-relaxed max-h-36 overflow-y-auto">
                {question.segments && question.segments.length > 0 ? (
                  question.segments.map((seg, i) =>
                    seg.type === 'math' ? (
                      <InlineMath key={i} math={seg.content} />
                    ) : (
                      <span key={i} style={{ whiteSpace: 'pre-wrap' }}>
                        {seg.content}
                      </span>
                    )
                  )
                ) : question.isLatex && question.questionText ? (
                  <InlineMath math={question.questionText} />
                ) : (
                  <span style={{ whiteSpace: 'pre-wrap' }}>{question.questionText}</span>
                )}
              </div>
            </div>

            {!targetOption && question.imageDescription && (
              <div className="bg-[#FBF6EA] border border-[#C89D46]/40 rounded-xl p-3">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#B58A38] mb-1">
                  AI Diagram Hint
                </p>
                <p className="text-xs text-[#334155] leading-relaxed">
                  {question.imageDescription}
                </p>
              </div>
            )}

            <div className="flex-1 flex flex-col">
              <div className="flex items-center justify-between mb-1.5">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70]">
                  Cropped Preview
                </p>
                {previewUrl && (
                  <span
                    className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      previewBytes <= maxBytes
                        ? 'bg-emerald-50 text-[#15803D] border border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border border-amber-200'
                    }`}
                  >
                    {(previewBytes / 1024).toFixed(1)} KB
                  </span>
                )}
              </div>

              <div className="border-2 border-dashed border-[#E5DFD3] rounded-xl bg-white p-3 min-h-[150px] flex items-center justify-center">
                {previewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={previewUrl}
                    alt="Cropped preview"
                    className="max-w-full max-h-56 object-contain rounded bg-white"
                  />
                ) : (
                  <div className="text-center text-slate-400">
                    <ImageIcon className="w-8 h-8 mx-auto mb-1.5 opacity-50" />
                    <p className="text-xs text-slate-500">No image selected.</p>
                    <p className="text-[11px] mt-0.5 text-slate-400">Drag on the PDF page to crop.</p>
                  </div>
                )}
              </div>

              {previewUrl && (
                <button
                  type="button"
                  onClick={handleRemoveImage}
                  className="mt-2 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-[#BE123C] hover:bg-rose-50 border border-rose-200 rounded-lg py-1.5 px-3 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove Image
                </button>
              )}
            </div>

            <div className="pt-2 border-t border-[#E5DFD3] flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="inst-outline-btn flex-1 py-2.5 font-semibold text-xs rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="inst-navy-btn flex-1 py-2.5 font-semibold text-xs rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5 text-[#E6C77A]" />
                Save Image
              </button>
            </div>
          </div>

          {/* Right Panel: PDF Viewer */}
          <div className="flex-1 flex flex-col bg-[#ECE7DC] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-white border-b border-[#E5DFD3] text-[#0F1D3A] shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={currentPage <= 1 || renderingPage}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded-lg border border-[#E5DFD3] hover:bg-[#FAF8F4] disabled:opacity-40 cursor-pointer"
                  title="Previous page"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-mono text-[#0F1D3A]">
                  Page{' '}
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, numPages)}
                    value={currentPage}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      if (!isNaN(val) && val >= 1 && val <= numPages) setCurrentPage(val);
                    }}
                    className="w-12 text-center bg-[#FAF8F4] border border-[#E5DFD3] text-[#0F1D3A] font-semibold rounded px-1 py-0.5 mx-1 focus:outline-none focus:border-[#0F1D3A]"
                  />{' '}
                  / {numPages || '—'}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= numPages || renderingPage}
                  onClick={() => setCurrentPage((p) => Math.min(numPages, p + 1))}
                  className="p-1.5 rounded-lg border border-[#E5DFD3] hover:bg-[#FAF8F4] disabled:opacity-40 cursor-pointer"
                  title="Next page"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setScale((s) => Math.max(0.75, +(s - 0.25).toFixed(2)))}
                  className="p-1.5 rounded-lg border border-[#E5DFD3] hover:bg-[#FAF8F4] cursor-pointer"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="text-xs font-mono w-12 text-center tabular-nums text-[#0F1D3A] font-semibold">
                  {Math.round(scale * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setScale((s) => Math.min(2.5, +(s + 0.25).toFixed(2)))}
                  className="p-1.5 rounded-lg border border-[#E5DFD3] hover:bg-[#FAF8F4] cursor-pointer"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-4 flex items-start justify-center relative">
              {!pdfFile ? (
                <div className="inst-card rounded-2xl p-8 text-center text-[#525B70]">
                  <AlertCircle className="w-8 h-8 mx-auto mb-2 text-[#B58A38]" />
                  <p className="font-semibold text-[#0F1D3A]">Original PDF not in memory</p>
                  <p className="text-xs mt-1">Re-upload the PDF in this session to adjust crops.</p>
                </div>
              ) : loadingDoc ? (
                <div className="flex flex-col items-center justify-center py-20 text-[#525B70]">
                  <Loader2 className="w-8 h-8 animate-spin mb-2 text-[#B58A38]" />
                  <p className="text-xs font-mono">Loading PDF pages...</p>
                </div>
              ) : error ? (
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-6 text-center text-[#BE123C] max-w-md">
                  <AlertCircle className="w-7 h-7 mx-auto mb-2" />
                  <p className="text-sm font-semibold">{error}</p>
                </div>
              ) : (
                <div className="relative inline-block shadow-xl bg-white select-none">
                  <canvas
                    ref={canvasRef}
                    onMouseDown={handleMouseDown}
                    onMouseMove={handleMouseMove}
                    onMouseUp={handleMouseUp}
                    onMouseLeave={handleMouseUp}
                    className="block max-w-full cursor-crosshair bg-white"
                  />
                  {renderingPage && (
                    <div className="absolute inset-0 bg-white/75 flex items-center justify-center">
                      <Loader2 className="w-6 h-6 animate-spin text-[#B58A38]" />
                    </div>
                  )}
                  {cropRect && cropRect.w > 4 && cropRect.h > 4 && (
                    <div
                      className="pointer-events-none absolute border-2 border-[#0F1D3A] bg-[#C89D46]/18"
                      style={{
                        left: `${(cropRect.x / canvasWidth) * 100}%`,
                        top: `${(cropRect.y / canvasHeight) * 100}%`,
                        width: `${(cropRect.w / canvasWidth) * 100}%`,
                        height: `${(cropRect.h / canvasHeight) * 100}%`,
                      }}
                    >
                      <span className="absolute -top-6 left-0 bg-[#0F1D3A] text-[#E6C77A] font-mono text-[10px] font-bold px-1.5 py-0.5 rounded whitespace-nowrap">
                        {Math.round(cropRect.w)} × {Math.round(cropRect.h)} px
                      </span>
                      <span className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 bg-[#0F1D3A] border-2 border-[#C89D46] rounded-xs" />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
