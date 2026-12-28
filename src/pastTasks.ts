// HRS lists the tasks of one day. A task that is closed by now is missing in today's list, but the hours that were
// reported on it keep their customer and their project. These lists only give names, they never decide what can be logged.
type Listed = { taskId: number }

/** The tasks of all lists that were seen so far. The same array comes back when a list brings nothing new. */
export function addTasks<T extends Listed>(past: T[], listed: T[]): T[] {
  const known = new Set(past.map(task => task.taskId))
  const fresh = listed.filter(task => !known.has(task.taskId) && known.add(task.taskId))
  return fresh.length ? [...past, ...fresh] : past
}

/**
 * The tasks of these days by number. One that is not known yet is looked up in the list of a day on which it was reported.
 * `listOf` gives null when HRS does not answer: then the others are not asked for either, and `answered` is false.
 */
export async function tasksOf<T extends Listed>(
  days: { date: string; reports: Listed[] }[],
  known: ReadonlyMap<number, T>,
  listOf: (taskId: number, date: string) => Promise<T[] | null>
): Promise<{ tasks: Map<number, T>; answered: boolean }> {
  const tasks = new Map(known), asked = new Set<number>()
  for (const { date, reports } of days) for (const { taskId } of reports) {
    if (tasks.has(taskId) || asked.has(taskId)) continue
    asked.add(taskId)
    const listed = await listOf(taskId, date)
    if (!listed) return { tasks, answered: false }
    for (const task of listed) if (!tasks.has(task.taskId)) tasks.set(task.taskId, task)
  }
  return { tasks, answered: true }
}
