import { MantineProvider } from '@mantine/core'
import '@mantine/core/styles.css'
import { createRoot } from 'react-dom/client'
import type { ReactNode } from 'react'
import '../../src/index.css'
import '../../src/components/tray-ui.css'
import '../../src/components/motion.css'
import '../../src/components/Botti.css'
import { BottiChart } from '../../src/components/BottiChart'
import { SCENES, table, tint, type Scene } from './botti-chart-scenes'
import { TODAY } from './botti-data'

// Draws the scenes, alone and several of them under each other, and what they look like when somebody points at them.

// The page of a phone is drawn as a finger finds it.
if (document.documentElement.dataset.shell === 'web') { const ask = window.matchMedia.bind(window); window.matchMedia = query => (query === '(hover: none)' ? { ...ask(query), matches: true } : ask(query)) }
const root = createRoot(document.getElementById('root')!)
const Page = ({ children, isRtl }: { children: ReactNode; isRtl: boolean }) => (
  <MantineProvider defaultColorScheme="dark">
    {/* The room of a page of Botti, until its own styles are there. */}
    <style>{'.bo { --tu-gap-line: 10px; --tu-gap-field: 14px; --tu-gap-block: 14px; } .bo .tu-card { padding: 16px; border-radius: 14px; } .bo .tu-card + .tu-card { margin-top: 14px; } .bo .tu-title { font-size: 13px; margin: 0 0 12px; text-align: start; } .bo .two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; align-items: start; } .bo .two > .tu-card { margin: 0; } .bo .two + .tu-card, .bo .tu-card + .two, .bo .two + .two { margin-top: 14px; }'}</style>
    <div id="tray-panel"><div className="tu bo" lang="en" dir={isRtl ? 'rtl' : 'ltr'}>{children}</div></div>
  </MantineProvider>
)
const Card = ({ scene: { view, table }, isRtl }: { scene: Scene; isRtl: boolean }) => (
  <section className="tu-card"><h3 className="tu-title"><bdi>{view.title}</bdi></h3><BottiChart view={view} table={table} tint={tint} today={TODAY} onPick={() => {}} isRtl={isRtl} /></section>
)
const wait = (ms = 60) => new Promise(done => setTimeout(done, ms))
let count = 0
/** The same rows with other hours, as when a table was asked for again. isOther: their order is another one as well. */
const later = ({ view, table: { title, data } }: Scene, isOther: boolean): Scene => ({ view, table: table(title, data!.fields, data!.rows.map((row, i) => row.map((cell, at) => (data!.fields[at].kind === 'hours' && typeof cell === 'number' ? Math.round(isOther ? (cell * (2 + ((i * 7) % 5))) / 4 : cell * 0.4 + 150) : cell)))) })
const show = (names: (string | string[])[], isRtl = false, again?: 'same' | 'other') => {
  const card = (name: string) => <Card key={name} scene={again ? later(SCENES[name], again === 'other') : SCENES[name]} isRtl={isRtl} />
  root.render(<Page key={again ? count : count += 1} isRtl={isRtl}>{names.map(name => (typeof name === 'string' ? card(name) : <div className="two" key={name.join()}>{name.map(card)}</div>))}</Page>)
}
/** Several of them under each other, as on a page. Two in a list of their own stand beside each other in half cards. */
const PAGES: Record<string, (string | string[])[]> = { columns: ['weeks', 'stacked', 'days'], columns2: ['months', 'near', 'area'], courses: ['lines', 'line', 'sixLines'], bars: ['ranking', 'tasks', 'weekdays'], bars2: ['kinds', 'long', 'changes'], bars3: ['caps', 'sides', 'shares'], round: ['pie', 'ring', 'pieces'], fields: ['tiles', 'nested'], squares: ['calendar', 'month'], squares2: ['rhythm', 'grid'], times: ['plan', 'shifts'], flows: ['flow', 'flowNear'], points: ['dots', 'before'], small: ['facets', 'facetRings', 'facetBars'], ugly: ['oneRow', 'noRows', 'zero', 'gaps', 'huge'], ugly2: ['halfYear', 'many', 'twice'], ugly3: ['colours', 'onePoint', 'noneKnown', 'minusPie'],
  more: ['differences', 'target', 'pale'], more2: ['progress', 'mornings', 'dayByHour'], more3: ['money', 'percent', 'shareArea'], more4: ['sizes', 'missing', 'tasksFlow', 'wholeStrip'],
  small2: ['facetNear', 'facetLines'], small3: ['facetCalendars', 'facetGrids'], small4: ['facetPlans', 'facetDots'], small5: ['facetTiles', 'facetFlows'], small6: ['facetMean', 'facetNames'], more5: ['averages', 'averageBars'], more6: ['weekdayNear', 'gridNames'], more7: ['manyTimes', 'weekTicks', 'weekHours', 'monthHours'], more8: ['longTiles', 'hourTiles', 'facetOnce', 'facetMonth'], small7: ['facetTasks', 'facetSame'], small8: ['facetPies', 'facetAverages'],
  near: ['nearLast', 'nearGrey', 'nearFlow'], near2: ['nearRing', 'nearFacet'], when: ['story', 'longest'], when2: ['storyBig', 'matters'], when3: ['punch', 'dotGrid', 'dotNames'], when4: ['dotWeeks', 'matterDays'], when5: ['facetStory'], when6: ['dotColours', 'daysOfWork'], days1: ['longestUp', 'longestInOrder', 'longestParts'], days2: ['facetLongest', 'weekdays'], days3: ['dated', 'month'], halves4: [['facetBars', 'rhythm'], ['gridNames', 'grid'], ['facetNames', 'calendar'], ['wholeStrip', 'percent'], ['plan', 'flow'], ['days', 'lines'], ['caps', 'changes']], halves3: [['longest', 'story'], ['longestParts', 'dotGrid'], ['longestInOrder', 'dotWeeks']],
  true1: ['meanTop', 'facetWork'], true2: ['weekDots', 'monthDots'], true3: ['lossParts', 'lossGrid'], true4: ['daysFlow', 'topDays', 'lostRows'], halves5: [['meanTop', 'lossParts'], ['weekDots', 'monthDots'], ['lossGrid', 'topDays'], ['daysFlow', 'lostRows']],
  halves: [['ranking', 'ring'], ['weeks', 'line'], ['calendar', 'month'], ['tiles', 'pie']], halves2: [['caps', 'sides'], ['flow', 'shifts'], ['stacked', 'changes'], ['oneRow', 'facets']],
  // As a page from right to left has them.
  rtl8: ['story', 'longest', 'dotNames'], rtl9: ['days', 'dotGrid', 'weeks'], rtl: ['ranking', 'kinds', 'twice', 'long'], rtl2: ['ring', 'pie', 'wholeStrip', 'tiles'], rtl3: ['dots', 'nested', 'flow'], rtl4: ['stacked', 'calendar', 'rhythm', 'plan'], rtl5: ['changes', 'caps', 'gridNames', 'pale'], rtl6: ['facetRings', 'facetTasks', 'facetBars'], rtl7: ['manyTimes', 'percent', 'lines', 'zero', 'oneRow'], rtlHalves: [['ranking', 'ring'], ['stacked', 'dots'], ['tiles', 'calendar'], ['sides', 'oneRow']] }
