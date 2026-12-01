// Supabase Edge Function: fetch-live-news
// Fetches full-text articles from The Guardian Open Platform API cleanly on the server.
// Reads GUARDIAN_API_KEY from Deno.env (falls back to 'test' for development) and never exposes it to the client.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const SECTION_MAP: Record<string, string> = {
  world: 'world',
  commentisfree: 'commentisfree',
  business: 'business',
  'technology|science': 'technology|science',
}

interface GuardianArticleItem {
  id: string
  webTitle?: string
  webUrl?: string
  webPublicationDate?: string
  fields?: {
    headline?: string
    trailText?: string
    byline?: string
    thumbnail?: string
    wordcount?: string
    body?: string
  }
}

export interface NormalizedLiveNewsArticle {
  id: string
  title: string
  summary: string
  byline: string
  thumbnail: string
  sourceName: 'The Guardian'
  sourceUrl: string
  publishedAt: string
  wordCount: number
  content: string
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#0?39;|&rsquo;|&lsquo;|&apos;/gi, "'")
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&mdash;|&ndash;/gi, '—')
    .replace(/&hellip;/gi, '...')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : ''
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : ''
    })
}

function stripTagsAndDecode(raw: string): string {
  return decodeHtmlEntities(raw.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

function parseGuardianBodyHtml(rawHtml: string): string {
  if (!rawHtml) return ''

  // Drop embedded figures, sidebars, iframes, scripts, and styles before extracting text blocks
  const cleanedHtml = rawHtml
    .replace(/<figure[\s\S]*?<\/figure>/gi, ' ')
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')

  const blocks = [...cleanedHtml.matchAll(/<(p|h2|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi)]
  const paragraphs = blocks
    .map(match => stripTagsAndDecode(match[2] || ''))
    .filter(text => text.length > 0)

  return paragraphs.join('\n\n')
}

function jsonResponse(payload: unknown, status: number): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return jsonResponse({ error: 'Missing Authorization header' }, 401)
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')
    if (!supabaseUrl || !supabaseAnonKey) {
      return jsonResponse({ error: 'Supabase configuration missing' }, 500)
    }

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    })

    const { data: { user }, error: authErr } = await supabase.auth.getUser()
    if (authErr || !user) {
      return jsonResponse({ error: 'Unauthorized' }, 401)
    }

    let reqBody: { section?: string; query?: string } = {}
    try {
      reqBody = await req.json()
    } catch {
      reqBody = {}
    }

    const rawSection = typeof reqBody.section === 'string' ? reqBody.section.trim() : 'world'
    const mappedSection = SECTION_MAP[rawSection] || 'world'
    const cleanQuery = typeof reqBody.query === 'string' ? reqBody.query.trim() : ''
    const guardianApiKey = Deno.env.get('GUARDIAN_API_KEY') || 'test'

    const params = new URLSearchParams({
      'api-key': guardianApiKey,
      tag: 'type/article',
      'show-fields': 'headline,trailText,byline,thumbnail,wordcount,body',
      'page-size': '6',
      'order-by': cleanQuery ? 'relevance' : 'newest',
      section: mappedSection,
    })

    if (cleanQuery) {
      params.set('q', cleanQuery)
    }

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 12000)

    const gResp = await fetch(
      `https://content.guardianapis.com/search?${params.toString()}`,
      { signal: controller.signal }
    ).finally(() => clearTimeout(timeout))

    if (gResp.status === 401 || gResp.status === 403) {
      return jsonResponse({ error: 'Guardian API key unauthorized' }, gResp.status)
    }
    if (gResp.status === 429) {
      return jsonResponse({ error: 'Guardian API rate limit reached' }, 429)
    }
    if (!gResp.ok) {
      return jsonResponse({ error: `Guardian upstream error (${gResp.status})` }, 500)
    }

    const gJson = await gResp.json()
    const rawResults: GuardianArticleItem[] = Array.isArray(gJson?.response?.results)
      ? gJson.response.results
      : []

    const normalized: NormalizedLiveNewsArticle[] = []
    for (const item of rawResults) {
      const fields = item.fields || {}
      const content = parseGuardianBodyHtml(fields.body || '')
      const parsedWords = content ? content.split(/\s+/).filter(Boolean).length : 0
      if (parsedWords < 250) continue

      normalized.push({
        id: item.id,
        title: stripTagsAndDecode(fields.headline || item.webTitle || ''),
        summary: stripTagsAndDecode(fields.trailText || ''),
        byline: stripTagsAndDecode(fields.byline || '') || 'The Guardian',
        thumbnail: fields.thumbnail || '',
        sourceName: 'The Guardian',
        sourceUrl: item.webUrl || '',
        publishedAt: item.webPublicationDate || '',
        wordCount: parsedWords,
        content,
      })
    }

    return jsonResponse(normalized, 200)
  } catch (err) {
    console.error('fetch-live-news error:', err)
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      500
    )
  }
})
