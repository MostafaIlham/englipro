// High-frequency core English words & lemmas so chapter difficulty badges count only uncommon/hard words
const COMMON_WORDS = new Set([
  'about', 'above', 'across', 'after', 'again', 'against', 'almost', 'alone', 'along', 'already',
  'also', 'although', 'always', 'among', 'amount', 'another', 'answer', 'anyone', 'anything', 'anyway',
  'around', 'asked', 'asking', 'available', 'became', 'because', 'become', 'becomes', 'becoming', 'before',
  'began', 'begin', 'beginning', 'begins', 'behind', 'being', 'believe', 'below', 'between', 'beyond',
  'black', 'board', 'books', 'brought', 'build', 'building', 'built', 'business', 'called', 'calling',
  'cannot', 'carried', 'carry', 'cause', 'center', 'certain', 'change', 'changed', 'changes', 'changing',
  'chapter', 'check', 'child', 'children', 'class', 'clear', 'clearly', 'close', 'closed', 'comes',
  'coming', 'common', 'company', 'complete', 'completely', 'consider', 'control', 'could', 'country', 'course',
  'cover', 'create', 'created', 'daily', 'death', 'decide', 'decided', 'deeply', 'different', 'difficult',
  'doing', 'doors', 'down', 'dream', 'drive', 'during', 'early', 'earth', 'easier', 'easily',
  'effect', 'effects', 'effort', 'eight', 'either', 'else', 'empty', 'ended', 'energy', 'enjoy',
  'enough', 'enter', 'entire', 'especially', 'even', 'evening', 'event', 'events', 'every', 'everyone',
  'everything', 'example', 'except', 'expect', 'experience', 'explain', 'extra', 'faced', 'faces',
  'facing', 'facts', 'failed', 'family', 'father', 'feeling', 'feels', 'field', 'fifty', 'fight',
  'figure', 'final', 'finally', 'finding', 'finds', 'first', 'floor', 'focus', 'follow', 'followed',
  'following', 'forced', 'forces', 'forget', 'forgot', 'formed', 'forms', 'forty', 'forward', 'found',
  'four', 'fourth', 'frame', 'friends', 'front', 'fully', 'further', 'future', 'games', 'gave',
  'general', 'getting', 'given', 'gives', 'giving', 'going', 'great', 'greater', 'green', 'ground',
  'group', 'groups', 'growing', 'grown', 'growth', 'guess', 'habit', 'habits', 'hands', 'happen',
  'happened', 'happens', 'happy', 'having', 'heads', 'heard', 'heart', 'heavy', 'helped', 'helpful',
  'helping', 'helps', 'higher', 'himself', 'history', 'holding', 'holds', 'hours', 'house', 'however',
  'human', 'hundred', 'ideas', 'image', 'important', 'improve', 'improved', 'improvement', 'include', 'including',
  'increase', 'indeed', 'inside', 'instead', 'interest', 'interested', 'interesting', 'issue', 'issues', 'itself',
  'keeping', 'keeps', 'killed', 'kinds', 'knew', 'knowing', 'known', 'knows', 'large', 'larger',
  'later', 'latest', 'laugh', 'learn', 'learned', 'learning', 'least', 'leave', 'leaving', 'level',
  'levels', 'light', 'liked', 'likely', 'likes', 'limit', 'lines', 'listen', 'little', 'lived',
  'lives', 'living', 'local', 'longer', 'looked', 'looking', 'looks', 'losing', 'lower', 'machine',
  'mainly', 'major', 'makes', 'making', 'manage', 'manner', 'march', 'market', 'matter', 'matters',
  'maybe', 'meaning', 'means', 'meant', 'member', 'members', 'memory', 'mental', 'method', 'middle',
  'might', 'miles', 'million', 'minds', 'minute', 'minutes', 'model', 'moment', 'moments', 'money',
  'month', 'months', 'morning', 'mostly', 'mother', 'mouth', 'moved', 'moves', 'moving', 'music',
  'myself', 'named', 'names', 'natural', 'nature', 'nearly', 'necessary', 'needed', 'needs', 'never',
  'newer', 'night', 'north', 'noted', 'notes', 'nothing', 'notice', 'noticed', 'number', 'numbers',
  'object', 'obvious', 'occur', 'offer', 'office', 'often', 'older', 'oldest', 'opened', 'opening',
  'opens', 'order', 'other', 'others', 'outside', 'overall', 'pages', 'paper', 'parent', 'parents',
  'parts', 'party', 'passed', 'passes', 'pattern', 'patterns', 'people', 'percent', 'perfect', 'perhaps',
  'period', 'person', 'personal', 'phone', 'photo', 'physical', 'picked', 'picture', 'piece', 'place',
  'placed', 'places', 'plain', 'plans', 'plant', 'played', 'player', 'players', 'playing', 'plays',
  'please', 'point', 'pointed', 'points', 'poor', 'popular', 'position', 'possible', 'power', 'practice',
  'present', 'press', 'pretty', 'price', 'private', 'probably', 'problem', 'problems', 'process', 'produce',
  'product', 'program', 'project', 'protect', 'prove', 'proved', 'provide', 'public', 'pulled', 'purpose',
  'pushed', 'putting', 'question', 'questions', 'quick', 'quickly', 'quiet', 'quite', 'rather', 'reach',
  'reached', 'reading', 'reads', 'ready', 'really', 'reason', 'reasons', 'receive', 'received', 'recent',
  'recently', 'record', 'reduce', 'region', 'regular', 'related', 'remain', 'remained', 'remember', 'remove',
  'repeat', 'repeated', 'replace', 'report', 'require', 'research', 'respect', 'response', 'result', 'results',
  'return', 'returned', 'right', 'river', 'rooms', 'round', 'routine', 'rules', 'running', 'safety',
  'saying', 'says', 'scale', 'scene', 'school', 'science', 'score', 'search', 'season', 'second',
  'section', 'seems', 'select', 'selling', 'sense', 'sentence', 'series', 'serious', 'serve', 'service',
  'seven', 'several', 'shape', 'share', 'shared', 'short', 'should', 'showed', 'showing', 'shown',
  'shows', 'sides', 'simple', 'simply', 'since', 'single', 'sister', 'sitting', 'situation', 'sixty',
  'sleep', 'slight', 'slowly', 'small', 'smaller', 'smile', 'social', 'society', 'someone', 'something',
  'sometimes', 'sound', 'sounds', 'source', 'south', 'space', 'speak', 'speaking', 'special', 'specific',
  'spend', 'spent', 'spoke', 'sport', 'sports', 'spread', 'spring', 'stage', 'stand', 'standing',
  'stands', 'start', 'started', 'starting', 'starts', 'state', 'stated', 'states', 'status', 'stayed',
  'steps', 'still', 'stock', 'stood', 'stopped', 'stops', 'store', 'stories', 'story', 'strange',
  'street', 'strong', 'student', 'students', 'studied', 'studies', 'study', 'stuff', 'style', 'subject',
  'success', 'sudden', 'suddenly', 'suggest', 'summer', 'support', 'suppose', 'surface', 'system', 'systems',
  'table', 'taken', 'takes', 'taking', 'talked', 'talking', 'talks', 'taught', 'teach', 'teacher',
  'teams', 'telling', 'tells', 'terms', 'tested', 'thank', 'thanks', 'their', 'theirs', 'them',
  'themselves', 'there', 'these', 'thing', 'things', 'think', 'thinking', 'thinks', 'third', 'thirty',
  'those', 'though', 'thought', 'thoughts', 'thousand', 'three', 'through', 'throughout', 'throw', 'thrown',
  'times', 'today', 'together', 'tonight', 'total', 'touch', 'toward', 'towards', 'track', 'trade',
  'train', 'trained', 'training', 'travel', 'treat', 'tried', 'tries', 'trouble', 'truly', 'trust',
  'truth', 'trying', 'turned', 'turning', 'turns', 'twenty', 'twice', 'types', 'under', 'understand',
  'union', 'until', 'upper', 'using', 'usual', 'usually', 'value', 'values', 'various', 'version',
  'video', 'views', 'visit', 'voice', 'waiting', 'waited', 'walks', 'walked', 'walking', 'walls',
  'wanted', 'wants', 'watch', 'watched', 'water', 'weeks', 'weight', 'where', 'whether', 'which',
  'while', 'white', 'whole', 'whose', 'window', 'winter', 'within', 'without', 'woman', 'women',
  'wonder', 'words', 'worked', 'working', 'works', 'world', 'worry', 'worse', 'worst', 'worth',
  'would', 'write', 'writer', 'writes', 'writing', 'written', 'wrong', 'wrote', 'years', 'young',
  'yourself',
])

function stripCommonSuffix(word: string): string {
  if (word.endsWith('ies') && word.length > 5) return word.slice(0, -3) + 'y'
  if (word.endsWith('ing') && word.length > 6) return word.slice(0, -3)
  if (word.endsWith('ed') && word.length > 5) return word.slice(0, -2)
  if (word.endsWith('ly') && word.length > 5) return word.slice(0, -2)
  if (word.endsWith('s') && word.length > 4) return word.slice(0, -1)
  return word
}

/**
 * Counts unique uncommon words (>= 6 letters, outside common core vocabulary and user's saved words).
 */
export function countUncommonWords(text: string, savedWords: Set<string>): number {
  const tokens = text.toLowerCase().match(/\b[a-z]{6,}\b/g) || []
  const uncommon = new Set<string>()
  for (const t of tokens) {
    if (savedWords.has(t) || COMMON_WORDS.has(t)) continue
    const stem = stripCommonSuffix(t)
    if (savedWords.has(stem) || COMMON_WORDS.has(stem)) continue
    uncommon.add(t)
  }
  return uncommon.size
}
