import {
  useState,
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import {
  ChevronLeft,
  ChevronRight,
  Crop,
  Check,
  X,
  Loader2,
  FileWarning,
} from 'lucide-react'

const MAX_OFFSCREEN_DIM = 4096
const MAX_OFFSCREEN_AREA = 16_777_216
const DISPLAY_CANVAS_SCALE = 1.4

export interface CropCompleteResult {
  blob: Blob
  width: number
  height: number
  bbox: [number, number, number, number]
  page: number
}

export interface PdfPageCanvasCropperProps {
  pdfDoc: PDFDocumentProxy | null
  pageNumber: number
  totalPages: number
  onPageChange: (page: number) => void
  highlightBbox?: [number, number, number, number]
  onCropComplete: (result: CropCompleteResult) => Promise<void> | void
  isCropping?: boolean
  loadingPdf?: boolean
  drawTriggerNonce?: number
}

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0
  return Math.round(Math.max(0, Math.min(1, val)) * 10000) / 10000
}

function normalizeRectBbox(
  bbox: [number, number, number, number],
): [number, number, number, number] {
  const x1 = clamp01(Math.min(bbox[0], bbox[2]))
  const y1 = clamp01(Math.min(bbox[1], bbox[3]))
  const x2 = clamp01(Math.max(bbox[0], bbox[2]))
  const y2 = clamp01(Math.max(bbox[1], bbox[3]))
  return [
    x1,
    y1,
    Math.max(x1 + 0.005, x2),
    Math.max(y1 + 0.005, y2),
  ]
}

async function canvasToCompressedBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const toBlobAsync = (mime: string, quality?: number) =>
    new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), mime, quality)
    })

  const webpBlob = await toBlobAsync('image/webp', 0.88)
  if (webpBlob && webpBlob.type === 'image/webp' && webpBlob.size > 0) {
    return webpBlob
  }

  const pngBlob = await toBlobAsync('image/png')
  if (pngBlob && pngBlob.size > 0) {
    return pngBlob
  }

  throw new Error('Failed to encode cropped figure image')
}

/**
 * Pure client-side helper that renders a single PDF page to a high-res offscreen
 * canvas (default `2.5x`, clamped cleanly against browser canvas memory limits)
 * and crops the exact normalized `[x1, y1, x2, y2]` box into a WebP (or PNG fallback) Blob.
 */
export async function cropPdfPageRegion(
  pdfDoc: PDFDocumentProxy,
  pageNumber: number,
  bbox: [number, number, number, number],
  scale = 2.5,
): Promise<{ blob: Blob; width: number; height: number }> {
  const safePage = Math.max(1, Math.min(Math.trunc(pageNumber), pdfDoc.numPages))
  const [x1, y1, x2, y2] = normalizeRectBbox(bbox)
  const page = await pdfDoc.getPage(safePage)

  const baseViewport = page.getViewport({ scale: 1 })
  const baseW = Math.max(1, baseViewport.width)
  const baseH = Math.max(1, baseViewport.height)

  const maxScaleByDim = Math.min(
    MAX_OFFSCREEN_DIM / baseW,
    MAX_OFFSCREEN_DIM / baseH,
  )
  const maxScaleByArea = Math.sqrt(MAX_OFFSCREEN_AREA / (baseW * baseH))
  const safeScale = Math.max(0.5, Math.min(scale, maxScaleByDim, maxScaleByArea))

  const viewport = page.getViewport({ scale: safeScale })
  const fullCanvas = document.createElement('canvas')
  fullCanvas.width = Math.max(1, Math.floor(viewport.width))
  fullCanvas.height = Math.max(1, Math.floor(viewport.height))

  const cropCanvas = document.createElement('canvas')
  try {
    await page.render({ canvas: fullCanvas, viewport }).promise

    const sx = Math.max(0, Math.min(fullCanvas.width - 1, Math.floor(x1 * fullCanvas.width)))
    const sy = Math.max(0, Math.min(fullCanvas.height - 1, Math.floor(y1 * fullCanvas.height)))
    const rawW = Math.max(1, Math.round((x2 - x1) * fullCanvas.width))
    const rawH = Math.max(1, Math.round((y2 - y1) * fullCanvas.height))
    const sw = Math.max(1, Math.min(rawW, fullCanvas.width - sx))
    const sh = Math.max(1, Math.min(rawH, fullCanvas.height - sy))

    cropCanvas.width = sw
    cropCanvas.height = sh
    const cropCtx = cropCanvas.getContext('2d')
    if (!cropCtx) {
      throw new Error('Could not initialize 2D crop canvas context')
    }
    cropCtx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh)

    const blob = await canvasToCompressedBlob(cropCanvas)
    return { blob, width: sw, height: sh }
  } finally {
    fullCanvas.width = 0
    fullCanvas.height = 0
    cropCanvas.width = 0
    cropCanvas.height = 0
  }
}

