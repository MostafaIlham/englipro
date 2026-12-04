export interface StudioBookProgress {
  lastChapterIdx: number | null
  completedIdxs: number[]
}

export interface StoryBookProgress {
  chapterId: string | null
  chapterIndex: number | null
  readChapterIds: string[]
}

const STUDIO_PREFIX = 'englipro_studio_book_progress_'
const STORY_PREFIX = 'englipro_book_resume_'

export function readStudioBookProgress(bookId: string): StudioBookProgress {
  try {
    const raw = localStorage.getItem(`${STUDIO_PREFIX}${bookId}`)
    if (!raw) return { lastChapterIdx: null, completedIdxs: [] }
    const parsed = JSON.parse(raw) as Partial<StudioBookProgress>
    const lastChapterIdx =
      typeof parsed.lastChapterIdx === 'number' && Number.isFinite(parsed.lastChapterIdx)
        ? parsed.lastChapterIdx
        : null
    const completedIdxs = Array.isArray(parsed.completedIdxs)
      ? parsed.completedIdxs.filter(
          (n): n is number => typeof n === 'number' && Number.isFinite(n),
        )
      : []
    return { lastChapterIdx, completedIdxs }
  } catch {
    return { lastChapterIdx: null, completedIdxs: [] }
  }
}

export function recordStudioBookOpen(bookId: string, chapterIdx: number): void {
  try {
    const prev = readStudioBookProgress(bookId)
    localStorage.setItem(
      `${STUDIO_PREFIX}${bookId}`,
      JSON.stringify({
        lastChapterIdx: chapterIdx,
        completedIdxs: prev.completedIdxs,
      }),
    )
  } catch {
    // Ignore storage errors
  }
}

export function recordStudioBookComplete(bookId: string, chapterIdx: number): void {
  try {
    const prev = readStudioBookProgress(bookId)
    const nextSet = new Set(prev.completedIdxs)
    nextSet.add(chapterIdx)
    localStorage.setItem(
      `${STUDIO_PREFIX}${bookId}`,
      JSON.stringify({
        lastChapterIdx: prev.lastChapterIdx ?? chapterIdx,
        completedIdxs: Array.from(nextSet).sort((a, b) => a - b),
      }),
    )
  } catch {
    // Ignore storage errors
  }
}

export function readStoryBookProgress(sourceTitle: string): StoryBookProgress {
  try {
    const raw = localStorage.getItem(`${STORY_PREFIX}${encodeURIComponent(sourceTitle)}`)
    if (!raw) return { chapterId: null, chapterIndex: null, readChapterIds: [] }
    const parsed = JSON.parse(raw) as Partial<StoryBookProgress>
    const chapterId =
      typeof parsed.chapterId === 'string' && parsed.chapterId.trim()
        ? parsed.chapterId
        : null
    const chapterIndex =
      typeof parsed.chapterIndex === 'number' && Number.isFinite(parsed.chapterIndex)
        ? parsed.chapterIndex
        : null
    const readChapterIds = Array.isArray(parsed.readChapterIds)
      ? parsed.readChapterIds.filter((id): id is string => typeof id === 'string')
      : []
    if (chapterId && readChapterIds.length === 0) {
      readChapterIds.push(chapterId)
    }
    return { chapterId, chapterIndex, readChapterIds }
  } catch {
    return { chapterId: null, chapterIndex: null, readChapterIds: [] }
  }
}
