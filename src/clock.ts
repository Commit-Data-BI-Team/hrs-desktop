/** A length of time as it is read: 3:00, 9:05, 154:30. */
export function clock(minutes: number) {
  const total = Math.max(0, Math.round(Number.isFinite(minutes) ? minutes : 0))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
