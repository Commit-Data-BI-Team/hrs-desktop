/** As many lines as Jira is asked for at first (LIST_LIMIT in electron/ipc/jira.ts), and as many as a list shows at once. */
export const JIRA_LINES = 200

/** A list with what Jira had left out of it. What was known keeps its place and its words, because somebody may be reading it. */
export function withRest<T>(known: T[], all: T[], key: (item: T) => string): T[] {
  const lines = new Map(known.map(item => [key(item), item]))
  for (const item of all) if (!lines.has(key(item))) lines.set(key(item), item)
  return lines.size > known.length ? [...lines.values()] : known
}
