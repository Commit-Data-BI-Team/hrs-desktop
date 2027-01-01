// How much room a text takes, without a window: measured letter by letter in San Francisco at 11 px. Segoe UI on Windows and Arial, which has
// the Hebrew letters on a Mac, are narrower, so what fits here fits everywhere. Digits are all as wide as each other in the app.

const WIDE: [letters: string, wide: number][] = [
  ['ijl|יון׳', 0.26], [' \u00a0I.,:;\'·/!', 0.3], ['ft', 0.37], ['()[]r״', 0.39], ['נזג', 0.42], ['-"־', 0.48], ['sxכרך', 0.525], ['Jzvyk_acל', 0.555], ['eLFnuho–', 0.59],
  ['Egpqbdצץבע', 0.615], ['0123456789$€+=<>−#TPSדק', 0.64], ['RYBKZפאהחף', 0.665], ['VAXסטםמ', 0.685], ['CDUHNG&₪ת', 0.745], ['OQw…ש', 0.785], ['mM—', 0.88], ['@%W', 0.95]
]
const ROOM = new Map(WIDE.flatMap(([letters, wide]) => [...letters].map(letter => [letter, wide] as const)))
/** The width of a text in px. size: that of its letters. The larger they are, the closer they stand together. */
export function roomOf(text: string, size: number, strong = false) {
  const closer = 0.006 * (Math.min(size, 17) - 11)
  let wide = 0
  for (const letter of text) wide += (ROOM.get(letter) ?? (letter > '\u2e80' ? 1.15 : 0.67)) - closer
  return wide * size * (strong ? 1.05 : 1)
}
/** The same for the letters of this look. In one theme all of them are as wide as each other. */
export const roomIn = ({ mono }: { mono: boolean }) => (mono ? (text: string, size: number) => [...text].length * size * 0.605 : roomOf)
