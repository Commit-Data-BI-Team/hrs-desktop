import { useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Answer } from '../../src/ai/contract'
import { SmartAnswer } from '../../src/components/SmartAnswer'

// The answer alone, for ai-answer.spec.ts, in a card like the one of Smart Log. What was asked is kept here; the test gives the next answer.
export type AnswerHarness = {
  show: (answer: Answer) => void
  busy: (busy: boolean) => void
  asked: string[]
  closed: number
}

let root: Root | undefined
function mount(first: Answer) {
  root?.unmount()
  document.getElementById('answer-harness')?.remove()
  document.getElementById('root')!.style.display = 'none'
  // The blocks around something that opens are moved in the panel with this name.
  document.getElementById('tray-panel')?.removeAttribute('id')
  const box = document.createElement('div')
  box.id = 'answer-harness'
  box.style.cssText = 'padding:10px'
  document.body.append(box)
  const h = { asked: [] as string[], closed: 0 } as AnswerHarness
  Object.assign(window, { harness: h })
  function App() {
    const [answer, setAnswer] = useState(first), [busy, setBusy] = useState(false)
    Object.assign(h, { show: setAnswer, busy: setBusy })
    return <div id="tray-panel"><div className="tu" lang="en" dir="ltr"><section className="sl-panel tu-card" aria-label="Smart Log">
      <SmartAnswer answer={answer} busy={busy} onAsk={text => { h.asked.push(text); setBusy(true) }} onClose={() => { h.closed++ }}/>
    </section></div></div>
  }
  root = createRoot(box)
  root.render(<App/>)
}
Object.assign(window, { mountAnswer: mount })
