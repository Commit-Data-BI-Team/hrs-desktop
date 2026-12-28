import { useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { SmartQuickLog } from '../../src/components/SmartQuickLog'
import type { Route } from '../../src/smartLog'
import type { SmartRequest } from '../../src/smartLogContract'
import type { SaveAnswer, SmartRowFill } from '../../src/smartRun'
import type { SmartDay } from '../../src/smartSlots'
import { useSmartKeep, useWhile } from '../../src/smartStore'
import { buildSmartContext } from '../../src/smartV2Context'
import type { VMeeting } from '../../src/smartV2Types'

// Smart Log alone, for smart-panel.spec.ts: the buttons that ask for a list belong to another part of the Log screen.
// Everything that would come from HRS is plain data given by the test.
export type Report = { taskId: number; hours_HHMM: string; from: string; to: string; comment: string }
export type HarnessData = {
  today: string; month: string; routes: Route[]; meetings: VMeeting[]
  days: { date: string; minWorkLog: number; isHoliday: boolean; reports: Report[] }[]
}
export type Harness = {
  ask: (kind: SmartRequest['kind'], month?: string) => void
  setOpen: (open: boolean) => void
  setRoutes: (routes: Route[]) => void
  setBusy: (busy: boolean) => void
  /** Draws the app again with the same request. */
  redraw: () => void
  /** Reports on their way to HRS wait until this is called. */
  hold: boolean
  release: () => void
  sent: SmartRowFill[]
  reads: number
}

let root: Root | undefined
function mount(data: HarnessData) {
  root?.unmount()
  document.getElementById('smart-harness')?.remove()
  const box = document.createElement('div')
  box.id = 'smart-harness'
  box.style.cssText = 'width:430px;padding:12px'
  document.getElementById('root')!.style.display = 'none'
  document.body.append(box)
  let go = () => {}
  const h = { sent: [] as SmartRowFill[], reads: 0, hold: false, release: () => go() } as Harness
  Object.assign(window, { harness: h })

  const inspect = async (dates: string[]) => Object.fromEntries(dates.map((date): [string, SmartDay] => {
    const reports = data.days.find(day => day.date === date)?.reports ?? []
    return [date, reports.length ? { occupied: reports.map(({ taskId, from, to }) => ({ taskId, from, to })) } : 'free']
  }))
  const save = async (fill: SmartRowFill): Promise<SaveAnswer> => {
    h.sent.push(fill)
    if (h.hold) await new Promise<void>(done => { go = done })
    return { saved: true }
  }
  function App() {
    const [request, setRequest] = useState<SmartRequest | null>(null)
    const [open, setOpen] = useState(false), [routes, setRoutes] = useState(data.routes), [busy, setBusy] = useState(false), [, setTurn] = useState(0)
    const smart = useSmartKeep({ inspect, save, session: () => 'one', user: '', onNewAccount: () => {}, moment: () => ({ today: data.today, day: data.today }) })
    Object.assign(h, {
      setOpen, setRoutes, setBusy, redraw: () => setTurn(n => n + 1),
      ask: (kind: SmartRequest['kind'], month = data.month) => { setRequest(was => ({ id: (was?.id ?? 0) + 1, kind, month })); setOpen(true) }
    })
    const context = buildSmartContext({
      today: data.today, selected: data.today, routes, own: data.days, closed: () => new Set<string>(),
      open: () => ({ live: async () => true, timed: async (_date, reports: Report[]) => reports }),
      holidays: async () => new Set<string>(), read: async () => { h.reads++; return { days: data.days } },
      dateKey: day => day.date, target: day => day.minWorkLog * 60, mission: () => null, clean: entry => entry.comment,
      range: entry => ({ from: entry.from, to: entry.to }), meetings: () => data.meetings
    })
    return <SmartQuickLog model={null} store={smart.store} api={smart.api} routes={routes} context={context} request={request}
      selectedDate={data.today} busy={busy} open={open} shown onOpen={setOpen} onEditExisting={() => false}/>
  }
  root = createRoot(box)
  root.render(<App/>)
}

/** The hook that decides when the app builds its task list. `built` counts, `list` is what the app would use. */
export type WhileProbe = { set: (next: { on?: boolean; keep?: boolean; input?: number }) => void; built: number; list: number[]; none: number[] }
function mountWhile() {
  root?.unmount()
  const none: number[] = [], h = { built: 0, none } as WhileProbe
  Object.assign(window, { probe: h })
  function App() {
    const [now, setNow] = useState({ on: false, keep: false, input: 1 })
    h.set = next => setNow(was => ({ ...was, ...next }))
    h.list = useWhile(now.on, now.keep, none, () => { h.built++; return [now.input] }, [now.input])
    return null
  }
  root = createRoot(document.createElement('div'))
  root.render(<App/>)
}
Object.assign(window, { mountSmartLog: mount, mountWhile })