export default function PdfPageCanvasCropper({
  pdfDoc,
  pageNumber,
  totalPages,
  onPageChange,
  highlightBbox,
  onCropComplete,
  isCropping = false,
  loadingPdf = false,
  drawTriggerNonce = 0,
}: PdfPageCanvasCropperProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)

  const [renderingPage, setRenderingPage] = useState(false)
  const [drawMode, setDrawMode] = useState(false)
  const [dragOrigin, setDragOrigin] = useState<{ x: number; y: number } | null>(null)
  const [pendingBbox, setPendingBbox] = useState<[number, number, number, number] | null>(null)
  const [exportingCrop, setExportingCrop] = useState(false)
  const [cropError, setCropError] = useState<string | null>(null)
  const [lastDrawNonce, setLastDrawNonce] = useState(drawTriggerNonce)

  // Activate draw mode whenever parent explicitly triggers re-crop
  if (drawTriggerNonce !== lastDrawNonce) {
    setLastDrawNonce(drawTriggerNonce)
    if (drawTriggerNonce > 0) {
      setDrawMode(true)
      setPendingBbox(null)
      setCropError(null)
    }
  }

  const safeTotal = Math.max(1, pdfDoc?.numPages ?? totalPages ?? 1)
  const safePage = Math.max(1, Math.min(Math.trunc(pageNumber || 1), safeTotal))

  useEffect(() => {
    if (!pdfDoc) return
    const activeDoc = pdfDoc
    let cancelled = false

    async function renderVisiblePage() {
      setRenderingPage(true)
      try {
        const page = await activeDoc.getPage(safePage)
        if (cancelled) return
        const canvas = canvasRef.current
        if (!canvas) return
        const viewport = page.getViewport({ scale: DISPLAY_CANVAS_SCALE })
        canvas.width = Math.max(1, Math.floor(viewport.width))
        canvas.height = Math.max(1, Math.floor(viewport.height))
        await page.render({ canvas, viewport }).promise
      } catch (err) {
        if (!cancelled) {
          console.error('Failed to render PDF preview page:', err)
        }
      } finally {
        if (!cancelled) setRenderingPage(false)
      }
    }

    renderVisiblePage()
    return () => {
      cancelled = true
    }
  }, [pdfDoc, safePage])

  const getRelativePoint = (e: ReactPointerEvent<HTMLDivElement>): { x: number; y: number } | null => {
    const stage = stageRef.current
    if (!stage) return null
    const rect = stage.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    return {
      x: clamp01((e.clientX - rect.left) / rect.width),
      y: clamp01((e.clientY - rect.top) / rect.height),
    }
  }

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drawMode || !pdfDoc || exportingCrop || isCropping) return
    const pt = getRelativePoint(e)
    if (!pt) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setCropError(null)
    setDragOrigin(pt)
    setPendingBbox([pt.x, pt.y, pt.x, pt.y])
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drawMode || !dragOrigin) return
    const pt = getRelativePoint(e)
    if (!pt) return
    setPendingBbox([
      Math.min(dragOrigin.x, pt.x),
      Math.min(dragOrigin.y, pt.y),
      Math.max(dragOrigin.x, pt.x),
      Math.max(dragOrigin.y, pt.y),
    ])
  }

  const finalizeDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragOrigin) return
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    setDragOrigin(null)
    setPendingBbox((prev) => {
      if (!prev) return null
      const w = prev[2] - prev[0]
      const h = prev[3] - prev[1]
      return w >= 0.02 && h >= 0.02 ? prev : null
    })
  }

  const handleConfirmCrop = async () => {
    if (!pdfDoc || !pendingBbox || exportingCrop || isCropping) return
    setExportingCrop(true)
    setCropError(null)
    try {
      const normalized = normalizeRectBbox(pendingBbox)
      const { blob, width, height } = await cropPdfPageRegion(
        pdfDoc,
        safePage,
        normalized,
        2.5,
      )
      await onCropComplete({
        blob,
        width,
        height,
        bbox: normalized,
        page: safePage,
      })
      setPendingBbox(null)
      setDrawMode(false)
    } catch (err) {
      setCropError(err instanceof Error ? err.message : 'Figure crop failed')
    } finally {
      setExportingCrop(false)
    }
  }

  const busy = exportingCrop || isCropping

  return (
    <div className="bg-surface border border-ink/10 rounded-card p-3 space-y-3 shadow-e1">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-ink/10">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setPendingBbox(null)
              onPageChange(Math.max(1, safePage - 1))
            }}
            disabled={safePage <= 1 || !pdfDoc}
            className="w-8 h-8 rounded-lg border border-ink/15 bg-paper flex items-center justify-center text-ink disabled:opacity-40 press"
            aria-label="Previous PDF page"
          >
            <ChevronLeft size={15} />
          </button>

          <div className="flex items-center gap-1 text-xs font-semibold text-ink-2 tabular-nums">
            <span>p.</span>
            <input
              type="number"
              min={1}
              max={safeTotal}
              value={safePage}
              disabled={!pdfDoc}
              onChange={(e) => {
                const n = Number.parseInt(e.target.value || '1', 10)
                if (Number.isFinite(n)) {
                  setPendingBbox(null)
                  onPageChange(Math.max(1, Math.min(safeTotal, n)))
                }
              }}
              className="w-14 px-1.5 py-1 rounded-lg border border-ink/15 bg-paper text-ink text-xs text-center tabular-nums"
              aria-label="PDF Page Number"
            />
            <span className="text-ink-3">/ {safeTotal}</span>
          </div>

          <button
            type="button"
            onClick={() => {
              setPendingBbox(null)
              onPageChange(Math.min(safeTotal, safePage + 1))
            }}
            disabled={safePage >= safeTotal || !pdfDoc}
            className="w-8 h-8 rounded-lg border border-ink/15 bg-paper flex items-center justify-center text-ink disabled:opacity-40 press"
            aria-label="Next PDF page"
          >
            <ChevronRight size={15} />
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            setDrawMode((v) => !v)
            setPendingBbox(null)
            setCropError(null)
          }}
          disabled={!pdfDoc || busy}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors press disabled:opacity-40 ${
            drawMode
              ? 'bg-brand text-white border-brand shadow-e1'
              : 'bg-surface-2 text-ink border-ink/15 hover:border-brand/50'
          }`}
        >
          <Crop size={13} />
          <span>{drawMode ? 'Drawing Crop...' : 'Draw Figure Crop'}</span>
        </button>
      </div>

      {/* Draw Instructions / Confirmation Bar */}
      {drawMode && (
        <div className="p-2.5 rounded-xl bg-brand-50 border border-brand/25 flex flex-wrap items-center justify-between gap-2 text-xs">
          {pendingBbox ? (
            <>
              <span className="font-semibold text-brand tabular-nums">
                Crop ready ({Math.round((pendingBbox[2] - pendingBbox[0]) * 100)}% ×{' '}
                {Math.round((pendingBbox[3] - pendingBbox[1]) * 100)}%) · 2.5×
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPendingBbox(null)}
                  disabled={busy}
                  className="px-2.5 py-1 rounded-full bg-surface border border-ink/15 text-ink-2 font-semibold inline-flex items-center gap-1 press"
                >
                  <X size={12} />
                  <span>Clear</span>
                </button>
                <button
                  type="button"
                  onClick={handleConfirmCrop}
                  disabled={busy}
                  className="px-3 py-1 rounded-full bg-brand text-white font-semibold inline-flex items-center gap-1 press disabled:opacity-60"
                >
                  {busy ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Check size={12} />
                  )}
                  <span>Confirm Crop</span>
                </button>
              </div>
            </>
          ) : (
            <span className="font-medium text-brand">
              ডায়াগ্রাম বা টেবিলের ওপর মাউস/আঙুল দিয়ে টেনে বাক্স আঁকুন।
            </span>
          )}
        </div>
      )}

      {cropError && (
        <div className="p-2.5 rounded-xl bg-terra-soft border border-terra/25 text-xs font-semibold text-terra">
          {cropError}
        </div>
      )}

      {/* PDF Canvas Viewport */}
      {!pdfDoc ? (
        <div className="aspect-[3/4] rounded-xl bg-surface-2/60 border border-dashed border-ink/15 flex flex-col items-center justify-center gap-2 p-6 text-center text-xs text-ink-3">
          {loadingPdf ? (
            <>
              <Loader2 size={20} className="animate-spin text-brand" />
              <span>PDF সোর্স পেজ লোড হচ্ছে...</span>
            </>
          ) : (
            <>
              <FileWarning size={22} className="text-ink-3" />
              <span>সোর্স PDF প্রিভিউ পাওয়া যায়নি।</span>
            </>
          )}
        </div>
      ) : (
        <div
          ref={stageRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finalizeDrag}
          onPointerCancel={finalizeDrag}
          className={`relative w-full rounded-xl overflow-hidden border border-ink/15 bg-white select-none ${
            drawMode ? 'cursor-crosshair touch-none ring-2 ring-brand/40' : ''
          }`}
        >
          <canvas ref={canvasRef} className="w-full h-auto block" />

          {/* Focused Block Overlay Box */}
          {highlightBbox && (
            <div
              className="absolute border-2 border-brand bg-brand/10 pointer-events-none rounded-[2px] transition-all duration-150"
              style={{
                left: `${highlightBbox[0] * 100}%`,
                top: `${highlightBbox[1] * 100}%`,
                width: `${Math.max(0.01, highlightBbox[2] - highlightBbox[0]) * 100}%`,
                height: `${Math.max(0.01, highlightBbox[3] - highlightBbox[1]) * 100}%`,
              }}
            />
          )}

          {/* Active Draw-Crop Selection Box */}
          {pendingBbox && (
            <div
              className="absolute border-2 border-dashed border-brand bg-leaf/25 pointer-events-none"
              style={{
                left: `${pendingBbox[0] * 100}%`,
                top: `${pendingBbox[1] * 100}%`,
                width: `${(pendingBbox[2] - pendingBbox[0]) * 100}%`,
                height: `${(pendingBbox[3] - pendingBbox[1]) * 100}%`,
              }}
            />
          )}

          {renderingPage && (
            <div className="absolute inset-0 bg-paper/55 backdrop-blur-[1px] flex items-center justify-center">
              <Loader2 size={22} className="animate-spin text-brand" />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
