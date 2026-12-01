/**
 * Asia/Dhaka (+06:00) date helpers so daily goals and review cutoffs
 * follow Bangladesh local midnight rather than UTC.
 */
export function getDhakaTodayISO(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date())
}

export function addDhakaDaysISO(baseISO: string, days: number): string {
  const [y, m, d] = baseISO.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

export function dhakaDayStartISO(iso: string): string {
  return new Date(`${iso}T00:00:00+06:00`).toISOString()
}
