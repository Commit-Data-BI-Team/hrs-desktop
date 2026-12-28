/** The web version says so in its page: <html data-shell="web">. The desktop app never has it. */
export const isWeb = typeof document !== 'undefined' && document.documentElement.dataset.shell === 'web'
/** No mouse: nothing can be shown by pointing at it, and a field that takes the focus by itself brings up the keyboard. */
export const isTouch = isWeb && window.matchMedia('(hover: none)').matches

// The same screen is a program on a computer and a page on a phone. These words name it.
export const APP = isWeb ? 'HRS' : 'HRS Desktop'
export const START_AGAIN = isWeb ? 'Close it and open it again.' : 'Quit HRS Desktop and open it again.'
export const HERE = isWeb ? 'on this device' : 'on this computer'
export const APPROVE = 'Approve the sign-in on your phone.'

const place = (name: string) => `hrs-typed-${name}`
/** A phone throws a page away when another app needs the room. What was being typed is put aside while the page is hidden, and comes back with it. */
export function keepText(name: string, read: () => string, restore: (text: string) => void) {
  if (!isWeb) return
  const key = place(name), kept = sessionStorage.getItem(key)
  sessionStorage.removeItem(key)
  if (kept && !read()) restore(kept)
  const follow = () => {
    const text = document.hidden ? read() : ''
    if (text) sessionStorage.setItem(key, text)
    else sessionStorage.removeItem(key)
  }
  document.addEventListener('visibilitychange', follow)
  return () => document.removeEventListener('visibilitychange', follow)
}
/** The page came back in the middle of typing there. */
export const wasTyping = (name: string) => isWeb && sessionStorage.getItem(place(name)) !== null
