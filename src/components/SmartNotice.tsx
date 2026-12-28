import { IconX } from '@tabler/icons-react'
import { downloadSize, type ModelState, type SetupAction } from '../smartLogContract'
import './SmartNotice.css'

const NAME = 'Local AI for Smart Log'
const volume = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${Math.floor(bytes / 1e6)} MB`)

/** The one-time offer of the local model, above the screens, and how far its download is. Settings has the same in its own row. */
export function SmartNotice({ model, onChange }: { model: ModelState; onChange: (action: SetupAction) => void }) {
  const { phase, completed = 0, total = 0 } = model
  const press = (name: string, action: SetupAction, look = 'tu-btn') => (
    <button type="button" className={look} onClick={() => onChange(action)}>{name}</button>
  )
  const frame = { className: 'smart-notice tu tu-card', dir: 'ltr', lang: 'en', 'aria-label': NAME } as const
  if (phase === 'ready') {
    return (
      <section {...frame}>
        <div className="tu-row">
          <p role="status">Smart Log is ready.</p>
          <button type="button" className="tu-icon tu-end" aria-label="Dismiss model notice" onClick={() => onChange('dismiss')}><IconX size={14} /></button>
        </div>
      </section>
    )
  }
  const cancel = press('Cancel download', 'cancel', 'tu-link tu-end')
  if (phase === 'checking') {
    return (
      <section {...frame}>
        <div className="tu-title">{NAME}</div>
        <div className="tu-row"><p role="status">Checking the model…</p>{cancel}</div>
      </section>
    )
  }
  if (phase === 'engine' || phase === 'model') {
    return (
      <section {...frame}>
        <div className="tu-row">
          <div className="tu-title">{NAME}</div>
          {total ? <span className="tu-end tu-num">{Math.floor((completed / total) * 100)}%</span> : null}
        </div>
        <p role="status">Downloading, step {phase === 'engine' ? 1 : 2} of 2</p>
        <progress aria-label="Local download" max={total || 1} value={total ? completed : undefined} />
        <div className="tu-row"><span className="tu-small tu-muted">{total ? `${volume(completed)} of ${volume(total)}` : 'Starting…'}</span>{cancel}</div>
      </section>
    )
  }
  const off = phase === 'off'
  return (
    <section {...frame}>
      <div className="tu-title">{NAME}</div>
      <p role="status" className={phase === 'error' ? 'tu-bad' : undefined}>
        {off ? 'It is off.'
          : model.error || 'Write one sentence, get a draft of the report.'}
      </p>
      {off ? null : (
        <div className="tu-small tu-muted">One-time download, {downloadSize(model)}</div>
      )}
      <div className="tu-row">
        {off ? press('Turn on', 'enable') : press(phase === 'error' ? 'Try again' : 'Download', 'download')}
        {off ? null : press('Later', 'later', 'tu-link')}
      </div>
    </section>
  )
}
