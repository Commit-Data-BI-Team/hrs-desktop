import { shareText } from '../../monthModel'
import { roomIn } from '../letters'
import { valueText } from '../values'
import { amountIn, bySize, coloursOf, COLOURS, detailsOf, greyOf, groupsOf, INK, joined, sumOf, type Given, type Group } from './cast'
import { nameOf, type Space } from './measure'
import { NOTHING, type Key, type Look, type Plot, type Shape, type Spot, type Word } from './plot'
import { rounded, squares, type Box } from './shapes'

// Fields as large as their amounts, for parts that have parts of their own: every project of every customer in one picture.

const GAP = 3, APART = 6, HEAD = 18, PAD = 8, MANY = 14
type Tile = { group: Group | null; one: Group; value: number; color: string; back: boolean; box: Box }

/** The box of each amount, with room between them. */
function fields(values: number[], { x, y, wide, high }: Box, gap: number): Box[] {
  return squares(values, { x, y, wide: wide + gap, high: high + gap }).map(box => ({ x: Math.min(box.x, x + wide - 1), y: Math.min(box.y, y + high - 1), wide: Math.max(1, box.wide - gap), high: Math.max(1, box.high - gap) }))
}

/** A name as it fits into its tile: in one line, or word by word, a little smaller and nearer to the edge where that is enough. What is too long for that is cut in its last line. null: a few letters of it would say nothing. */
function linesOf(name: string, { wide, high }: Box, size: number, look: Look): { lines: string[]; size: number; pad: number } | null {
  if (high < 22) return null
  const roomOf = roomIn(look), { small } = look, forms = [[size, PAD], [small, 6], [small, 4]].map(([letters, pad]) => {
    // An hour can be told in two lines as well: 13:00– and 14:00. A day stays with its month.
    const room = wide - 2 * pad, lines = name.split(/(?<= )(?<!\b\d\d? (?=[A-Z][a-z]{2}\b))|(?<=:\d\d–)/).reduce<string[]>((all, word) => { const last = all[all.length - 1]; return last && roomOf(`${last}${word}`.trim(), letters) <= room ? [...all.slice(0, -1), `${last}${word}`] : [...all, word] }, [])
    return { lines, size: letters, pad, most: Math.min(4, Math.floor((high - pad) / 15)), isRight: lines.every(line => roomOf(line.trim(), letters) <= room) }
  })
  const [first, second] = forms, whole = forms.find(({ lines, most, isRight }) => isRight && lines.length <= Math.max(1, most)), form = whole ?? (wide - 2 * PAD >= 58 ? first : wide - 12 >= 38 ? second : null)
  if (!form) return null
  // Its amount stands below it, so a name that is cut leaves the room for that.
  const { lines, most, size: letters, pad } = form, kept = whole ? lines.length : Math.max(1, Math.min(lines.findIndex(line => roomOf(line.trim(), letters) > wide - 2 * pad) + 1 || lines.length, most - 1))
  return { lines: [...lines.slice(0, kept - 1), lines.slice(kept - 1).join('')].map(line => line.trim()), size: letters, pad }
}

