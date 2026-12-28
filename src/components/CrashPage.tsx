import { useEffect, useRef } from 'react'
import { isWeb, START_AGAIN } from '../shell'
import { TrayControls, TrayState } from './TrayFrame'
import './tray-ui.css'
import './CrashPage.css'

const tray = () => new URLSearchParams(window.location.search).get('tray') === '1'
/** Where the app writes its log, in the words that the file window or the terminal of this computer understands. */
const log = () => (/Windows/.test(navigator.userAgent) ? '%TEMP%\\hrs-desktop-main.log' : '$TMPDIR/hrs-desktop-main.log')

/** What a window shows when drawing it failed. It uses nothing of the app that has just failed. */
export function CrashPage({ message }: { message: string }) {
  const content = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const words = content.current
    if (!tray() || !words) return
    // The app took its mark off the window when it went. Without it the corners and the letters are those of a browser.
    document.body.classList.add('tray-mode')
    // And the window is still as high as the screen that failed. 2px are its edges.
    const fit = new ResizeObserver(() => void window.hrs?.resizeTrayToContent?.(words.scrollHeight + 2).catch(() => undefined))
    fit.observe(words)
    for (const part of words.children) fit.observe(part)
    return () => fit.disconnect()
  }, [])
  return (
    <div className={`crash-page${tray() ? ' tray-shell' : ''}`}>
      <div ref={content} className="tray-content">
        {tray() && window.hrs?.dismissTray ? <TrayControls onClose={() => void window.hrs.dismissTray().catch(() => undefined)} /> : null}
        <TrayState what="This window stopped working." more={`${START_AGAIN} Your saved reports are safe.`}>
          <details className="crash-more">
            <summary className="tu-link">Details for support</summary>
            <div className="tu-inside tu-small tu-muted">
              {message ? <p>{message}</p> : null}
              {isWeb ? null : <p>The log file is <code>{log()}</code></p>}
            </div>
          </details>
        </TrayState>
      </div>
    </div>
  )
}
