import { niceRange } from './niceDates'
import { monthRuns } from './smartDayLists'
import { openLines } from './smartEntries'
import { holdWords } from './smartHold'
import { writeHours } from './smartHours'
import type { Route } from './smartLog'
import { cutNote } from './smartNote'
import { readSeries, seriesDates } from './smartSeries'
import { datesFor } from './smartV2Dates'
import type { VContext } from './smartV2Types'
import { writeWeekdays } from './smartWeekdays'

// A text can wait in Smart Log while the day changes. "Yesterday", "today" and a sentence without a date then mean another
// day than when they were written. Pure: here it is only found out whether that makes a difference, and what to ask.

/** What "today" was, and the day that was chosen for a sentence without a date. */
export type Moment = { today: string; day: string }

const HOUR = 3_600_000
/** Words were added, taken away or corrected, and most of the text is still the old one. */
function sameText(was: string, now: string) {
  const short = Math.min(was.length, now.length)
  let front = 0, back = 0
  while (front < short && was[front] === now[front]) front++
  while (back < short - front && was[was.length - 1 - back] === now[now.length - 1 - back]) back++
  return front + back >= was.length / 2
}
/** The words of a sentence that was begun shortly before (`since`) are only being finished. */
export const sameSitting = (was: string, now: string, since: number) => !!was.trim() && Date.now() - since < HOUR && sameText(was, now)

function daysOf(typed: string, { today, day }: Moment, routes: Route[]): string[] | null {
  // The same steps as the reader of a new report: "until the end of the month", "1-3 לחודש", a numbered list.
  const held = holdWords(openLines(typed, today, day, routes), today, routes).text
  const read = writeWeekdays(writeHours(monthRuns(held, today, routes)), today, routes)
  if ('question' in read) return null
  // "Since the 20th" goes on until today.
  const run = readSeries(read.text, today, routes)
  if (run && 'question' in run) return null
  if (run && !run.series.single) return seriesDates(run.series, 366)
  const out = new Set<string>()
  for (const line of read.text.split('\n')) {
    const { body } = cutNote(line)
    if (!body.trim()) continue
    try {
      for (const date of datesFor(body, undefined, { today, selected: day, routes } as VContext)) out.add(date)
    } catch { out.add(day) }
  }
  return [...out].sort()
}

/** Asks which day is meant when a text says another one now than when it was written. null = there is nothing to ask. */
export function whichDay(typed: string, then: Moment, now: Moment, routes: Route[]) {
  const old = daysOf(typed, then, routes), present = daysOf(typed, now, routes)
  // Without days the reader has a question of its own, for example which week is meant.
  if (!old?.length || !present?.length || old.join() === present.join()) return null
  const name = (list: string[]) => niceRange(list[0], list[list.length - 1])
  // The days that differ, or both runs when one is only a part of the other.
  const gone = old.filter(date => !present.includes(date)), come = present.filter(date => !old.includes(date)), apart = gone.length && come.length
  const choices = [{ label: name(apart ? gone : old), answer: 'then' }, { label: name(apart ? come : present), answer: 'now' }]
  return { question: `Is this for ${choices[0].label} or ${choices[1].label}?`, choices }
}
