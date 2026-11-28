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
]

// Sort longest first so multi-word matches take precedence
const SORTED_LEXICON = [...PHRASE_LEXICON].sort((a, b) => b.phrase.length - a.phrase.length)

export interface TextPhraseMatch {
  start: number
  end: number
  entry: PhraseEntry
}

export function findPhrasesInText(text: string): TextPhraseMatch[] {
  const lower = text.toLowerCase()
  const matches: TextPhraseMatch[] = []

  for (const entry of SORTED_LEXICON) {
    const target = entry.phrase.toLowerCase()
    let searchFrom = 0
    while (searchFrom < lower.length) {
      const idx = lower.indexOf(target, searchFrom)
      if (idx === -1) break

      const beforeOk = idx === 0 || !/[a-zA-Z0-9'-]/.test(lower[idx - 1])
      const end = idx + target.length
      const afterOk = end === lower.length || !/[a-zA-Z0-9'-]/.test(lower[end])

      if (beforeOk && afterOk) {
        const overlaps = matches.some(m => idx < m.end && end > m.start)
        if (!overlaps) {
          matches.push({ start: idx, end, entry })
        }
      }
      searchFrom = idx + target.length
    }
  }

  return matches.sort((a, b) => a.start - b.start)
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
