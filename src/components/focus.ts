/** Goes on from `place` when the pressed control is gone, so that the next Tab does not start at the top of the window. */
export function keepFocus(place: HTMLElement | null | undefined) {
  const now = document.activeElement
  if (now && now !== document.body && !now.matches(':disabled')) return
  place?.focus({ preventScroll: true })
}

/** The same as soon as the screen has changed: `selector` names the place in the new one. */
export const keepFocusAt = (selector: string) => {
  requestAnimationFrame(() => keepFocus(document.querySelector<HTMLElement>(selector)))
}
