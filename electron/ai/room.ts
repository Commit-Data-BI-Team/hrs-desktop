// How much one document may take. A small file can be made so that it opens into gigabytes, or keeps the app busy for minutes. So
// whatever grows is counted while it grows, and the reading ends when it is too much. No electron here.

/** There is more in a document than this app reads. */
export class TooLong extends Error {}

/** open: bytes of everything that is unpacked from one file, and what comes with a mail belongs to that mail. nodes: tags and the words between them. letters: words that are put together, those of a table within a table once more for each. */
export const room = () => ({ open: 40 * 1024 * 1024, nodes: 2_500_000, letters: 40_000_000 })
export type Room = ReturnType<typeof room>
/** An empty cell of a table takes the time of so many letters. */
export const CELL = 16
export function take(from: Room, what: keyof Room, many: number) { if ((from[what] -= many) < 0) throw new TooLong() }
/** Counts the tags of a text before somebody goes through them. */
export function takeTags(from: Room, text: string, each = 1) { for (let at = text.indexOf('<'); at >= 0; at = text.indexOf('<', at + 1)) take(from, 'nodes', each) }
