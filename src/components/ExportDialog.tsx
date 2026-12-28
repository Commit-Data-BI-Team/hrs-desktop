import { Select } from '@mantine/core'
import { clock } from '../clock'
import { plural } from '../monthModel'
import { failed } from '../plainWords'
import { Unsynced, Words } from './Team'
import type { Choice } from './PickField'
import { nameList, TrayDialog } from './TrayDialog'

type Props = {
  opened: boolean
  /** The month as it is written, December 2026. */
  month: string
  customers: { value: string; label: string; minutes: number }[]
  /** The one customer of the file, or null for all of them. */
  customer: string | null
  onCustomer: (customer: string | null) => void
  reports: number
  people: number
  minutes: number
  /** Minutes of this selection that are reported for days after today. */
  later: number
  /** The filter of Team in words, when Team asked for the file. */
  filter: string[]
  /** Whose hours in HRS did not arrive, so that the file does not have them. */
  unsynced: Parameters<typeof Unsynced>[0]['people']
  /** Some rows are only totals: HRS gave no times and comments for them. */
  totalsOnly: boolean
  /** Some reports have no start and end. HRS leaves them out of a month. */
  noTimes: boolean
  loading: boolean
  /** Why the reports could not be read again. */
  problem: string
  /** HRS did not tell the customer of every task, and those rows carry another name. */
  unnamed: boolean
  error: string | null
  busy: boolean
  onExport: () => void
  onClose: () => void
}
const ALL = 'all customers'

/** The reports of a month as an Excel file. */
export function ExportDialog(props: Props) {
  const { month, customers, customer, reports, people, minutes, later, filter, unsynced, loading, problem } = props
  // A customer that was chosen in another month stays named here, also when this month has nothing for it.
  const list: Choice[] = [{ value: ALL, label: 'All customers' }, ...customers.map(({ value, label, minutes: spent }) => ({ value, label, note: clock(spent) }))]
  if (customer && !list.some(item => item.value === customer)) list.push({ value: customer, label: customer })
  return (
    <TrayDialog opened={props.opened} title={`Export ${month}`} onClose={props.onClose} action="Export" doing="Exporting…"
      onAction={props.onExport} ready={!loading && reports > 0} busy={props.busy} holds error={props.error && failed('The file could not be saved.', props.error)}>
      <Select {...nameList} label="Customer" disabled={props.busy} nothingFoundMessage="No customer with this name"
        data={list} value={customer ?? ALL} onChange={value => props.onCustomer(value === ALL ? null : value)} />
      <div className="td-facts" role="status">
        {loading || reports || !problem ? <p>
          {loading ? 'The reports are still loading…'
            : reports ? <>{plural(reports, 'report')}{people > 1 ? ` from ${people} people` : ''} · {clock(minutes)}</>
              : `No reports${customer ? ' for this customer' : ''} in ${month}`}
        </p> : null}
        {filter.length ? <p className="tu-muted">With the filter of Team: <Words words={filter} /></p> : null}
        {later > 0 ? <p className="tu-muted">Including {clock(later)} reported for later days</p> : null}
        {!loading && problem ? <p className="tu-warn">{failed(reports ? 'The reports could not be refreshed, so some may be missing.' : 'The reports could not be loaded.', problem)}</p> : null}
        {!loading && props.unnamed ? <p className="tu-warn">HRS did not answer for every task, so some rows have a project name in place of the customer. Open this again in a moment.</p> : null}
        {unsynced.length ? <p className="tu-muted"><Unsynced people={unsynced} /></p> : null}
        {!loading && props.noTimes ? <p className="tu-muted">Some reports have no start and end in HRS.</p> : null}
        {props.totalsOnly ? <p className="tu-muted">Some rows are only totals. A sync of the month adds the times.</p> : null}
      </div>
    </TrayDialog>
  )
}
