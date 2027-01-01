import { roomIn } from '../letters'
import { INK, type Frame, type Given } from './cast'
import { measured, sayingsOf, type Space } from './measure'
import type { Plot } from './plot'
import { rounded } from './shapes'

/** One mark alone would be a bar without anything beside it. It says more as a number. */
export function figureOf(given: Given, frame: Frame, { wide, look }: Space): Plot {
  const { field } = measured([frame]), [saying] = sayingsOf(given, frame, field), [place] = frame.places, { tip, name } = saying, top = name ? 18 : 0
  // From here to there can be longer than half a card.
  const roomOf = roomIn(look), size = ([['huge', 26], ['large', 20]] as const).find(([, size]) => roomOf(tip.value, size, true) <= wide)?.[0] ?? 'bold', room = Math.min(wide, roomOf(tip.value, size === 'huge' ? 26 : size === 'large' ? 20 : look.text, true))
  return {
    high: top + 32, rules: [], sheets: [], keys: [],
    words: [...(name ? [{ key: 'name', text: name, x: 0, y: 8, look: 'small' as const, name: true, wide }] : []), { key: 'value', text: tip.value, x: 0, y: top + 16, look: size, color: INK, wide }],
    spots: [{ key: 'all', at: place.key, of: '', rows: saying.rows, fields: saying.known.map(({ one }) => one.at), title: name, said: saying.said, tip, part: '', place: [0, 0], box: { x: 0, y: top, wide: room, high: 32 }, hit: { x: -8, y: -4, wide: wide + 16, high: top + 40 }, under: rounded({ x: -8, y: -6, wide: wide + 16, high: top + 44 }, 8) }]
  }
}
