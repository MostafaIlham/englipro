/**
 * Lightweight client-side English lemmatizer and Bangla validation helpers.
 * Used before external APIs so inflected forms match curated dictionary rows
 * at zero API cost for both guests and logged-in learners.
 */

const IRREGULAR_LEMMAS: Record<string, string> = {
  // Irregular verbs
  am: 'be',
  is: 'be',
  are: 'be',
  was: 'be',
  were: 'be',
  been: 'be',
  being: 'be',
  has: 'have',
  had: 'have',
  having: 'have',
  does: 'do',
  did: 'do',
  done: 'do',
  doing: 'do',
  went: 'go',
  gone: 'go',
  goes: 'go',
  came: 'come',
  saw: 'see',
  seen: 'see',
  took: 'take',
  taken: 'take',
  made: 'make',
  got: 'get',
  gotten: 'get',
  gave: 'give',
  given: 'give',
  found: 'find',
  thought: 'think',
  told: 'tell',
  became: 'become',
  left: 'leave',
  felt: 'feel',
  brought: 'bring',
  began: 'begin',
  begun: 'begin',
  kept: 'keep',
  held: 'hold',
  wrote: 'write',
  written: 'write',
  stood: 'stand',
  heard: 'hear',
  meant: 'mean',
  met: 'meet',
  ran: 'run',
  paid: 'pay',
  sat: 'sit',
  spoke: 'speak',
  spoken: 'speak',
  led: 'lead',
  grew: 'grow',
  grown: 'grow',
  lost: 'lose',
  fell: 'fall',
  fallen: 'fall',
  sent: 'send',
  built: 'build',
  understood: 'understand',
  drew: 'draw',
  drawn: 'draw',
  broke: 'break',
  broken: 'break',
  spent: 'spend',
  rose: 'rise',
  risen: 'rise',
  drove: 'drive',
  driven: 'drive',
  wore: 'wear',
  worn: 'wear',
  chose: 'choose',
  chosen: 'choose',
  knew: 'know',
  known: 'know',
  flew: 'fly',
  flown: 'fly',
  threw: 'throw',
  thrown: 'throw',
  caught: 'catch',
  taught: 'teach',
  bought: 'buy',
  fought: 'fight',
  sought: 'seek',
  sold: 'sell',
  won: 'win',
  hung: 'hang',
  struck: 'strike',
  held_back: 'hold',
  forgot: 'forget',
  forgotten: 'forget',
  forgave: 'forgive',
  forgiven: 'forgive',
  hid: 'hide',
  hidden: 'hide',
  bit: 'bite',
  bitten: 'bite',
  ate: 'eat',
  eaten: 'eat',
  drank: 'drink',
  drunk: 'drink',
  sang: 'sing',
  sung: 'sing',
  swam: 'swim',
  swum: 'swim',
  shook: 'shake',
  shaken: 'shake',
  stole: 'steal',
  stolen: 'steal',
  tore: 'tear',
  torn: 'tear',
  woke: 'wake',
  woken: 'wake',
  bore: 'bear',
  borne: 'bear',
  proved: 'prove',
  proven: 'prove',
  shown: 'show',
  sown: 'sow',
  // Irregular nouns & comparatives
  children: 'child',
  men: 'man',
  women: 'woman',
  people: 'person',
  mice: 'mouse',
  geese: 'goose',
  teeth: 'tooth',
  feet: 'foot',
  oxen: 'ox',
  criteria: 'criterion',
  phenomena: 'phenomenon',
  analyses: 'analysis',
  crises: 'crisis',
  theses: 'thesis',
  hypotheses: 'hypothesis',
  data: 'datum',
  media: 'medium',
  indices: 'index',
  appendices: 'appendix',
  better: 'good',
  best: 'good',
  worse: 'bad',
  worst: 'bad',
  further: 'far',
  furthest: 'far',
  more: 'much',
  most: 'much',
  less: 'little',
  least: 'little',
}

export interface ContractionEntry {
  expanded: string
  bangla: string
  pos: string
}

