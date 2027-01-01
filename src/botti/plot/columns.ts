import { roomIn } from '../letters'
import { scaleFor } from '../scale'
import { isAmount, isTime, lineText, valueText } from '../values'
import { settle, shortText, spread, ticksOf } from './axis'
import { INK, type Frame, type Given } from './cast'
import { lineAround } from './clear'
import { at, CARD, crossed, HAIR, marksOf, ringOf, TRACK, type Axes } from './marks'
import { dashOf, isStacked, keysOf, lowest, meant, measured, nameOf, refKey, refsOf, sayingsOf, type Measured, type Space } from './measure'
import type { Look, Plot, Shape, Spot, Word } from './plot'
import { circle, rounded } from './shapes'

// Amounts that go up: columns, and everything over a time.

const TALL = 132, SMALL = 76, THICK = 24, LINE = 16

export function columnsOf(given: Given, frame: Frame, { wide, look, small, scale: shared, grow = 0 }: Space, found: Measured = measured([frame])): Plot {
  const roomOf = roomIn(look)
  const { places, cuts, base } = frame, { pieces, field } = found, high = small ? SMALL : TALL + grow, count = places.length, refs = refsOf(given, frame, field), marks = cuts.map(({ mark }) => mark)
  const solid = marks.some(mark => mark === 'bar' || mark === 'area'), held = refs.flatMap(({ value }) => value ?? [])
  const scale = shared ?? scaleFor(field, Math.min(solid ? found.low : lowest(pieces), ...held), Math.max(found.high, ...held), small ? 2 : 3, solid), unit = high / (scale.to - scale.from), most = Math.max(Math.abs(scale.from), scale.to)
  const left = Math.ceil(Math.max(0, ...scale.lines.map(value => roomOf(lineText(field, value, most), look.small)))) + 8, sayings = sayingsOf(given, frame, field), series = cuts.flatMap(({ series }, c) => series.map((one, s) => ({ one, c, s })))
  // Where the marks of a place end, above and below.
  const tops = places.map((_, p) => Math.max(0, ...pieces.flatMap(cut => cut[p].flatMap(({ from, to }) => [from, to])))), lows = places.map((_, p) => Math.min(0, ...pieces.flatMap(cut => cut[p].flatMap(({ from, to }) => [from, to]))))

  // ----- what stands at the right: the names of lines, their last value, and what a line across the chart is called
  // In half a card a word there would take a third of it, so a line across is named with the colours, and the last value stands above its place.
  const height = (value: number) => (scale.to - value) * unit, alone = series.length === 1, isNarrow = small || wide < 200, isLine = (c: number) => (marks[c] === 'line' || (marks[c] === 'area' && !isStacked(cuts[c])))
  const lastOf = (c: number, s: number) => { for (let p = count - 1; p >= 0; p--) { const piece = pieces[c][p].find(piece => piece.s === s); if (piece) return { p, value: piece.to } } return null }
  const lined = series.filter(({ c }) => isLine(c)).map(item => ({ ...item, last: lastOf(item.c, item.s) })), canName = !small && !(alone && isNarrow) && lined.length > 0 && count > 1 && lined.every(({ last }) => last?.p === count - 1)
  const names = canName ? lined.map(({ one, last }) => ({ key: one.key, lines: [alone ? sayings[count - 1].total : nameOf(one)], y: height(last!.value) })) : []
  const across = isNarrow ? [] : refs.filter(({ value }) => value !== null).map(({ key, text, written, value }) => ({ key: `ref ${key}`, lines: [text, written].filter(Boolean), y: height(value!) }))
  const placed = [[...names, ...across], across, names, []].map(all => {
    const room = Math.max(0, ...all.flatMap(({ lines }) => lines.map(line => roomOf(line, look.small)))), ys = room <= wide * 0.27 ? settle(all.map(({ y, lines }) => ({ at: y, long: lines.length * 13 + 1 })), -6, high + 6, 9) : null
    return ys && { all: all.map((one, i) => ({ ...one, y: ys[i] })), room }
  }).find(found => found)!
  const isNamed = new Set(placed.all.map(({ key }) => key)), right = placed.all.length ? Math.ceil(placed.room) + 10 : 0

  // ----- the columns
  // A line goes from one edge to the other, a column needs room on both of its sides.
  const edge = count > 1 && marks.every(mark => mark === 'line' || mark === 'area') ? 0 : 0.5, slot = (wide - left - right) / (count - 1 + 2 * edge), middle = (p: number) => left + slot * (p + edge), thick = slot < 8 ? Math.max(1, slot - Math.max(1, slot * 0.25)) : Math.min(THICK, slot * 0.66), beside = Math.max(1, ...cuts.map(cut => (cut.mark === 'bar' && !isStacked(cut) ? cut.series.length : 1)))
  const thin = Math.max(1, Math.min(THICK, (Math.min(slot * 0.8, slot - 3) + 2) / beside - 2))
  // Days that became weeks say so.
  const told = !small && base?.kind === 'week' && given.data.fields[frame.at]?.kind === 'day' ? 'By week' : ''
  const tags = tagsOf(), foot = Math.ceil(Math.max(0, ...tags.map(({ above, y }) => (above ? 0 : y + 15 - high)))), uprights = small ? [] : refs.filter(({ value }) => value === null).map(({ key, text, written, at: place }) => { const said = text || written, half = roomOf(said, look.small) / 2; return { key: `ref ${key}`, text: said, half, x: Math.min(wide - half, Math.max(half, left + slot * place)) } })
  // A number that stands under one of these words needs room of its own.
  const head = Math.ceil(Math.max(uprights.length || told ? 18 : 0, ...tags.map(({ above, x, wide, y }) => (above ? (uprights.some(one => Math.abs(one.x - x) < one.half + wide / 2 + 4) ? 30 : 17) - y : 0)))), y = (value: number) => head + height(value), floor = y(Math.max(scale.from, Math.min(0, scale.to)))
  const axes: Axes = { across: false, zero: y(0), unit, middle }, { sheets, boxes } = marksOf(frame, pieces, axes, { thick, thin, step: Math.min(thin + 2, (slot - 1 - thin) / Math.max(1, beside - 1)) }, floor)

  /** How high a single line is between two places. */
  function through(x: number): number[] {
    const p = places.findIndex((_, p) => middle(p) <= x && x < middle(p + 1)), [from] = pieces[0][p] ?? [], [to] = pieces[0][p + 1] ?? []
    return from && to ? [height(from.to + ((to.to - from.to) * (x - middle(p))) / slot)] : []
  }
  /** The numbers that are written on the chart: what is near, or the largest and the last. All of a few names. */
  function tagsOf(): { p: number; text: string; above: boolean; x: number; wide: number; y: number }[] {
    const [first] = cuts, one = marks[0] === 'bar' ? first.stack !== 'side' || first.series.length === 1 : alone, known = places.map((_, p) => p).filter(p => !sayings[p].nothing && (tops[p] > 0 || lows[p] < 0))
    if (small || !one || first.stack === 'share' && first.series.length > 1 || first.ends || !known.length) return []
    const near = known.filter(p => places[p].near), size = (p: number) => Math.max(tops[p], -lows[p]), sizes = [...known].sort((a, b) => size(b) - size(a)), all = first.label >= 0 || (!isTime(base ?? undefined) && count <= 8)
    const wanted = marks[0] !== 'bar' ? [sizes[0], ...(isNarrow ? [known[known.length - 1]] : [])].filter(p => p !== count - 1 || !isNamed.has(first.series[0].key)) : near.length ? near : all ? sizes : [sizes[0], known[known.length - 1]]
    const kept: { p: number; text: string; above: boolean; x: number; wide: number; y: number }[] = [], first0 = Math.max(left - 3, told ? roomOf(told, look.small) + 6 : 0)
    for (const p of new Set(wanted)) {
      const other = first.label >= 0 && first.label !== first.series[0].at && places[p].rows.length === 1 ? valueText(given.data.fields[first.label], given.data.rows[places[p].rows[0]][first.label], given.today) : ''
      const text = other || sayings[p].tip.value || sayings[p].tip.parts[0]?.value || '', above = tops[p] > 0, room = roomOf(text, look.small), x = Math.min((edge || !right ? wide : wide - right + 6) - room / 2, Math.max(edge ? 0 : first0 + room / 2 + 1, middle(p))), own = above ? height(tops[p]) : height(lows[p]), reach = (room + thick) / 2 + 1
      // A higher neighbour would stand in the number, so it stands above both of them. Where a line comes down it stands below, and else not at all.
      const around = places.flatMap((_, q) => (Math.abs(middle(q) - x) < reach ? [above ? height(tops[q]) : height(lows[q])] : [])).concat(isLine(0) ? [x - room / 2, x + room / 2].flatMap(through) : [])
      const free = (marks[0] === 'bar' ? [above] : [above, !above]).map(isUp => ({ isUp, end: isUp ? Math.min(own, ...around) : Math.max(own, ...around) })).find(({ isUp, end }) => {
        const hit = Math.abs(end - own) > 12 || (isUp !== above && (isUp ? end < 16 : end > high - 16)) || kept.some(one => Math.abs(one.x - x) < (one.wide + room) / 2 + 5 && Math.abs(one.y - end) < 14)
        return !hit && !placed.all.some(one => x + room / 2 > wide - right - 2 && Math.abs(one.y - end + 9) < one.lines.length * 7 + 9) && !(p === wanted[1] && !near.length && !all && refs.some(({ value }) => value !== null && Math.abs(height(value) - end + 9) < 8))
      })
      if (text && free && x - room / 2 > first0 && Math.abs(x - middle(p)) < (edge ? 9 : 40)) kept.push({ p, text, above: free.isUp, x, wide: room, y: free.end })
    }
    return kept
  }

  // ----- the words under it
  const ordered = isTime(base ?? undefined) || isAmount(base ?? undefined)
  const plain = !base ? [] : ordered ? spread(ticksOf(base, places.map(({ cell }) => cell)), middle, 0, wide, look) : places.map((place, p) => { const room = Math.min(slot - 4, roomOf(nameOf(place), look.small)); return { at: p, text: nameOf(place), wide: room, x: middle(p) - room / 2 } })
  // What is near is named in any case, in the words of its neighbours.
  const nearOnes = places.flatMap(({ near, cell }, p) => (near && ordered ? [{ at: p, text: plain.length === count ? plain[p].text : shortText(base!, cell) }] : [])), strong = nearOnes.length <= 3 ? spread([nearOnes], middle, 0, wide, look) : []
  const under = head + high + foot + 5 + LINE / 2, free = plain.filter(word => !strong.some(one => word.x < one.x + one.wide + 11 && one.x < word.x + word.wide + 11))
  // Each number of the scale is under its line, but not among the words below the chart. One of several small charts names only the outermost ones.
  const named = [...scale.lines].reverse().filter((value, i, all) => !small || !i || (i === all.length - 1 && value < 0)).reduce<{ value: number; y: number }[]>((kept, value) => { const at = y(value) + ((value - scale.from) * unit < 14 ? -8 : 8); return kept.length && at - kept[kept.length - 1].y < 14 ? kept : [...kept, { value, y: at }] }, [])
  const words: Word[] = [
    ...named.map(({ value, y }): Word => ({ key: `scale ${value}`, text: lineText(field, value, most), x: 0, y, look: 'small' })),
    // Numbers do not say what they count.
    ...(base && isAmount(base) && !small ? [{ key: 'base', text: base.name, x: wide - right, y: under + LINE - 1, side: 'end' as const, look: 'small' as const, name: true, wide }] : []),
    ...(told ? [{ key: 'told', text: told, x: 0, y: 6, look: 'small' as const }] : []),
    ...free.map((word): Word => ({ key: `under ${word.at}`, text: word.text, x: word.x + word.wide / 2, y: under, side: 'middle', look: 'small', name: !ordered, wide: ordered ? undefined : slot - 4, at: places[word.at].key })),
    ...strong.map((word): Word => ({ key: `near ${word.at}`, text: word.text, x: word.x + word.wide / 2, y: under, side: 'middle', look: 'small', color: INK, at: places[word.at].key })),
    ...tags.map(({ p, text, above, x, y }): Word => ({ key: `tag ${p}`, text, x, y: head + y + (above ? -9 : 9), side: 'middle', look: 'small', color: INK, at: places[p].key })),
    ...placed.all.flatMap(({ key, lines, y: middleOf }) => lines.map((line, i): Word => ({ key: `right ${key} ${i}`, text: line, x: wide - right + 8, y: head + middleOf + (i - (lines.length - 1) / 2) * 13, look: 'small', name: !key.startsWith('ref'), color: alone || (key.startsWith('ref') && !i) ? INK : undefined, of: key.startsWith('ref') || alone ? undefined : key }))),
    ...uprights.map(({ key, text, x }): Word => ({ key, text, x, y: 6, side: 'middle', look: 'small', color: INK }))
  ]
  const rules: Shape[] = [
    ...scale.lines.filter(value => refs.every(ref => ref.value === null || Math.abs(ref.value - value) * unit > 3)).map((value): Shape => ({ key: `scale ${value}`, d: lineAround(words, look, [0, Math.round(y(value)) + 0.5], [wide - right, Math.round(y(value)) + 0.5]), stroke: HAIR, wide: 1 })),
    { key: 'zero', d: lineAround(words, look, [0, Math.round(floor) + 0.5], [wide - right, Math.round(floor) + 0.5]), stroke: TRACK, wide: 1 }
  ]
  const crossing = refs.map((ref): Shape => { const { key, value, at: place } = ref; return { key: `ref ${key}`, d: value === null ? `M${left + slot * place} ${head - 4}V${head + high}` : lineAround(words, look, [left - 4, Math.round(y(value)) + 0.5], [wide - right + 3, Math.round(y(value)) + 0.5]), stroke: 'var(--tu-muted)', wide: 1.5, dash: dashOf(ref), blunt: true } })

  // ----- what a pointer finds
  const spots = places.flatMap((place, p): Spot[] => {
    const saying = sayings[p], x = left + slot * (p + edge - 0.5), room = { x, y: head, wide: slot, high }, broad = Math.max(8, slot), band = rounded({ x: middle(p) - broad / 2, y: head, wide: broad, high }, 4), stackTop = y(tops[p]), stackEnd = y(lows[p]), shared = { beside: true, under: band, hit: { ...room, y: 0, high: head + high + foot + LINE } }
    const dots = series.flatMap(({ one, c, s }): Shape[] => { const box = isLine(c) || (marks[c] === 'area') ? boxes[c].get(at(p, s)) : undefined; return box ? [{ key: `dot ${one.key}`, d: circle(box.x + 4, box.y + 4, 4), fill: one.color, stroke: CARD, wide: 2 }] : [] })
    const thread: Shape[] = dots.length && !marks.includes('bar') ? [{ key: 'thread', d: `M${Math.round(middle(p)) + 0.5} ${head}V${floor}`, stroke: 'var(--tu-muted)', wide: 1 }] : [], over = [...thread, ...dots]
    const all: Spot = { key: `${p}`, ...meant(place, saying), box: room, place: [p, 0], ...shared, under: thread.length ? undefined : band, over, far: (_, py) => (!alone && py > stackTop - 3 && py < stackEnd + 3 ? 30 : 0) }
    if (alone) return [all]
    const single = series.flatMap(({ one, c, s }, i): Spot[] => {
      const box = boxes[c].get(at(p, s))
      if (!box || saying.tip.parts.every(({ key }) => key !== one.key)) return []
      const ring = marks[c] === 'line' || marks[c] === 'area' ? [] : [ringOf(box, marks[c] === 'dot')]
      return [{ key: `${p} ${one.key}`, ...meant(place, saying, one), box, place: [p, i + 1], ...shared, under: thread.length ? undefined : band, over: [...over, ...ring] }]
    })
    return marks.includes('bar') ? [...single, all] : single.length ? single : [all]
  })
  const hidden = refs.filter(({ key, value }) => (value !== null || small) && !isNamed.has(`ref ${key}`))
  // What cannot be added up has no "Other". Of ranked days nobody asked for the others.
  return { more: frame.left.length && !given.isRanked ? count + frame.left.length : undefined, isUpright: !small, isTimed: isTime(base ?? undefined) || marks.some(mark => mark === 'line' || mark === 'area'), high: head + high + foot + (base ? 5 + LINE * (isAmount(base) && !small ? 2 : 1) : 1), rules, sheets: crossed(frame, sheets, crossing, false), words, spots, keys: [...keysOf(frame, new Set([...isNamed].filter(key => !key.startsWith('ref')))), ...hidden.map(refKey)] }
}
/** Whether names can stand under their columns. isCrossed: a line across them has its name at their side. */
export function columnsFit({ places, base }: Frame, wide: number, look: Look, isCrossed: boolean) {
  const room = wide - 40 - (isCrossed && wide >= 200 ? 46 : 0)
  return isTime(base ?? undefined) || isAmount(base ?? undefined) || places.every(place => roomIn(look)(nameOf(place), look.small) <= room / places.length - 6)
}