/** name: whose tiles they are, group: what they belong to, -1 when they stand alone. */
export function tilesOf(given: Given, rows: number[], { name, group, size }: { name: number; group: number; size: number }, { wide, look, small }: Space): Plot {
  const roomOf = roomIn(look), { today, data } = given, field = data.fields[size] ?? { name: 'Rows', kind: 'count' as const }, valueOf = (one: Group) => Math.max(0, amountIn(given, one.rows, size).value ?? 0), order = (groups: Group[]) => groups.sort(bySize(given, size)).filter(one => valueOf(one) > 0)
  const most = given.view.top || MANY, groups = group < 0 ? [] : joined(order(groupsOf(given, rows, group)), COLOURS, greyOf(given, group)), whole = sumOf((groups.length ? groups : groupsOf(given, rows, name)).map(valueOf))
  if (!whole) return { ...NOTHING, empty: rows.length ? 'Everything here is zero.' : 'Nothing is known here.' }

  const words: Word[] = [], tiles: Tile[] = [], named = new Set<string>(), missed: Tile[] = []
  const some = (list: Group[]) => list.some(({ near }) => near)
  if (groups.length) {
    const high = small ? 130 : wide < 240 ? 240 : 250, colours = coloursOf(given, group, groups), boxes = fields(groups.map(valueOf), { x: 0, y: 0, wide, high }, APART), inside = groups.map(one => joined(order(groupsOf(given, one.rows, name)), 6)), nearTile = inside.some(some), nearGroup = some(groups)
    groups.forEach((own, i) => {
      const box = boxes[i], sum = valueText(field, valueOf(own), today), room = roomOf(own.text, look.small), headed = box.wide > Math.min(room, 60) + 6 && box.high > HEAD + 26, inner = headed ? { ...box, y: box.y + HEAD, high: box.high - HEAD } : box, away = nearGroup && !own.near
      if (headed) {
        named.add(own.key)
        // Its sum follows its name. At the other end it would stand beside the name of the next one.
        words.push({ key: `group ${own.key}`, text: own.text, more: box.wide > room + roomOf(` · ${sum}`, look.small) + 4 ? sum : undefined, x: box.x, y: box.y + 7, wide: box.wide, look: 'small', name: true, color: INK, at: own.key, back: away })
      }
      const values = inside[i].map(valueOf)
      fields(values, inner, 2).forEach((box, j) => tiles.push({ group: own, one: inside[i][j], value: values[j], color: colours[i], back: away || (nearTile && !inside[i][j].near), box }))
    })
  } else {
    const list = joined(order(groupsOf(given, rows, name)), Math.min(most, MANY)), colours = coloursOf(given, name, list, true), values = list.map(valueOf), high = small ? 104 : list.length < 4 ? 120 : wide < 240 ? 190 : 200
    fields(values, { x: 0, y: 0, wide, high }, GAP).forEach((box, i) => tiles.push({ group: null, one: list[i], value: values[i], color: colours[i], back: some(list) && !list[i].near, box }))
  }

  const size0 = small ? look.small : look.text, whose = ({ group, one }: Tile) => ({ at: group?.key ?? '', of: `${group?.key ?? ''}\u0001${one.key}` })
  tiles.forEach(tile => {
    const { one, box, value, back } = tile, name = nameOf(one), text = valueText(field, value, today), key = `${tile.group?.key ?? ''}\u0001${one.key}`, told = linesOf(name, box, size0, look)
    if (!told) return void (one.near && missed.push(tile))
    const { lines, size, pad } = told, first = box.high < 32 ? box.y + box.high / 2 : box.y + pad + 7, end = first + (lines.length - 1) * 15
    lines.forEach((line, i) => words.push({ key: `name ${key} ${i}`, text: line, x: box.x + pad, y: first + i * 15, wide: box.wide - 2 * pad, look: size === look.small ? 'small' : undefined, name: true, color: INK, back, ...whose(tile) }))
    if (end + 16 + 8 <= box.y + box.high && roomOf(text, look.small) <= box.wide - 2 * pad) words.push({ key: `value ${key}`, text, x: box.x + pad, y: end + 16, look: 'small', color: `color-mix(in srgb, ${INK} 84%, transparent)`, back, ...whose(tile) })
  })
  const shapes = tiles.map((tile): Shape => ({ key: `${tile.group?.key ?? ''}\u0001${tile.one.key}`, d: rounded(tile.box, 5), fill: `color-mix(in srgb, ${tile.color} 42%, var(--tu-card))`, back: tile.back, ...whose(tile) }))
  const spots = tiles.map((tile, i): Spot => {
    const { group: own, one, box, value } = tile, title = [nameOf(one), own && nameOf(own)].filter(Boolean).join(' · '), text = valueText(field, value, today)
    return {
      key: `${own?.key ?? ''}\u0001${one.key}`, ...whose(tile), rows: one.rows, title, said: [title, text, shareText(value, whole)].join(', '), part: '', box, hit: { ...box, wide: box.wide + GAP, high: box.high + GAP }, place: [0, i],
      tip: { value: text, name: nameOf(one), parts: [], more: [...(own ? [[data.fields[group].name, own.text] as [string, string]] : []), ['Share', shareText(value, whole)], ...(one.rest ? [] : detailsOf(given, one.rows, [name, group, size], 3).filter(([field]) => field !== 'Share'))] },
      over: [{ key: 'ring', d: rounded({ x: box.x + 0.75, y: box.y + 0.75, wide: Math.max(1, box.wide - 1.5), high: Math.max(1, box.high - 1.5) }, 4.5), stroke: INK, wide: 1.5 }]
    }
  })
  // A group whose name found no room in the picture, and a tile that matters.
  const lost = groups.filter(({ key, rest }) => !rest && !named.has(key)), colourOf = new Map(tiles.map(({ group, color }) => [group?.key, color]))
  return {
    high: Math.max(...tiles.map(({ box }) => box.y + box.high)), rules: [], words, spots, sheets: [{ key: 'tiles', how: 'fade', from: [0, 0], shapes }],
    keys: [
      ...lost.map((one): Key => ({ key: one.key, at: one.key, of: '', text: nameOf(one), color: colourOf.get(one.key) ?? INK, look: 'dot', rows: one.rows, back: tiles.every(tile => tile.group !== one || tile.back) })),
      ...missed.map((tile): Key => ({ key: `near ${whose(tile).of}`, ...whose(tile), text: nameOf(tile.one), color: tile.color, look: 'dot', rows: tile.one.rows }))
    ]
  }
}