export const CONTRACTION_ENTRIES: Record<string, ContractionEntry> = {
  "don't": { expanded: 'do not', bangla: 'করে না / করো না / করি না', pos: 'contraction' },
  "doesn't": { expanded: 'does not', bangla: 'করে না', pos: 'contraction' },
  "didn't": { expanded: 'did not', bangla: 'করেনি / করেননি', pos: 'contraction' },
  "isn't": { expanded: 'is not', bangla: 'নয় / নেই', pos: 'contraction' },
  "aren't": { expanded: 'are not', bangla: 'নয় / নেই', pos: 'contraction' },
  "wasn't": { expanded: 'was not', bangla: 'ছিল না', pos: 'contraction' },
  "weren't": { expanded: 'were not', bangla: 'ছিল না', pos: 'contraction' },
  "won't": { expanded: 'will not', bangla: 'করবে না / হবে না', pos: 'contraction' },
  "can't": { expanded: 'cannot', bangla: 'পারে না / অসম্ভব', pos: 'contraction' },
  "couldn't": { expanded: 'could not', bangla: 'পারেনি / পারত না', pos: 'contraction' },
  "wouldn't": { expanded: 'would not', bangla: 'করত না / চাইত না', pos: 'contraction' },
  "shouldn't": { expanded: 'should not', bangla: 'উচিত নয়', pos: 'contraction' },
  "mustn't": { expanded: 'must not', bangla: 'অবশ্যই করা উচিত নয়', pos: 'contraction' },
  "haven't": { expanded: 'have not', bangla: 'করিনি / নেই', pos: 'contraction' },
  "hasn't": { expanded: 'has not', bangla: 'করেনি / নেই', pos: 'contraction' },
  "hadn't": { expanded: 'had not', bangla: 'ছিল না / করেনি', pos: 'contraction' },
  "it's": { expanded: 'it is / it has', bangla: 'এটি হয় / এটার', pos: 'contraction' },
  "that's": { expanded: 'that is', bangla: 'সেটা হয় / অর্থাৎ', pos: 'contraction' },
  "there's": { expanded: 'there is', bangla: 'সেখানে আছে / রয়েছে', pos: 'contraction' },
  "here's": { expanded: 'here is', bangla: 'এখানে রয়েছে / এই যে', pos: 'contraction' },
  "what's": { expanded: 'what is', bangla: 'কী / কী হয়েছে', pos: 'contraction' },
  "who's": { expanded: 'who is', bangla: 'কে / কে আছেন', pos: 'contraction' },
  "they're": { expanded: 'they are', bangla: 'তারা হয় / তারা আছে', pos: 'contraction' },
  "we're": { expanded: 'we are', bangla: 'আমরা হই / আমরা আছি', pos: 'contraction' },
  "you're": { expanded: 'you are', bangla: 'তুমি / আপনারা', pos: 'contraction' },
  "i'm": { expanded: 'I am', bangla: 'আমি হই / আমি আছি', pos: 'contraction' },
  "i've": { expanded: 'I have', bangla: 'আমার আছে / আমি করেছি', pos: 'contraction' },
  "we've": { expanded: 'we have', bangla: 'আমাদের আছে / আমরা করেছি', pos: 'contraction' },
  "they've": { expanded: 'they have', bangla: 'তাদের আছে / তারা করেছে', pos: 'contraction' },
  "i'll": { expanded: 'I will', bangla: 'আমি করব', pos: 'contraction' },
  "we'll": { expanded: 'we will', bangla: 'আমরা করব', pos: 'contraction' },
  "they'll": { expanded: 'they will', bangla: 'তারা করবে', pos: 'contraction' },
  "you'll": { expanded: 'you will', bangla: 'তুমি করবে', pos: 'contraction' },
  "he's": { expanded: 'he is / he has', bangla: 'সে হয় / তার আছে', pos: 'contraction' },
  "she's": { expanded: 'she is / she has', bangla: 'সে হয় / তার আছে', pos: 'contraction' },
  "let's": { expanded: 'let us', bangla: 'চলো আমরা / আসুন আমরা', pos: 'contraction' },
}

export function normalizeWordToken(rawWord: string): string {
  const cleaned = rawWord
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '')
    .toLowerCase()
  if (cleaned.endsWith("'s") && !CONTRACTION_ENTRIES[cleaned]) {
    return cleaned.slice(0, -2)
  }
  return cleaned
}

