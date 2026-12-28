import type { InputHTMLAttributes, MouseEvent } from 'react'
import { niceDate } from '../smartBatch'
import './When.css'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  /** The name above the value; aria-label replaces it for tests and screen readers. */
  label: string
  type: 'date' | 'time'
  value: string
  missing?: boolean
  onChange: (value: string) => void
}

const openPicker = (event: MouseEvent<HTMLInputElement>) => { try { event.currentTarget.showPicker() } catch { /* typed instead */ } }

/** The day or a time of a report. It reads like text and becomes the field of the system while it is used. */
export function When({ label, type, value, missing = false, onChange, ...input }: Props) {
  return (
    <label className={`tu-field when${missing ? ' is-missing' : ''}`}>
      <small>{label}</small>
      <span aria-hidden="true">{type === 'time' ? value || '--:--' : value ? niceDate(value) : 'Choose'}</span>
      <input aria-label={label} {...input} type={type} dir="ltr" value={value} onClick={type === 'date' ? openPicker : undefined}
        onChange={event => onChange(event.currentTarget.value)} />
    </label>
  )
}
