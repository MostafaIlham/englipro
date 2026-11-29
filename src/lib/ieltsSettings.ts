const KEY_TARGET = 'englipro_ielts_daily_target'
const KEY_NOTIF_ENABLED = 'englipro_ielts_notif_enabled'
const KEY_NOTIF_TIME = 'englipro_ielts_notif_time'
const KEY_LAST_NOTIF_DATE = 'englipro_ielts_last_notif_date'
const KEY_LEARNED_TODAY = 'englipro_ielts_learned_today'

export function getIeltsDailyTarget(): number {
  const raw = typeof window !== 'undefined' ? Number(localStorage.getItem(KEY_TARGET)) : 10
  return [5, 10, 15, 20, 30].includes(raw) ? raw : 10
}

export function setIeltsDailyTarget(n: number) {
  localStorage.setItem(KEY_TARGET, String(n))
}

export function getIeltsNotifEnabled(): boolean {
  return typeof window !== 'undefined' && localStorage.getItem(KEY_NOTIF_ENABLED) === 'true'
}

export function setIeltsNotifEnabled(v: boolean) {
  localStorage.setItem(KEY_NOTIF_ENABLED, v ? 'true' : 'false')
}

export function getIeltsNotifTime(): string {
  return (typeof window !== 'undefined' && localStorage.getItem(KEY_NOTIF_TIME)) || '21:00'
}

export function setIeltsNotifTime(time: string) {
  localStorage.setItem(KEY_NOTIF_TIME, time)
}

export function getIeltsLearnedToday(): string[] {
  if (typeof window === 'undefined') return []
  const today = new Date().toISOString().split('T')[0]
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY_LEARNED_TODAY) || '{}')
    if (parsed.date === today && Array.isArray(parsed.ids)) return parsed.ids
  } catch {
    // ignore
  }
  return []
}

export function toggleIeltsLearnedToday(wordId: string): string[] {
  const today = new Date().toISOString().split('T')[0]
  const current = new Set(getIeltsLearnedToday())
  if (current.has(wordId)) current.delete(wordId)
  else current.add(wordId)
  const arr = Array.from(current)
  localStorage.setItem(KEY_LEARNED_TODAY, JSON.stringify({ date: today, ids: arr }))
  return arr
}

export function checkAndTriggerIeltsReminder() {
  if (typeof window === 'undefined' || !('Notification' in window)) return
  if (Notification.permission !== 'granted' || !getIeltsNotifEnabled()) return

  const now = new Date()
  const today = now.toISOString().split('T')[0]
  if (localStorage.getItem(KEY_LAST_NOTIF_DATE) === today) return

  const [hh, mm] = getIeltsNotifTime().split(':').map(Number)
  if (isNaN(hh) || isNaN(mm)) return

  const curMinutes = now.getHours() * 60 + now.getMinutes()
  const targetMinutes = hh * 60 + mm
  if (curMinutes >= targetMinutes) {
    localStorage.setItem(KEY_LAST_NOTIF_DATE, today)
    const target = getIeltsDailyTarget()
    new Notification('EngliPro IELTS ভোকাবুলারি রিমাইন্ডার', {
      body: `আজকের ${target}টি IELTS শব্দ প্র্যাকটিস করার সময় হয়েছে!`,
      icon: '/logo.svg',
    })
  }
}