const BENGALI_CHAR_RE = /[\u0980-\u09FF]/
const WARNING_TEXT_RE =
  /MYMEMORY WARNING|YOU USED ALL AVAILABLE|NEXT AVAILABLE IN|QUERY LENGTH LIMIT|INVALID LANGUAGE PAIR/i

/**
 * Returns true if the text contains at least one Bengali Unicode character.
 */
export function hasBengaliScript(text: string | null | undefined): boolean {
  if (!text) return false
  return BENGALI_CHAR_RE.test(text)
}

/**
 * Validates that a translation/meaning string is genuine Bengali text and not
 * an API quota warning, English definition, or echo of the source word.
 */
export function isValidBanglaMeaning(
  text: string | null | undefined,
  sourceWord?: string,
): boolean {
  if (!text) return false
  const trimmed = text.trim()
  if (!trimmed) return false
  if (WARNING_TEXT_RE.test(trimmed)) return false
  if (sourceWord && trimmed.toLowerCase() === sourceWord.trim().toLowerCase()) {
    return false
  }
  return hasBengaliScript(trimmed)
}

/**
 * Stricter validation for machine-translated single-word glosses (MyMemory / GTX).
 * Rejects garbled sentence fragments (e.g. ending with Bengali dari "।" or > 5 words).
 */
export function isValidMachineBanglaMeaning(
  text: string | null | undefined,
  sourceWord?: string,
): boolean {
  if (!isValidBanglaMeaning(text, sourceWord)) return false
  const trimmed = text!.trim()
  if (/[।.!?]$/.test(trimmed)) return false
  const wordCount = trimmed.split(/\s+/).length
  if (wordCount > 5 && !/[/,]/.test(trimmed)) return false
  return true
}

const BN_CONSONANT_MAP: Record<string, string> = {
  'ক': 'k', 'খ': 'k',
  'গ': 'g', 'ঘ': 'g',
  'ঙ': 'n', 'ং': 'n',
  'চ': 'c', 'ছ': 'c',
  'জ': 'j', 'ঝ': 'j', 'য': 'j', 'য়': 'y', '\u09DF': 'y',
  'ট': 't', 'ঠ': 't', 'ত': 't', 'থ': 't', 'ৎ': 't',
  'ড': 'd', 'ঢ': 'd', 'দ': 'd', 'ধ': 'd', 'ড়': 'r', '\u09DC': 'r', 'ঢ়': 'r', '\u09DD': 'r',
  'ণ': 'n', 'ন': 'n',
  'প': 'p', 'ফ': 'p',
  'ব': 'b', 'ভ': 'b',
  'ম': 'm',
  'র': 'r',
  'ল': 'l',
  'শ': 's', 'ষ': 's', 'স': 's',
  'হ': 'h',
}

function normalizeBanglaSkeleton(text: string): string {
  const prepped = text.normalize('NFC').replace(/\u09CD\u09AF/g, '')
  let out = ''
  for (const ch of prepped) {
    const mapped = BN_CONSONANT_MAP[ch]
    if (mapped && out[out.length - 1] !== mapped) {
      out += mapped
    }
  }
  return out
}

