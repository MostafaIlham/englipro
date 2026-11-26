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

    if (!geminiKey) {
      return new Response(
        JSON.stringify({ error: 'GEMINI_API_KEY is not configured in Supabase Edge Function Secrets.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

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

    const body = await req.json()
    const { imageBase64, mimeType, rawText, sectionHint } = body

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
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiKey}`,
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
