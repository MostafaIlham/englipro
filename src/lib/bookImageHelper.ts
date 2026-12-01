import { supabase } from './supabase'

export interface CompressedImageResult {
  blob: Blob
  width: number
  height: number
  previewUrl: string
}

/**
 * Resizes an image to at most `maxWidth` px wide and encodes it as WebP,
 * stepping quality down if needed to stay under `maxBytes` (default 100 KB).
 */
export async function compressImageToWebP(
  fileOrBlob: Blob,
  maxWidth = 800,
  maxBytes = 100 * 1024
): Promise<CompressedImageResult> {
  const bitmap = await createImageBitmap(fileOrBlob)
  const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    bitmap.close()
    throw new Error('Canvas 2D context unavailable')
  }
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()

  const qualities = [0.82, 0.72, 0.62, 0.5]
  let finalBlob: Blob | null = null

  for (const q of qualities) {
    const blob = await new Promise<Blob | null>(resolve =>
      canvas.toBlob(b => resolve(b), 'image/webp', q)
    )
    if (!blob) continue
    finalBlob = blob
    if (blob.size <= maxBytes) break
  }

  if (!finalBlob) {
    throw new Error('Could not encode image to WebP')
  }

  return {
    blob: finalBlob,
    width,
    height,
    previewUrl: URL.createObjectURL(finalBlob),
  }
}

/**
 * Uploads a compressed WebP image to Supabase Storage `book-images` bucket
 * and returns its public URL.
 */
export async function uploadBookImageToStorage(
  blob: Blob,
  bookSlug: string,
  chapterIndex: number,
  imageIndex: number
): Promise<string> {
  const safeSlug =
    bookSlug
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'book'
  const path = `books/${safeSlug}/ch-${chapterIndex}-${Date.now()}-${imageIndex}.webp`

  const { error } = await supabase.storage.from('book-images').upload(path, blob, {
    contentType: 'image/webp',
    cacheControl: '31536000',
    upsert: true,
  })

  if (error) {
    throw new Error(
      error.message.includes('Bucket not found')
        ? 'Supabase Storage-এ "book-images" বাকেট তৈরি করা নেই। SQL মাইগ্রেশনটি চালিয়ে নিন।'
        : error.message
    )
  }

  const { data } = supabase.storage.from('book-images').getPublicUrl(path)
  return data.publicUrl
}

/**
 * Uploads a compressed WebP book cover image to Supabase Storage `book-images` bucket
 * and returns its public URL.
 */
export async function uploadBookCoverToStorage(
  blob: Blob,
  bookSlug: string
): Promise<string> {
  const safeSlug =
    bookSlug
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'book'
  const path = `books/${safeSlug}/cover-${Date.now()}.webp`

  const { error } = await supabase.storage.from('book-images').upload(path, blob, {
    contentType: 'image/webp',
    cacheControl: '31536000',
    upsert: true,
  })

  if (error) {
    throw new Error(
      error.message.includes('Bucket not found')
        ? 'Supabase Storage-এ "book-images" বাকেট তৈরি করা নেই। SQL মাইগ্রেশনটি চালিয়ে নিন।'
        : error.message
    )
  }

  const { data } = supabase.storage.from('book-images').getPublicUrl(path)
  return data.publicUrl
}
