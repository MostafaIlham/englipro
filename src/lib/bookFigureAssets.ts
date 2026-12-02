import { supabase } from './supabase'
import type { BlockSourceMeta, DraftContentBlock } from '../types/bookBlocks'

const DIAGRAM_LABEL_OVERLAP_THRESHOLD = 0.6

/**
 * Returns the fraction of `blockBbox` area covered by `cropBbox` (`0..1`).
 */
export function computeBoxOverlapRatio(
  blockBbox: [number, number, number, number],
  cropBbox: [number, number, number, number],
): number {
  const bx1 = Math.min(blockBbox[0], blockBbox[2])
  const by1 = Math.min(blockBbox[1], blockBbox[3])
  const bx2 = Math.max(blockBbox[0], blockBbox[2])
  const by2 = Math.max(blockBbox[1], blockBbox[3])

  const cx1 = Math.min(cropBbox[0], cropBbox[2])
  const cy1 = Math.min(cropBbox[1], cropBbox[3])
  const cx2 = Math.max(cropBbox[0], cropBbox[2])
  const cy2 = Math.max(cropBbox[1], cropBbox[3])

  const blockArea = Math.max(0, bx2 - bx1) * Math.max(0, by2 - by1)
  if (blockArea <= 0) return 0

  const interW = Math.max(0, Math.min(bx2, cx2) - Math.max(bx1, cx1))
  const interH = Math.max(0, Math.min(by2, cy2) - Math.max(by1, cy1))
  return (interW * interH) / blockArea
}

/**
 * Uploads a cropped diagram Blob to public `book-assets` storage and records its
 * metadata row in `public.book_assets`.
 */
export async function uploadAndRecordFigureAsset(params: {
  bookId: string
  chapterId: string
  page: number
  blob: Blob
  width: number
  height: number
  bbox: [number, number, number, number]
  suffix?: string
}): Promise<string> {
  const { bookId, chapterId, page, blob, width, height, bbox, suffix } = params
  const ext = blob.type === 'image/webp' ? 'webp' : 'png'
  const uniquePart = suffix ? `${Date.now()}_${suffix}` : String(Date.now())
  const storagePath = `${bookId}/p${page}_${uniquePart}.${ext}`

  const { error: uploadErr } = await supabase.storage
    .from('book-assets')
    .upload(storagePath, blob, {
      upsert: true,
      contentType: blob.type || 'image/webp',
    })
  if (uploadErr) throw uploadErr

  const { data: pubData } = supabase.storage
    .from('book-assets')
    .getPublicUrl(storagePath)

  const { error: assetErr } = await supabase.from('book_assets').insert({
    book_id: bookId,
    chapter_id: chapterId,
    page,
    kind: 'figure',
    storage_path: storagePath,
    width,
    height,
    bbox,
  })
  if (assetErr) throw assetErr

  return pubData.publicUrl
}

/**
 * Applies a newly cropped figure image to an existing placeholder block (or inserts
 * a new figure block) and automatically quarantines overlapping visible text blocks
 * (>= 60% of block area) on the same page as `diagram-label`.
 */
export function applyCroppedFigureToBlocks(params: {
  blocks: DraftContentBlock[]
  targetFigureId?: string | null
  insertAfterBlockId?: string | null
  imageUrl: string
  width: number
  height: number
  page: number
  bbox: [number, number, number, number]
}): {
  blocks: DraftContentBlock[]
  figureId: string
  quarantinedCount: number
} {
  const {
    blocks,
    targetFigureId = null,
    insertAfterBlockId = null,
    imageUrl,
    width,
    height,
    page,
    bbox,
  } = params

  const nextSrc: BlockSourceMeta = { page, bbox }
  const figureId =
    targetFigureId || `fig_p${page}_${Date.now().toString(36)}`

  let updated: DraftContentBlock[]
  if (targetFigureId && blocks.some((b) => b.id === targetFigureId)) {
    updated = blocks.map((b) => {
      if (b.id !== targetFigureId || b.type !== 'figure') return b
      return {
        ...b,
        imageUrl,
        width,
        height,
        src: nextSrc,
      }
    })
  } else {
    const newFigure: DraftContentBlock = {
      id: figureId,
      type: 'figure',
      imageUrl,
      width,
      height,
      alt: `Figure from page ${page}`,
      src: nextSrc,
    }
    let insertIdx = insertAfterBlockId
      ? blocks.findIndex((b) => b.id === insertAfterBlockId)
      : -1
    if (insertIdx === -1) {
      for (let i = blocks.length - 1; i >= 0; i--) {
        if (blocks[i].src?.page === page) {
          insertIdx = i
          break
        }
      }
    }
    updated =
      insertIdx >= 0
        ? [
            ...blocks.slice(0, insertIdx + 1),
            newFigure,
            ...blocks.slice(insertIdx + 1),
          ]
        : [...blocks, newFigure]
  }

  let quarantinedCount = 0
  const cleaned = updated.map((b) => {
    if (
      b.hidden ||
      b.id === figureId ||
      b.type === 'figure' ||
      b.src?.page !== page ||
      !b.src?.bbox
    ) {
      return b
    }
    if (computeBoxOverlapRatio(b.src.bbox, bbox) >= DIAGRAM_LABEL_OVERLAP_THRESHOLD) {
      quarantinedCount += 1
      return {
        ...b,
        hidden: true,
        hiddenReason: 'diagram-label' as const,
      }
    }
    return b
  })

  return { blocks: cleaned, figureId, quarantinedCount }
}
