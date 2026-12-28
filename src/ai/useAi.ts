import { useEffect, useState } from 'react'
import type { AiState } from './contract'

const shown = new Set<(state: AiState) => void>()
/** What a press of this page brought is known to all of it at once. */
const tell = (state: AiState) => { for (const show of shown) show(state) }
/** The engine in use and how it is, kept up to date. null: not known yet, or this window has none. The second value takes what a press brought. */
export function useAi() {
  const [state, setState] = useState<AiState | null>(null)
  useEffect(() => {
    const api = window.hrs?.ai
    if (!api) return
    let told = false
    const show = (next: AiState) => { told = true; setState(next) }, stop = api.onChange(show)
    shown.add(show)
    void api.state().then(next => { if (!told) setState(next) }).catch(() => {})
    return () => { told = true; stop(); shown.delete(show) }
  }, [])
  return [state, tell] as const
}
