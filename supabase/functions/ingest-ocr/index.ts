// Supabase Edge Function: ingest-ocr
// Generates a short-lived signed URL for a private PDF in `book-sources`,
// sends only the requested page chunk to Mistral OCR API, and stores raw
// per-page OCR JSON in `public.book_pages`. Admin-only.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const MAX_PAGES_PER_REQUEST = 25
const MAX_RETRY_ATTEMPTS = 3
const SIGNED_URL_EXPIRES_SECONDS = 600
const MISTRAL_REQUEST_TIMEOUT_MS = 110_000

interface IngestOcrRequest {
  bookId?: unknown
  fromPage?: unknown
  toPage?: unknown
}

interface MistralPageResult {
  index?: number
  markdown?: string
  images?: unknown[]
  dimensions?: unknown
  blocks?: unknown[]
  [key: string]: unknown
}

interface MistralOcrResponse {
  pages?: MistralPageResult[]
  model?: string
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null
  const secs = Number(headerVal)
  if (Number.isFinite(secs) && secs >= 0) {
    return Math.min(8000, Math.max(500, Math.round(secs * 1000)))
  }
  return null
}

function conciseErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  return msg.replace(/\s+/g, ' ').trim().slice(0, 400) || 'OCR request failed'
}

async function callMistralOcrWithRetry(params: {
  apiKey: string
  model: string
  signedUrl: string
  zeroIndexedPages: number[]
}): Promise<MistralOcrResponse> {
  const { apiKey, model, signedUrl, zeroIndexedPages } = params
  let lastError = 'Mistral OCR request failed'

  for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), MISTRAL_REQUEST_TIMEOUT_MS)

    try {
      const res = await fetch('https://api.mistral.ai/v1/ocr', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          document: {
            type: 'document_url',
            document_url: signedUrl,
          },
          pages: zeroIndexedPages,
          include_image_base64: false,
        }),
      })

      if (res.ok) {
        const data = (await res.json()) as MistralOcrResponse
        if (!Array.isArray(data.pages)) {
          throw new Error('Mistral OCR response did not contain a pages array')
        }
        return data
      }

      const errText = await res.text().catch(() => '')
      lastError = `Mistral OCR HTTP ${res.status}${errText ? `: ${errText.slice(0, 220)}` : ''}`

      const isRetryable = res.status === 429 || (res.status >= 500 && res.status <= 599)
      if (!isRetryable || attempt === MAX_RETRY_ATTEMPTS) {
        throw new Error(lastError)
      }

      const retryAfter = parseRetryAfterMs(res.headers.get('Retry-After'))
      const backoffMs = retryAfter ?? Math.min(8000, 1000 * 2 ** (attempt - 1) + Math.floor(Math.random() * 250))
      await sleep(backoffMs)
    } catch (err) {
      lastError = conciseErrorMessage(err)
      const isHttpNonRetryable = /^Mistral OCR HTTP 4\d\d/.test(lastError) && !lastError.startsWith('Mistral OCR HTTP 429')
      if (isHttpNonRetryable || attempt === MAX_RETRY_ATTEMPTS) {
        throw new Error(lastError)
      }
      const backoffMs = Math.min(8000, 1000 * 2 ** (attempt - 1) + Math.floor(Math.random() * 250))
      await sleep(backoffMs)
    } finally {
      clearTimeout(timeoutId)
    }
  }

  throw new Error(lastError)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405)
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return jsonResponse({ ok: false, error: 'Missing Authorization header' }, 401)
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const mistralKey = Deno.env.get('MISTRAL_API_KEY')
    const mistralModel = Deno.env.get('MISTRAL_OCR_MODEL') || 'mistral-ocr-latest'

    if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
      return jsonResponse({ ok: false, error: 'Supabase environment not configured' }, 500)
    }

    if (!mistralKey) {
      return jsonResponse({ ok: false, error: 'MISTRAL_API_KEY secret is not configured' }, 500)
    }

    // 1. Verify caller is authenticated and is an admin in public.admin_users
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    })

    const { data: { user }, error: authErr } = await userClient.auth.getUser()
    if (authErr || !user) {
      return jsonResponse({ ok: false, error: 'Unauthorized' }, 401)
    }

    const { data: adminRow } = await userClient
      .from('admin_users')
      .select('user_id')
      .eq('user_id', user.id)
      .maybeSingle()

    if (!adminRow) {
      return jsonResponse({ ok: false, error: 'Admin access required' }, 403)
    }

    // 2. Validate request body
    const body = (await req.json().catch(() => null)) as IngestOcrRequest | null
    if (!body || typeof body.bookId !== 'string' || !body.bookId.trim()) {
      return jsonResponse({ ok: false, error: 'Valid bookId is required' }, 400)
    }

    const bookId = body.bookId.trim()
    const rawFrom = Number(body.fromPage)
    const rawTo = Number(body.toPage)
    if (!Number.isFinite(rawFrom) || !Number.isFinite(rawTo)) {
      return jsonResponse({ ok: false, error: 'fromPage and toPage must be finite numbers' }, 400)
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey)

    // 3. Fetch book row using service-role client & clamp page range
    const { data: book, error: bookErr } = await adminClient
      .from('books')
      .select('id, source_path, page_count')
      .eq('id', bookId)
      .maybeSingle()

    if (bookErr || !book) {
      return jsonResponse({ ok: false, error: bookErr?.message || 'Book not found' }, 404)
    }

    if (!book.source_path) {
      return jsonResponse({ ok: false, error: 'Book source PDF has not been uploaded yet' }, 400)
    }

    const maxBookPage =
      typeof book.page_count === 'number' && book.page_count > 0
        ? book.page_count
        : Math.max(1, Math.trunc(rawTo))

    const clampedFrom = Math.max(1, Math.min(Math.trunc(rawFrom), maxBookPage))
    const clampedTo = Math.max(clampedFrom, Math.min(Math.trunc(rawTo), maxBookPage))
    const chunkSize = clampedTo - clampedFrom + 1

    if (chunkSize > MAX_PAGES_PER_REQUEST) {
      return jsonResponse(
        {
          ok: false,
          error: `Requested chunk (${chunkSize} pages) exceeds max ${MAX_PAGES_PER_REQUEST} pages per request`,
        },
        400,
      )
    }

    const targetPages = Array.from({ length: chunkSize }, (_, i) => clampedFrom + i)

    // 4. Mark target pages as processing (idempotent upsert)
    const processingAt = new Date().toISOString()
    const { error: procErr } = await adminClient.from('book_pages').upsert(
      targetPages.map((page) => ({
        book_id: bookId,
        page,
        status: 'processing',
        error: null,
        updated_at: processingAt,
      })),
      { onConflict: 'book_id,page' },
    )

    if (procErr) {
      return jsonResponse({ ok: false, error: `Failed to mark processing: ${procErr.message}` }, 500)
    }

    // 5. Generate short-lived signed URL from private `book-sources` bucket
    const { data: signedData, error: signedErr } = await adminClient.storage
      .from('book-sources')
      .createSignedUrl(book.source_path, SIGNED_URL_EXPIRES_SECONDS)

    if (signedErr || !signedData?.signedUrl) {
      const msg = signedErr?.message || 'Failed to create signed URL for book-sources PDF'
      await adminClient.from('book_pages').upsert(
        targetPages.map((page) => ({
          book_id: bookId,
          page,
          status: 'error',
          error: msg.slice(0, 400),
          updated_at: new Date().toISOString(),
        })),
        { onConflict: 'book_id,page' },
      )
      return jsonResponse({ ok: false, error: msg, failedPages: targetPages }, 500)
    }

    // 6. Call Mistral OCR API with 0-indexed page numbers and exponential backoff retry
    const zeroIndexedPages = targetPages.map((p) => p - 1)

    try {
      const ocrResponse = await callMistralOcrWithRetry({
        apiKey: mistralKey,
        model: mistralModel,
        signedUrl: signedData.signedUrl,
        zeroIndexedPages,
      })

      const returnedPages = ocrResponse.pages ?? []
      const nowIso = new Date().toISOString()
      const processedSet = new Set<number>()
      const upsertRows: Array<{
        book_id: string
        page: number
        status: 'done' | 'error'
        ocr?: MistralPageResult
        error: string | null
        updated_at: string
      }> = []

      returnedPages.forEach((pagePayload, idx) => {
        const expectedPage = targetPages[idx] ?? clampedFrom + idx
        const rawIndex = pagePayload?.index
        let pageNum =
          typeof rawIndex === 'number' && Number.isFinite(rawIndex)
            ? rawIndex + 1
            : expectedPage

        // Guard against engines returning chunk-local 0-based index when offset >= clampedFrom - 1
        if ((pageNum < clampedFrom || pageNum > clampedTo) && targetPages[rawIndex ?? -1] !== undefined) {
          pageNum = targetPages[rawIndex!]
        }

        if (pageNum >= clampedFrom && pageNum <= clampedTo) {
          processedSet.add(pageNum)
          upsertRows.push({
            book_id: bookId,
            page: pageNum,
            status: 'done',
            ocr: pagePayload,
            error: null,
            updated_at: nowIso,
          })
        }
      })

      // Mark any target page omitted from Mistral's response as error so none hang in 'processing'
      for (const page of targetPages) {
        if (!processedSet.has(page)) {
          upsertRows.push({
            book_id: bookId,
            page,
            status: 'error',
            error: 'Page omitted from OCR response',
            updated_at: nowIso,
          })
        }
      }

      if (upsertRows.length > 0) {
        const { error: saveErr } = await adminClient
          .from('book_pages')
          .upsert(upsertRows, { onConflict: 'book_id,page' })

        if (saveErr) {
          return jsonResponse(
            {
              ok: false,
              error: `Failed to save OCR results: ${saveErr.message}`,
              failedPages: targetPages,
            },
            500,
          )
        }
      }

      const processedPages = Array.from(processedSet).sort((a, b) => a - b)
      return jsonResponse({
        ok: true,
        processedPages,
        modelUsed: ocrResponse.model || mistralModel,
      })
    } catch (ocrErr) {
      const errMessage = conciseErrorMessage(ocrErr)
      await adminClient.from('book_pages').upsert(
        targetPages.map((page) => ({
          book_id: bookId,
          page,
          status: 'error',
          error: errMessage,
          updated_at: new Date().toISOString(),
        })),
        { onConflict: 'book_id,page' },
      )

      return jsonResponse(
        {
          ok: false,
          error: errMessage,
          failedPages: targetPages,
        },
        502,
      )
    }
  } catch (err) {
    return jsonResponse(
      { ok: false, error: conciseErrorMessage(err) },
      500,
    )
  }
})
