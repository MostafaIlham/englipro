import { getLemmaCandidates } from './lemmatize'

export interface PhraseEntry {
  phrase: string
  tag: 'Collocation' | 'Phrasal Verb' | 'Idiom' | 'Preposition'
  bangla: string
}

export const PHRASE_LEXICON: PhraseEntry[] = [
  // Journalistic & BCS High-Yield Collocations
  { phrase: 'mitigate the impact', tag: 'Collocation', bangla: 'প্রভাব কমানো বা প্রশমিত করা' },
  { phrase: 'curb inflation', tag: 'Collocation', bangla: 'মুদ্রাস্ফীতি নিয়ন্ত্রণ করা' },
  { phrase: 'make a decision', tag: 'Collocation', bangla: 'সিদ্ধান্ত নেওয়া' },
  { phrase: 'reach a decision', tag: 'Collocation', bangla: 'সিদ্ধান্তে পৌঁছানো' },
  { phrase: 'pay attention', tag: 'Collocation', bangla: 'মনোযোগ দেওয়া' },
  { phrase: 'bear fruit', tag: 'Idiom', bangla: 'সফল হওয়া / ফলপ্রসূ হওয়া' },
  { phrase: 'pose a threat', tag: 'Collocation', bangla: 'হুমকি সৃষ্টি করা' },
  { phrase: 'play a role', tag: 'Collocation', bangla: 'ভূমিকা রাখা' },
  { phrase: 'take into account', tag: 'Idiom', bangla: 'বিবেচনায় নেওয়া' },
  { phrase: 'bridge the gap', tag: 'Idiom', bangla: 'ব্যবধান কমানো' },
  { phrase: 'pave the way', tag: 'Idiom', bangla: 'পথ সুগম করা' },
  { phrase: 'shed light on', tag: 'Idiom', bangla: 'আলোকপাত করা / স্পষ্ট করা' },
  { phrase: 'raise concerns', tag: 'Collocation', bangla: 'উদ্বেগ প্রকাশ করা' },
  { phrase: 'take measures', tag: 'Collocation', bangla: 'পদক্ষেপ নেওয়া' },
  { phrase: 'address the issue', tag: 'Collocation', bangla: 'সমস্যাটি মোকাবিলা করা' },
  { phrase: 'foster growth', tag: 'Collocation', bangla: 'উন্নয়ন বা প্রবৃদ্ধি ত্বরান্বিত করা' },
  { phrase: 'hold accountable', tag: 'Collocation', bangla: 'জবাবদিহি নিশ্চিত করা' },
  { phrase: 'make progress', tag: 'Collocation', bangla: 'অগ্রগতি করা' },
  { phrase: 'make an effort', tag: 'Collocation', bangla: 'প্রচেষ্টা চালানো' },
  { phrase: 'face a challenge', tag: 'Collocation', bangla: 'চ্যালেঞ্জের মুখোমুখি হওয়া' },
  { phrase: 'overcome a challenge', tag: 'Collocation', bangla: 'চ্যালেঞ্জ জয় করা' },

  // Phrasal Verbs & Appropriate Prepositions
  { phrase: 'take over', tag: 'Phrasal Verb', bangla: 'দায়িত্ব গ্রহণ করা / দখল করা' },
  { phrase: 'step down', tag: 'Phrasal Verb', bangla: 'পদত্যাগ করা / দায়িত্ব ছেড়ে দেওয়া' },
  { phrase: 'give in', tag: 'Phrasal Verb', bangla: 'হার মানা / নতি স্বীকার করা' },
  { phrase: 'hold on', tag: 'Phrasal Verb', bangla: 'অপেক্ষা করা / আঁকড়ে ধরা' },
  { phrase: 'keep up', tag: 'Phrasal Verb', bangla: 'বজায় রাখা / তাল মিলিয়ে চলা' },
  { phrase: 'put off', tag: 'Phrasal Verb', bangla: 'স্থগিত করা / পিছিয়ে দেওয়া' },
  { phrase: 'set off', tag: 'Phrasal Verb', bangla: 'যাত্রা শুরু করা / সূত্রপাত করা' },
  { phrase: 'turn down', tag: 'Phrasal Verb', bangla: 'প্রত্যাখ্যান করা / কমানো' },
  { phrase: 'work out', tag: 'Phrasal Verb', bangla: 'সমাধান বের করা / সফল হওয়া' },
  { phrase: 'stick around', tag: 'Phrasal Verb', bangla: 'আশেপাশে থাকা / থেকে যাওয়া' },
  { phrase: 'pore over', tag: 'Phrasal Verb', bangla: 'মনোযোগ দিয়ে পড়া / খতিয়ে দেখা' },
  { phrase: 'crack down on', tag: 'Phrasal Verb', bangla: 'কঠোর ব্যবস্থা নেওয়া / দমন করা' },
  { phrase: 'crack down', tag: 'Phrasal Verb', bangla: 'কঠোর অভিযান বা দমন চালানো' },
  { phrase: 'scale back', tag: 'Phrasal Verb', bangla: 'কমিয়ে আনা / সীমিত করা' },
  { phrase: 'roll out', tag: 'Phrasal Verb', bangla: 'চালু করা / আনুষ্ঠানিকভাবে প্রকাশ করা' },
  { phrase: 'ramp up', tag: 'Phrasal Verb', bangla: 'বাড়ানো / জোরদার করা' },
  { phrase: 'slow down', tag: 'Phrasal Verb', bangla: 'ধীর হওয়া / গতি কমানো' },
  { phrase: 'cut back', tag: 'Phrasal Verb', bangla: 'খরচ বা পরিমাণ কমানো' },
  { phrase: 'point out', tag: 'Phrasal Verb', bangla: 'চিহ্নিত করা / উল্লেখ করা' },
  { phrase: 'set up', tag: 'Phrasal Verb', bangla: 'প্রতিষ্ঠা করা / গড়ে তোলা' },
  { phrase: 'look into', tag: 'Phrasal Verb', bangla: 'তদন্ত করা / খতিয়ে দেখা' },
  { phrase: 'come up with', tag: 'Phrasal Verb', bangla: 'উদ্ভাবন করা / প্রস্তাব আনা' },
  { phrase: 'end up', tag: 'Phrasal Verb', bangla: 'অবশেষে পৌঁছানো / পরিণতি হওয়া' },
  { phrase: 'give up', tag: 'Phrasal Verb', bangla: 'ছেড়ে দেওয়া / হাল ছেড়ে দেওয়া' },
  { phrase: 'break out', tag: 'Phrasal Verb', bangla: 'হঠাৎ ছড়িয়ে পড়া / শুরু হওয়া' },
  { phrase: 'call for', tag: 'Phrasal Verb', bangla: 'দাবি জানানো / আহ্বান করা' },
  { phrase: 'focus on', tag: 'Preposition', bangla: 'মনোযোগ দেওয়া / গুরুত্ব আরোপ করা' },
  { phrase: 'result in', tag: 'Phrasal Verb', bangla: 'পরিণতি ঘটানো / ফলে সৃষ্টি হওয়া' },
  { phrase: 'lead to', tag: 'Phrasal Verb', bangla: 'দিকে নিয়ে যাওয়া / কারণ হওয়া' },
  { phrase: 'account for', tag: 'Phrasal Verb', bangla: 'ব্যাখ্যা দেওয়া / অংশ হওয়া' },
  { phrase: 'rule out', tag: 'Phrasal Verb', bangla: 'নাকচ করা / সম্ভাবনা বাদ দেওয়া' },
  { phrase: 'put forward', tag: 'Phrasal Verb', bangla: 'প্রস্তাব বা যুক্তি পেশ করা' },
  { phrase: 'in the wake of', tag: 'Idiom', bangla: 'কোনো ঘটনার পরপরই / ফলস্বরূপ' },
  { phrase: 'in defiance of', tag: 'Preposition', bangla: 'অমান্য করে / উপেক্ষা করে' },
  { phrase: 'as a result of', tag: 'Preposition', bangla: 'ফলে / কারণে' },
  { phrase: 'in compliance with', tag: 'Preposition', bangla: 'মেনে চলে / অনুসারে' },
  { phrase: 'in spite of', tag: 'Preposition', bangla: 'সত্ত্বেও' },
  { phrase: 'on behalf of', tag: 'Preposition', bangla: 'পক্ষে / প্রতিনিধি হিসেবে' },
  { phrase: 'by means of', tag: 'Preposition', bangla: 'মাধ্যমে / উপায়ে' },
  { phrase: 'on the brink of', tag: 'Idiom', bangla: 'দ্বারপ্রান্তে / কিনারায়' },
  { phrase: 'in the long run', tag: 'Idiom', bangla: 'পরিণামে / দীর্ঘমেয়াদে' },
  { phrase: 'come to terms with', tag: 'Idiom', bangla: 'মেনে নেওয়া / মানিয়ে নেওয়া' },
  { phrase: 'abide by', tag: 'Phrasal Verb', bangla: 'মেনে চলা' },
  { phrase: 'depend on', tag: 'Preposition', bangla: 'নির্ভর করা' },
  { phrase: 'rely on', tag: 'Preposition', bangla: 'ভরসা বা নির্ভর করা' },
  { phrase: 'interested in', tag: 'Preposition', bangla: 'আগ্রহী' },
  { phrase: 'aware of', tag: 'Preposition', bangla: 'সচেতন / অবগত' },
  { phrase: 'comply with', tag: 'Preposition', bangla: 'সম্মত হওয়া / মেনে চলা' },
  { phrase: 'cope with', tag: 'Phrasal Verb', bangla: 'সামলে নেওয়া / মানিয়ে নেওয়া' },
  { phrase: 'stem from', tag: 'Phrasal Verb', bangla: 'উদ্ভূত হওয়া / জন্ম নেওয়া' },
  { phrase: 'carry out', tag: 'Phrasal Verb', bangla: 'বাস্তবায়ন বা সম্পন্ন করা' },
  { phrase: 'bring about', tag: 'Phrasal Verb', bangla: 'ঘটানো / বয়ে আনা' },
  { phrase: 'back down', tag: 'Phrasal Verb', bangla: 'পিছু হটা / দাবি ত্যাগ করা' },
  { phrase: 'settle in', tag: 'Phrasal Verb', bangla: 'থিতু হওয়া / মানিয়ে নেওয়া' },
  { phrase: 'turn out', tag: 'Phrasal Verb', bangla: 'প্রমাণিত হওয়া / পরিণতি পাওয়া' },
  { phrase: 'get over', tag: 'Phrasal Verb', bangla: 'কাটিয়ে ওঠা' },
  { phrase: 'at stake', tag: 'Idiom', bangla: 'ঝুঁকির মুখে / বিপন্ন' },
  { phrase: 'by and large', tag: 'Idiom', bangla: 'সামগ্রিকভাবে / মোটের ওপর' },
  { phrase: 'part and parcel', tag: 'Idiom', bangla: 'অবিচ্ছেদ্য অংশ' },
  { phrase: 'pros and cons', tag: 'Idiom', bangla: 'সুবিধা ও অসুবিধা' },
  { phrase: 'hand in hand', tag: 'Idiom', bangla: 'হাতে হাত রেখে / একসাথে' },
  { phrase: 'once in a blue moon', tag: 'Idiom', bangla: 'কদাচিৎ / খুব কমই' },
  { phrase: 'clamp down on', tag: 'Phrasal Verb', bangla: 'কঠোর ব্যবস্থা নেওয়া / দমন করা' },
  { phrase: 'clamp down', tag: 'Phrasal Verb', bangla: 'কঠোর নিয়ন্ত্রণ বা দমন চালানো' },
  { phrase: 'break into', tag: 'Phrasal Verb', bangla: 'হঠাৎ শুরু করা / ভেঙে ঢোকা / টাকা খরচ শুরু করা' },
  { phrase: 'head out', tag: 'Phrasal Verb', bangla: 'রওনা হওয়া / বেরিয়ে পড়া' },
  { phrase: 'lock on', tag: 'Phrasal Verb', bangla: 'লক্ষ্য স্থির করা / নিবদ্ধ করা' },
  { phrase: 'switch off', tag: 'Phrasal Verb', bangla: 'বন্ধ করা / মনোযোগ সরিয়ে নেওয়া' },
  { phrase: 'flood of', tag: 'Collocation', bangla: 'ঢল / প্রবল প্রবাহ / অজস্র ধারা' },
  { phrase: 'wave of', tag: 'Collocation', bangla: 'ঢেউ / প্রবল জোয়ার' },
  { phrase: 'spark concern', tag: 'Collocation', bangla: 'উদ্বেগ সৃষ্টি করা' },
  { phrase: 'spark outrage', tag: 'Collocation', bangla: 'তীব্র ক্ষোভ সৃষ্টি করা' },
  { phrase: 'draw criticism', tag: 'Collocation', bangla: 'সমালোচনার মুখে পড়া' },
  { phrase: 'turn into', tag: 'Phrasal Verb', bangla: 'পরিণত হওয়া / রূপান্তরিত হওয়া' },
  { phrase: 'shut down', tag: 'Phrasal Verb', bangla: 'বন্ধ করে দেওয়া' },
  { phrase: 'step up', tag: 'Phrasal Verb', bangla: 'জোরদার করা / এগিয়ে আসা' },
  { phrase: 'look forward to', tag: 'Phrasal Verb', bangla: 'আগ্রহ নিয়ে অপেক্ষা করা' },
  { phrase: 'put up with', tag: 'Phrasal Verb', bangla: 'সহ্য করা / মেনে নেওয়া' },
  { phrase: 'run out of', tag: 'Phrasal Verb', bangla: 'শেষ হয়ে যাওয়া / ফুরিয়ে যাওয়া' },
  { phrase: 'bring up', tag: 'Phrasal Verb', bangla: 'উত্থাপন করা / লালনপালন করা' },
  { phrase: 'carry on', tag: 'Phrasal Verb', bangla: 'চালিয়ে যাওয়া' },
  { phrase: 'figure out', tag: 'Phrasal Verb', bangla: 'বুঝে ওঠা / সমাধান করা' },
  { phrase: 'cut off', tag: 'Phrasal Verb', bangla: 'বিচ্ছিন্ন করা / বন্ধ করে দেওয়া' },
  { phrase: 'hand over', tag: 'Phrasal Verb', bangla: 'হস্তান্তর করা' },
  { phrase: 'break down', tag: 'Phrasal Verb', bangla: 'ভেঙে পড়া / বিকল হওয়া' },
  { phrase: 'pass away', tag: 'Phrasal Verb', bangla: 'মারা যাওয়া' },
  { phrase: 'give away', tag: 'Phrasal Verb', bangla: 'বিতরণ করা / গোপন তথ্য ফাঁস করা' },
  { phrase: 'take off', tag: 'Phrasal Verb', bangla: 'খুলে ফেলা / উড্ডয়ন করা / দ্রুত সাফল্য পাওয়া' },
  { phrase: 'take up', tag: 'Phrasal Verb', bangla: 'শুরু করা / গ্রহণ করা' },
  { phrase: 'turn up', tag: 'Phrasal Verb', bangla: 'হাজির হওয়া / পাওয়া যাওয়া' },
  { phrase: 'hold back', tag: 'Phrasal Verb', bangla: 'আটকে রাখা / সংযত রাখা' },
  { phrase: 'lay off', tag: 'Phrasal Verb', bangla: 'ছাঁটাই করা' },
  { phrase: 'phase out', tag: 'Phrasal Verb', bangla: 'ধাপে ধাপে তুলে নেওয়া' },
  { phrase: 'zero in on', tag: 'Phrasal Verb', bangla: 'লক্ষ্য স্থির করা / কেন্দ্রীভূত করা' },
  { phrase: 'deal with', tag: 'Phrasal Verb', bangla: 'মোকাবিলা করা / সামলানো' },
  { phrase: 'call off', tag: 'Phrasal Verb', bangla: 'বাতিল করা' },
  { phrase: 'find out', tag: 'Phrasal Verb', bangla: 'খুঁজে বের করা / জানতে পারা' },
  { phrase: 'make up', tag: 'Phrasal Verb', bangla: 'গঠন করা / মনগড়া বানানো / মিটমাট করা' },
  { phrase: 'pick up', tag: 'Phrasal Verb', bangla: 'তুলে নেওয়া / শেখা / গতি পাওয়া' },
  { phrase: 'set aside', tag: 'Phrasal Verb', bangla: 'আলাদা করে রাখা / নাকচ করা' },
  { phrase: 'wipe out', tag: 'Phrasal Verb', bangla: 'নিশ্চিহ্ন করা / মুছে ফেলা' },
  { phrase: 'stamp out', tag: 'Phrasal Verb', bangla: 'নির্মূল করা / দমন করা' },
  { phrase: 'rein in', tag: 'Phrasal Verb', bangla: 'লাগাম টানা / নিয়ন্ত্রণ করা' },
  { phrase: 'bear in mind', tag: 'Idiom', bangla: 'মনে রাখা / বিবেচনায় রাখা' },
  { phrase: 'strike a deal', tag: 'Collocation', bangla: 'চুক্তিতে পৌঁছানো' },
  { phrase: 'make ends meet', tag: 'Idiom', bangla: 'কোনোমতে সংসার চালানো' },
]

