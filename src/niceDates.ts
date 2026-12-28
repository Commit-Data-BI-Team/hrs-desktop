// Days the way every screen writes them.

const dayText = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')
}
const yearText = (iso: string) => (iso.slice(0, 4) === String(new Date().getFullYear()) ? '' : ` ${iso.slice(0, 4)}`)
/** "Wed 23 Dec", with the year only when it is another one. Anything else than a day stays as it is. */
export const niceDate = (iso: string) => (dayText(iso) ? dayText(iso) + yearText(iso) : iso)
/** The same for the days inside a sentence. */
export const niceDates = (text: string) => text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, niceDate)
/** From one day to another: "20–23 Dec", "28 Dec – 3 Jan". One day keeps its weekday. */
export const niceRange = (from: string, to: string) => {
  if (from === to) return niceDate(from)
  const [first, last] = [from, to].map(iso => dayText(iso).split(' ').slice(-2))
  const start = from.slice(0, 7) === to.slice(0, 7) ? `${first[0]}–` : `${first.join(' ')}${from.slice(0, 4) === to.slice(0, 4) ? '' : yearText(from)} – `
  return start + last.join(' ') + yearText(to)
}