/** The same with something looked at: where the pointer is in each of them, as a part of its width and its height. */
const HOVERS: Record<string, [name: string, x: number, y: number][]> = {
  hover: [['stacked', 0.5, 0.5], ['weeks', 0.86, 0.6], ['lines', 0.62, 0.4]], hover2: [['pie', 0.24, 0.6], ['ring', 0.1, 0.2], ['wholeStrip', 0.6, 0.05]], hover3: [['ranking', 0.5, 0.35], ['kinds', 0.4, 0.12], ['changes', 0.4, 0.5]],
  rtlHover: [['ranking', 0.5, 0.35], ['kinds', 0.6, 0.12], ['ring', 0.1, 0.2]], rtlHover2: [['stacked', 0.5, 0.5], ['calendar', 0.7, 0.3], ['dots', 0.22, 0.44]], rtlHover3: [['flow', 0.5, 0.2], ['nested', 0.55, 0.2], ['facetTasks', 0.8, 0.12]],
  hover4: [['calendar', 0.7, 0.3], ['month', 0.3, 0.55], ['grid', 0.6, 0.2]], hover5: [['plan', 0.5, 0.5], ['shifts', 0.55, 0.3], ['flow', 0.5, 0.2]], hover6: [['dots', 0.78, 0.44], ['nested', 0.45, 0.2], ['facets', 0.3, 0.1]], hover7: [['before', 0.6, 0.3], ['caps', 0.5, 0.4], ['shareArea', 0.4, 0.5]], hover8: [['long', 0.3, 0.2], ['facetCalendars', 0.5, 0.2], ['tasksFlow', 0.5, 0.3]],
  hover9: [['story', 0.47, 0.14], ['storyBig', 0.1, 0.45], ['longest', 0.5, 0.3]], hover10: [['dotColours', 0.45, 0.3], ['dotGrid', 0.92, 0.5], ['daysOfWork', 0.72, 0.25]], hover11: [['matterDays', 0.45, 0.42], ['dotNames', 0.36, 0.1], ['facetStory', 0.6, 0.12]],
  rtlHover4: [['story', 0.47, 0.14], ['dotNames', 0.36, 0.1], ['longest', 0.5, 0.3]]
}
const point = (stage: Element, x: number, y: number) => { const { left, top, width, height } = stage.getBoundingClientRect(); stage.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: left + x * width, clientY: top + y * height, pointerType: 'mouse' })) }
const press = (stage: Element, x: number, y: number) => { const { left, top, width, height } = stage.getBoundingClientRect(); stage.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: left + x * width, clientY: top + y * height })) }
const stages = () => [...document.querySelectorAll('.bc-stage')]
const CHANGING = ['ranking', 'ring', 'stacked', 'line', 'story']
/** Pressed, reached with the keyboard, or asked for again. */
const STATES: Record<string, () => Promise<void>> = {
  picked: async () => { show(['stacked', 'ranking', 'pie']); await wait(500); press(stages()[0], 0.5, 0.75); press(stages()[1], 0.4, 0.3); press(stages()[2], 0.3, 0.7); await wait(250); stages().forEach(stage => stage.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: document.body, pointerType: 'mouse' }))); (document.activeElement as HTMLElement | null)?.blur() },
  keys: async () => { show(['weeks']); await wait(500); const spot = document.querySelector<HTMLElement>('.bc-spot')!; spot.focus(); for (let i = 0; i < 5; i++) { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); await wait(30) } document.activeElement!.dispatchEvent(new FocusEvent('focusin', { bubbles: true })) },
  again: async () => { show(CHANGING); await wait(900); show(CHANGING, false, 'same') }, again2: async () => { show(CHANGING); await wait(900); show(CHANGING, false, 'other') },
  opened2: async () => { show(['facets', 'facetPlans']); await wait(300); document.querySelectorAll<HTMLElement>('.bc-all').forEach(button => button.click()) },
  opened: async () => { show(['many']); await wait(300); document.querySelector<HTMLElement>('.bc-all')!.click() }
}
Object.assign(window, { scenes: {
  ...STATES, ...Object.fromEntries(Object.entries(HOVERS).map(([name, all]) => [name, async () => { show(all.map(([one]) => one), name.startsWith('rtl')); await wait(500); stages().forEach((stage, i) => point(stage, all[i][1], all[i][2])) }])),
  ...Object.fromEntries(Object.keys(SCENES).map(name => [name, () => show([name])])),
  ...Object.fromEntries(Object.entries(PAGES).map(([name, names]) => [name, () => show(names, name.startsWith('rtl'))]))
} })