// Sort longest word-count/char-length first so multi-word matches take precedence
const SORTED_LEXICON = [...PHRASE_LEXICON].map(entry => ({
  entry,
  words: entry.phrase.toLowerCase().split(/\s+/),
})).sort((a, b) => b.words.length - a.words.length || b.entry.phrase.length - a.entry.phrase.length)

export interface TextPhraseMatch {
  start: number
  end: number
  entry: PhraseEntry
}

interface TokenSpan {
  lower: string
  lemmas: string[]
  start: number
  end: number
}

export function findPhrasesInText(text: string): TextPhraseMatch[] {
  const tokens: TokenSpan[] = []
  const tokenRe = /[a-zA-Z0-9'\u2018\u2019-]+/g
  let m: RegExpExecArray | null
  while ((m = tokenRe.exec(text)) !== null) {
    const lower = m[0].toLowerCase()
    tokens.push({
      lower,
      lemmas: getLemmaCandidates(lower),
      start: m.index,
      end: m.index + m[0].length,
    })
  }

  const matches: TextPhraseMatch[] = []

  for (const { entry, words } of SORTED_LEXICON) {
    const len = words.length
    if (len === 0 || tokens.length < len) continue

    for (let i = 0; i <= tokens.length - len; i++) {
      let matched = true
      for (let j = 0; j < len; j++) {
        const tok = tokens[i + j]
        if (j > 0) {
          const between = text.slice(tokens[i + j - 1].end, tok.start)
          if (!/^\s+$/.test(between)) {
            matched = false
            break
          }
        }
        const targetWord = words[j]
        const wordMatches =
          j === 0 ? tok.lemmas.includes(targetWord) : tok.lower === targetWord
        if (!wordMatches) {
          matched = false
          break
        }
      }

      if (matched) {
        const start = tokens[i].start
        const end = tokens[i + len - 1].end
        const overlaps = matches.some(existing => start < existing.end && end > existing.start)
        if (!overlaps) {
          matches.push({ start, end, entry })
        }
      }
    }
  }

  return matches.sort((a, b) => a.start - b.start)
}

const DYNAMIC_PHRASAL_PARTICLE_RE =
  'up|down|out|off|away|back|into|over|around|through|aside|forward|together|apart|upon'
const DYNAMIC_PHRASAL_PREP_RE = 'on|to|with|for|of|from'

/**
 * Detects an unseen phrasal verb (e.g. "clamps down on", "broke into") around the
 * tapped word inside its sentence when PHRASE_LEXICON did not already match it.
 */
export function detectDynamicPhrasalVerb(
  rawWord: string,
  contextSentence?: string | null,
): string | null {
  const clean = rawWord.trim().toLowerCase()
  if (!contextSentence || clean.length < 3) return null
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(
    `\\b(${escaped})\\s+(${DYNAMIC_PHRASAL_PARTICLE_RE})(?:\\s+(${DYNAMIC_PHRASAL_PREP_RE}))?\\b`,
    'i',
  )
  const m = re.exec(contextSentence)
  if (!m) return null
  const lemmas = getLemmaCandidates(clean)
  const baseVerb = lemmas.find(c => c !== clean && !clean.endsWith('ing')) || clean
  const verbToken = clean.endsWith('s') && lemmas[1] ? lemmas[1] : baseVerb
  return [verbToken, m[2].toLowerCase(), m[3]?.toLowerCase()].filter(Boolean).join(' ')
}

/**
 * Splits a long English sentence into 2–5 natural SVO/clause chunks
 * so Bangla (SOV) readers can parse complex sentences without grammar rules.
 */
export function chunkEnglishSentence(sentence: string): string[] {
  const trimmed = sentence.trim()
  if (!trimmed) return []

  // Insert split markers before natural clause/phrase boundaries
  const marked = trimmed
    .replace(/([,;:])\s+/g, '$1|||')
    .replace(
      /\s+(because|although|though|whereas|while|unless|until|since|whenever|however|moreover|therefore|despite|amid|as\s+a\s+result\s+of|in\s+the\s+wake\s+of|in\s+order\s+to)\s+/gi,
      '|||$1 '
    )
    .replace(/\s+(and|but|yet|so)\s+(?=[a-zA-Z]{2,}\s+[a-zA-Z]{2,})/g, '|||$1 ')
    .replace(/\s+(to\s+(?:mitigate|curb|address|reduce|improve|ensure|build|create|protect|prevent|achieve|boost))\s+/gi, '|||$1 ')

  const rawChunks = marked
    .split('|||')
    .map(c => c.trim())
    .filter(Boolean)

  // Merge tiny fragments (< 3 words) with adjacent chunks for clean readability
  const merged: string[] = []
  for (const chunk of rawChunks) {
    const wordCount = chunk.split(/\s+/).length
    if (merged.length > 0 && wordCount < 3) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${chunk}`
    } else {
      merged.push(chunk)
    }
  }

  // If still just 1 long chunk (> 12 words), split gently near the middle on a preposition
  if (merged.length === 1) {
    const words = merged[0].split(/\s+/)
    if (words.length > 12) {
      const mid = Math.floor(words.length / 2)
      const prepSet = new Set(['in', 'on', 'at', 'for', 'with', 'by', 'from', 'of', 'into', 'across'])
      let splitIdx = -1
      for (let offset = 0; offset <= 4; offset++) {
        if (mid + offset < words.length - 2 && prepSet.has(words[mid + offset].toLowerCase())) {
          splitIdx = mid + offset
          break
        }
        if (mid - offset > 2 && prepSet.has(words[mid - offset].toLowerCase())) {
          splitIdx = mid - offset
          break
        }
      }
      if (splitIdx !== -1) {
        return [words.slice(0, splitIdx).join(' '), words.slice(splitIdx).join(' ')]
      }
    }
  }

  return merged
}
