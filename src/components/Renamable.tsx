import { useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { HERE } from '../shell'
import { glide } from './motion'

export type Naming = {
  customerName: (customer: string) => string
  /** An empty name brings the original one back. */
  onRenameCustomer: (customer: string, name: string) => void
}

/** A line about one customer, and the link that changes the name this customer has on this computer. HRS keeps its own. */
export function Renamable({ customer, customerName, onRenameCustomer, children }: Naming & { customer: string; children: ReactNode }) {
  const shown = customerName(customer)
  const [draft, setDraft] = useState<string | null>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const done = () => { glide(() => setDraft(null)); opener.current?.focus() }
  const save = (event: FormEvent) => {
    event.preventDefault()
    onRenameCustomer(customer, draft ?? '')
    done()
  }
  return (
    <>
      <div className="tu-row">
        {children}
        <button ref={opener} type="button" className="tu-link tu-end mm-pencil" aria-label={`Rename customer ${shown}`} aria-expanded={draft !== null} onClick={() => glide(() => setDraft(draft === null ? shown : null))}>
          Rename customer
        </button>
      </div>
      {draft !== null && (
        <form className="mm-rename" onSubmit={save} onKeyDown={event => { if (event.key === 'Escape') done() }}>
          <label className="tu-field">
            <small>Customer name {HERE}</small>
            <input dir="auto" autoFocus value={draft} onChange={event => setDraft(event.currentTarget.value)} />
          </label>
          <div className="tu-row">
            <button type="submit" className="tu-go" aria-label="Save customer name">Save</button>
            <button type="button" className="tu-btn" aria-label="Cancel customer name edit" onClick={done}>Cancel</button>
            {shown !== customer && (
              <button type="button" className="tu-btn" title={`Back to ${customer}`} onClick={() => { onRenameCustomer(customer, ''); done() }}>Reset</button>
            )}
          </div>
        </form>
      )}
    </>
  )
}
