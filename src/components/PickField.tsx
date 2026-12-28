import type { SelectProps } from '@mantine/core'
import type { FocusEvent } from 'react'
import './PickField.css'

/** One entry of a list: its name, and at the end in quiet text what tells two of them apart. */
export type Choice = { value: string; label: string; note?: string }

/** What every list of names shares: one line for a name, in its own direction, the chosen one in the accent. */
export const nameRows = {
  searchable: true,
  /** A click on the chosen name keeps it. What may stay empty has its × for that. */
  allowDeselect: false,
  rightSection: <i className="tu-chevron" aria-hidden="true" />,
  maxDropdownHeight: 'var(--pick-rows, 225px)',
  scrollAreaProps: { type: 'auto', scrollbars: 'y', scrollbarSize: 6 },
  comboboxProps: {
    withinPortal: true,
    position: 'bottom-start',
    offset: 4,
    middlewares: {
      flip: true,
      shift: true,
      size: {
        padding: 10,
        /** It ends inside the window. Whole names of 30px and half of the next one, so that a long list is seen to go on. 10px is the edge of the list. */
        apply: ({ availableHeight, elements }: { availableHeight: number; elements: { floating: HTMLElement } }) =>
          elements.floating.style.setProperty('--pick-rows', `${Math.floor(Math.max(30, Math.min(availableHeight, 258) - 25) / 30) * 30 + 15}px`)
      }
    }
  },
  classNames: { dropdown: 'pick-list', option: 'pick-option' },
  /** What is typed replaces the choice, it is not added to it. */
  onFocus: (event: FocusEvent<HTMLInputElement>) => event.currentTarget.select(),
  renderOption: ({ option }) => (
    <>
      <bdi className="pick-name" title={option.label}>{option.label}</bdi>
      {(option as Choice).note && <span className="pick-note tu-num">{(option as Choice).note}</span>}
    </>
  )
} satisfies Partial<SelectProps>

/** A list to choose from as a field like every other one: its name above the value, and all of it opens the list. */
export const pickField = (missing = false): Partial<SelectProps> => ({
  ...nameRows,
  size: 'xs',
  classNames: {
    ...nameRows.classNames,
    root: `tu-field pick-field${missing ? ' is-missing' : ''}`, label: 'pick-label', input: 'pick-input', section: 'pick-end'
  }
})
