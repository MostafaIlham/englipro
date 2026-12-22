// Supabase Edge Function: ai-import-article
// Uses Google Gemini Vision (server-side secret GEMINI_API_KEY) to extract
// an English article, Bangla translation, sentence pairs, and key vocabulary
// from a newspaper/book photo or pasted text. Only callable by admins.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    const geminiKey = Deno.env.get('GEMINI_API_KEY')

    // Verify caller is authenticated and is an admin
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    })

    const { data: { user }, error: authErr } = await supabase.auth.getUser()
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const body = await req.json()
    const { mode, section, q, url, word, sentence, imageBase64, mimeType, rawText, sectionHint, filterMode } = body

    // ── Mode 0: Context-Aware Word Meaning (available to any authenticated learner) ──
    if (mode === 'context_word' && word && sentence) {
      if (!geminiKey) {
        return new Response(JSON.stringify({ error: 'GEMINI_API_KEY not set' }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      const ctxPrompt = `Analyze the English word "${word}" strictly as it is used in this exact sentence:
"${sentence}"

Rules:
- "lemma": base dictionary headword (e.g. "contain" for "contained").
- "form": the exact word form as tapped ("${word}").
- "pos": part of speech in THIS sentence ("noun" | "verb" | "adjective" | "adverb" | "preposition" | "conjunction").
- "bangla_meaning_for_this_sentence": accurate, natural Bangla meaning for THIS sentence's specific sense ONLY (concise).
- "bangla_other_senses": 1-3 other common Bangla meanings of the lemma (empty array if none).
- "english_definition": concise English definition for THIS sentence's sense.
- "synonyms": max 3 common, exam-relevant English synonyms strictly for THIS sentence's sense. Drop rare/archaic words and unrelated senses.
- "antonyms": max 2 clear English antonyms strictly for THIS sentence's sense ONLY if genuinely confident; otherwise [].
- "collocations": array starting with the exact 2-4 word phrase from this sentence containing "${word}" (e.g. "contained a lever"), followed by up to 2 real common collocations of the lemma (e.g. "contain costs").

Return strictly valid JSON matching this schema:
{
  "lemma": "...",
  "form": "...",
  "pos": "...",
  "bangla_meaning_for_this_sentence": "...",
  "bangla_other_senses": ["..."],
  "english_definition": "...",
  "synonyms": ["..."],
  "antonyms": ["..."],
  "collocations": ["..."]
}`
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 5000)
      let gRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${geminiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ parts: [{ text: ctxPrompt }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
          }),
        }
      ).finally(() => clearTimeout(timeout))

      if (!gRes.ok) {
        const c2 = new AbortController()
        const t2 = setTimeout(() => c2.abort(), 6000)
        gRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=${geminiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: c2.signal,
            body: JSON.stringify({
              contents: [{ parts: [{ text: ctxPrompt }] }],
              generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
            }),
          }
        ).finally(() => clearTimeout(t2))
      }
      if (!gRes.ok) {
        return new Response(JSON.stringify({ error: 'Gemini busy' }), {
          status: 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      const gData = await gRes.json()
      const txt = gData?.candidates?.[0]?.content?.parts?.[0]?.text
      if (!txt) {
        return new Response(JSON.stringify({ error: 'Empty response' }), {
          status: 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      return new Response(txt, {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { data: adminRow } = await supabase
      .from('admin_users')
      .select('user_id')
      .eq('user_id', user.id)
      .maybeSingle()

    if (!adminRow) {
      return new Response(JSON.stringify({ error: 'Admin access required' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // ── Mode 0.5: IELTS Vocabulary Extractor (admin-only, batches of words/text) ──
    if (mode === 'ielts_vocab' && rawText) {
      if (!geminiKey) {
        return new Response(JSON.stringify({ error: 'GEMINI_API_KEY not set' }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      const isFiltered = filterMode === 'ielts_only'
      const ieltsPrompt = isFiltered
        ? `You are an expert IELTS vocabulary curriculum designer for Bangladeshi learners.
Given the following list of English words, select ONLY the high-value IELTS academic vocabulary words (skip very basic everyday words) and return strictly valid JSON:`
        : `You are an expert English-to-Bangla vocabulary curriculum designer for Bangladeshi learners.
Given the following list of English words, process EVERY SINGLE word in the INPUT list (do NOT skip ANY word, even simple or common words like "a", "at", "cat", "dog", "good", "apple") and return strictly valid JSON:`

      const fullIeltsPrompt = `${ieltsPrompt}
{
  "words": [
    {
      "word": "lowercase_word",
      "word_root": "lowercase_lemma",
      "phonetic": "/ipa/",
      "part_of_speech": "noun|verb|adjective|adverb|preposition|conjunction|pronoun",
      "bangla_meaning": "স্পষ্ট ও সঠিক বাংলা অর্থ",
      "synonyms": ["syn1", "syn2", "syn3"],
      "antonyms": ["ant1", "ant2"],
      "example_en": "Clear natural English example sentence.",
      "example_bn": "উদাহরণ বাক্যের স্বাভাবিক বাংলা অনুবাদ।"
    }
  ]
}
Rules:
${isFiltered ? '- Select only high-value IELTS words.' : '- Return an entry for EVERY single word in INPUT; keep the exact lowercase word in "word".'}
- Maximum 3 accurate synonyms, maximum 2 clear antonyms (empty array [] if none).

INPUT:
${rawText}`

      const payload = JSON.stringify({
        contents: [{ parts: [{ text: fullIeltsPrompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
      })

      const tryModel = async (modelId: string, timeoutMs = 25000): Promise<{ res: Response | null; err: string }> => {
        const ctrl = new AbortController()
        const tm = setTimeout(() => ctrl.abort(), timeoutMs)
        try {
          const r = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${geminiKey}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: ctrl.signal,
              body: payload,
            }
          )
          if (r.ok) return { res: r, err: '' }
          const txt = await r.text().catch(() => '')
          return { res: r, err: `${modelId} (${r.status}): ${txt.slice(0, 120)}` }
        } catch (e) {
          return { res: null, err: `${modelId}: ${e instanceof Error ? e.message : 'fetch failed'}` }
        } finally {
          clearTimeout(tm)
        }
      }

      const attempts: string[] = []
      let gRes: Response | null = null

      // 1. Try gemini-flash-latest (retry once after 1.5s if 503 high demand)
      let attempt = await tryModel('gemini-flash-latest')
      if (attempt.res?.ok) {
        gRes = attempt.res
      } else {
        if (attempt.err) attempts.push(attempt.err)
        if (attempt.res?.status === 503) {
          await new Promise(r => setTimeout(r, 1500))
          attempt = await tryModel('gemini-flash-latest')
          if (attempt.res?.ok) gRes = attempt.res
          else if (attempt.err) attempts.push(attempt.err)
        }
      }

      // 2. Fallback to gemini-flash-lite-latest
      if (!gRes) {
        const liteAttempt = await tryModel('gemini-flash-lite-latest')
        if (liteAttempt.res?.ok) {
          gRes = liteAttempt.res
        } else if (liteAttempt.err) {
          attempts.push(liteAttempt.err)
        }
      }

      // 3. Last resort: auto-discover an active stable flash model from /v1beta/models
      if (!gRes) {
        try {
          const listRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${geminiKey}`)
          if (listRes.ok) {
            const listData = await listRes.json()
            const models: Array<{ name?: string; supportedGenerationMethods?: string[] }> = listData?.models || []
            const activeFlash = models.find(
              m =>
                m.name &&
                /flash/i.test(m.name) &&
                !/2\.0|2\.5|exp|tts|audio|image|robotics|computer/i.test(m.name) &&
                m.supportedGenerationMethods?.includes('generateContent')
            )
            if (activeFlash?.name) {
              const discId = activeFlash.name.replace(/^models\//, '')
              const discAttempt = await tryModel(discId)
              if (discAttempt.res?.ok) gRes = discAttempt.res
              else if (discAttempt.err) attempts.push(discAttempt.err)
            }
          }
        } catch {
          // ignore list error
        }
      }

      if (!gRes || !gRes.ok) {
        return new Response(
          JSON.stringify({ error: `Gemini error: ${attempts.join(' | ').slice(0, 260)}` }),
          {
            status: 502,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        )
      }
      const gData = await gRes.json()
      const txt = gData?.candidates?.[0]?.content?.parts?.[0]?.text
      if (!txt) {
        return new Response(JSON.stringify({ error: 'Empty response' }), {
          status: 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      return new Response(txt, {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // ── Mode 1: Fetch full articles from The Guardian Open API (server-side, no CORS) ──
    if (mode === 'guardian') {
      const params = new URLSearchParams({
        'api-key': 'test',
        'show-fields': 'headline,trailText,bodyText,thumbnail,byline',
        'show-elements': 'image',
        'page-size': '8',
      })
      if (section && section !== 'all') params.set('section', section)
      if (q) params.set('q', q)

      const gResp = await fetch(`https://content.guardianapis.com/search?${params.toString()}`)
      if (!gResp.ok) {
        return new Response(JSON.stringify({ error: 'Failed to fetch Guardian news' }), {
          status: 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      const gJson = await gResp.json()
      const results = (gJson?.response?.results || []).map((item: any) => {
        const mainImg = (item.elements || []).find((el: any) => el.type === 'image' && el.relation === 'main')
          || (item.elements || []).find((el: any) => el.type === 'image')
        const assets: Array<{ file?: string; typeData?: { width?: string } }> = mainImg?.assets || []
        const bestAsset = assets
          .filter(a => a.file)
          .sort((a, b) => Number(b.typeData?.width || 0) - Number(a.typeData?.width || 0))
          .find(a => Number(a.typeData?.width || 0) <= 1400) || assets[0]
        return {
          ...item,
          fields: {
            ...(item.fields || {}),
            thumbnail: bestAsset?.file || item.fields?.thumbnail || '',
          },
        }
      })
      return new Response(JSON.stringify({ results }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // ── Mode 2: Extract full article paragraphs from an article URL (e.g. BBC / Daily Star) ──
    if (mode === 'extract_url' && url) {
      const pageResp = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; EngliPro/1.0)' },
      })
      if (!pageResp.ok) {
        return new Response(JSON.stringify({ error: 'Could not fetch article URL' }), {
          status: 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      const rawHtml = await pageResp.text()
      const ogImgMatch =
        rawHtml.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
        rawHtml.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i) ||
        rawHtml.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i)
      const coverImage = ogImgMatch ? ogImgMatch[1].replace(/&amp;/g, '&').trim() : ''
      // Remove script, style, noscript, svg, figure, figcaption blocks BEFORE extracting <p> tags
      const html = rawHtml
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
        .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
        .replace(/<figure[\s\S]*?<\/figure>/gi, ' ')
        .replace(/<figcaption[\s\S]*?<\/figcaption>/gi, ' ')

      const matches = [...html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
      const paragraphs = matches
        .map(m =>
          m[1]
            .replace(/<[^>]+>/g, ' ')
            .replace(/&nbsp;/g, ' ')
            .replace(/&amp;/g, '&')
            .replace(/&quot;/g, '"')
            .replace(/&#0?39;|&rsquo;|&lsquo;|&apos;/gi, "'")
            .replace(/&ldquo;|&rdquo;/gi, '"')
            .replace(/&mdash;|&ndash;/gi, '—')
            .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
            .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
            .replace(/\s+/g, ' ')
            .trim()
        )
        .filter(
          p =>
            p.length > 55 &&
            !/^(?:i?mage\s+source|image\s+caption|media\s+playback|related\s+topics)\b/i.test(p) &&
            !/cookie|subscribe|sign up|copyright|all rights reserved|function\s*\(|innerHTML|document\.|window\.|navigator\./i.test(p)
        )
        .slice(0, 10)

      return new Response(JSON.stringify({ bodyText: paragraphs.join('\n\n'), coverImage }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // ── Mode 3: Gemini Vision / Text Importer ──
    if (!geminiKey) {
      return new Response(
        JSON.stringify({ error: 'GEMINI_API_KEY is not configured in Supabase Edge Function Secrets.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (!imageBase64 && !rawText) {
      return new Response(JSON.stringify({ error: 'Provide either imageBase64 or rawText' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const prompt = `You are an expert English-to-Bangla editor for Bangladeshi BCS & job-exam learners (EngliPro).
Extract the English reading passage from the provided ${imageBase64 ? 'image' : 'text'} and return strictly valid JSON with this exact schema:
{
  "title": "Concise English title",
  "subtitle": "One-line English subtitle",
  "source": "Publication or book name if visible, else 'EngliPro Editorial'",
  "author": "Author or desk name if visible, else 'Academic Desk'",
  "section": "${sectionHint || 'newspaper'}" (one of: "newspaper", "story", "journal", "passage"),
  "level": "bcs" (one of: "easy", "bcs", "advanced"),
  "read_minutes": 4,
  "body_md": "Full clean English text separated by blank lines between paragraphs.",
  "bangla_body": "Natural, accurate Bangla translation matching the same paragraphs.",
  "sentences": [
    { "english": "First sentence.", "bangla": "প্রথম বাক্যের বাংলা অনুবাদ।" }
  ],
  "extracted_words": [
    {
      "word": "lowercase_word",
      "word_root": "base_lemma",
      "phonetic": "/ipa/",
      "part_of_speech": "noun|verb|adjective|adverb",
      "difficulty": "basic|bcs|advanced",
      "bangla_meaning": "স্পষ্ট বাংলা অর্থ",
      "synonyms": ["syn1", "syn2"],
      "antonyms": ["ant1"],
      "example_en": "Clear example sentence.",
      "example_bn": "উদাহরণ বাক্যের বাংলা অনুবাদ।"
    }
  ]
}
Extract up to 10 high-value BCS/academic vocabulary words from the passage in extracted_words.`

    const parts: any[] = [{ text: prompt }]
    if (imageBase64) {
      parts.push({
        inlineData: {
          mimeType: mimeType || 'image/jpeg',
          data: imageBase64,
        },
      })
    } else if (rawText) {
      parts.push({ text: `\n\nSOURCE TEXT:\n${rawText}` })
    }

    const geminiResp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${geminiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.2,
          },
        }),
      }
    )

    if (!geminiResp.ok) {
      const errText = await geminiResp.text()
      return new Response(JSON.stringify({ error: `Gemini API error: ${errText}` }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const geminiJson = await geminiResp.json()
    const rawJsonText = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text
    if (!rawJsonText) {
      return new Response(JSON.stringify({ error: 'Empty response from Gemini' }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const parsed = JSON.parse(rawJsonText)
    return new Response(JSON.stringify(parsed), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Internal error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