function normalizeEnglishSkeleton(word: string): string {
  const cleaned = word
    .trim()
    .toLowerCase()
    .replace(/ph/g, 'p')
    .replace(/tch/g, 'c')
    .replace(/ch/g, 'c')
    .replace(/sh/g, 's')
    .replace(/th/g, 't')
    .replace(/qu/g, 'k')
    .replace(/ck/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/[cq]/g, 'k')
    .replace(/[fv]/g, m => (m === 'f' ? 'p' : 'b'))
    .replace(/z/g, 's')
    .replace(/[aeiouwy'-]/g, '')

  let out = ''
  for (const ch of cleaned) {
    if (/[a-z]/.test(ch) && out[out.length - 1] !== ch) {
      out += ch
    }
  }
  return out
}

/**
 * Detects when a machine Bangla translation is likely just a phonetic
 * transliteration of the English word (e.g. "clamps" -> "ক্ল্যাম্প").
 */
export function isLikelyEnglishTransliteration(
  banglaText: string | null | undefined,
  englishWord: string | null | undefined,
): boolean {
  if (!banglaText || !englishWord) return false
  const firstSegment = banglaText.split(/[,;/()]/)[0]?.trim() || ''
  if (!firstSegment || /\s/.test(firstSegment)) return false

  const bnSkel = normalizeBanglaSkeleton(firstSegment)
  const enBase = englishWord.trim().toLowerCase().replace(/s$/, '')
  const enSkel = normalizeEnglishSkeleton(enBase)
  const enFullSkel = normalizeEnglishSkeleton(englishWord)

  if (bnSkel.length < 2 || enSkel.length < 2) return false
  return bnSkel === enSkel || bnSkel === enFullSkel
}

/**
 * Returns true when a raw token is purely numeric or too short/noisy to look up.
 */
export function shouldSkipLookupToken(raw: string | null | undefined): boolean {
  if (!raw) return true
  const trimmed = raw.trim()
  if (!trimmed) return true
  if (/^[\d.,:%$-]+$/.test(trimmed)) return true
  const cleaned = normalizeWordToken(trimmed)
  return cleaned.length < 2
}

/**
 * Generates ordered, deduplicated lowercase base-form candidates for a word.
 */
export function getLemmaCandidates(rawWord: string): string[] {
  const w = normalizeWordToken(rawWord)
  if (!w) return []

  const seen = new Set<string>()
  const add = (candidate: string) => {
    const c = candidate.trim().toLowerCase()
    if (c.length >= 2 && !seen.has(c)) {
      seen.add(c)
    }
  }

  add(w)

  if (IRREGULAR_LEMMAS[w]) {
    add(IRREGULAR_LEMMAS[w])
  }

  // Plural / 3rd-person singular (-ies, -ves, -es, -s)
  if (w.length > 4 && w.endsWith('ies')) {
    add(`${w.slice(0, -3)}y`)
  }
  if (w.length > 4 && w.endsWith('ves')) {
    add(`${w.slice(0, -3)}f`)
    add(`${w.slice(0, -3)}fe`)
  }
  if (w.length > 4 && /(ches|shes|sses|xes|zes)$/.test(w)) {
    add(w.slice(0, -2))
  }
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) {
    add(w.slice(0, -1))
  }

  // -ing forms (running -> run, making -> make, studying -> study)
  if (w.length > 5 && w.endsWith('ing')) {
    const stem = w.slice(0, -3)
    if (stem.endsWith('y')) {
      add(stem)
    }
    // dying -> die, lying -> lie
    if (stem.endsWith('y') && stem.length >= 2) {
      add(`${stem.slice(0, -1)}ie`)
    }
    // Doubled final consonant: running -> run, stopping -> stop
    if (
      stem.length >= 3 &&
      stem[stem.length - 1] === stem[stem.length - 2] &&
      !/[lsfz]$/.test(stem)
    ) {
      add(stem.slice(0, -1))
    }
    add(stem)
    add(`${stem}e`)
  }

  // -ed forms (mitigated -> mitigate, studied -> study, stopped -> stop)
  if (w.length > 4 && w.endsWith('ed')) {
    if (w.endsWith('ied') && w.length > 4) {
      add(`${w.slice(0, -3)}y`)
    }
    const stem = w.slice(0, -2)
    if (
      stem.length >= 3 &&
      stem[stem.length - 1] === stem[stem.length - 2] &&
      !/[lsfz]$/.test(stem)
    ) {
      add(stem.slice(0, -1))
    }
    add(stem)
    add(`${stem}e`)
  }

  // -ly adverbs (quickly -> quick, happily -> happy)
  if (w.length > 4 && w.endsWith('ly')) {
    if (w.endsWith('ily')) {
      add(`${w.slice(0, -3)}y`)
    }
    add(w.slice(0, -2))
  }

  // Comparatives / superlatives (-er, -est)
  if (w.length > 4 && w.endsWith('er')) {
    if (w.endsWith('ier')) add(`${w.slice(0, -3)}y`)
    const stem = w.slice(0, -2)
    add(stem)
    add(`${stem}e`)
  }
  if (w.length > 5 && w.endsWith('est')) {
    if (w.endsWith('iest')) add(`${w.slice(0, -4)}y`)
    const stem = w.slice(0, -3)
    add(stem)
    add(`${stem}e`)
  }

  return Array.from(seen)
}
