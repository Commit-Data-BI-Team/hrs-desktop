type ReportPage<T> = {
  data: T[] | null
  count: number | null
  error: {message: string} | null
}

// Advance by actual size: a PostgREST max-rows setting can be lower than
// our requested page size. Never return an unverified prefix to export.
export async function completeReportPages<T extends {id: string}>(
  read: (start: number, end: number) => PromiseLike<ReportPage<T>>
) {
  const rows: T[] = []
  const ids = new Set<string>()
  let total: number | null = null
  const partial = 'Partial report: completeness could not be verified. Refresh before exporting.'
  do {
    const {data, count, error} = await read(rows.length, rows.length + 499)
    if (error) throw Error(partial + ' ' + error.message)
    if (count === null || !Number.isSafeInteger(count) || count < 0 || !Array.isArray(data) ||
        (total !== null && count !== total) || (!data.length && count > rows.length)) throw Error(partial)
    total = count
    for (const row of data) {
      if (!row.id || ids.has(row.id)) throw Error(partial)
      ids.add(row.id)
      rows.push(row)
    }
  } while (rows.length < total)
  if (rows.length !== total) throw Error(partial)
  return rows
}
