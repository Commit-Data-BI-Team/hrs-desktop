import { Select, type SelectProps } from '@mantine/core'
import { useEffect, useRef, useState } from 'react'
import { plainServiceText } from '../integrationEditor'
import { JIRA_LINES } from '../jiraLists'
import { nameRows, type Choice } from './PickField'

/** The last line, which only says something about the list. */
const NOTE = 'note'
type Props = Omit<SelectProps, 'data'> & {
  data: Choice[]
  /** Adds to `data` what Jira left out of its first answer, and what is new there since then. Asked for whenever the list is opened. */
  onAll: () => Promise<void>
}

/** A list out of Jira. It shows its first lines and says when there are more, and what is typed is looked for in all of them. */
export function JiraSelect({ data, onAll, ...props }: Props) {
  const [asking, setAsking] = useState(false)
  const [problem, setProblem] = useState('')
  const asks = useRef(0)
  const full = data.length >= JIRA_LINES
  async function ask() {
    const mine = ++asks.current
    setProblem('')
    setAsking(full)
    const answer = await onAll().then(() => '', error => `The rest of the list did not load. ${plainServiceText(error, 'Jira')}`)
    if (mine !== asks.current) return
    // A short list has no rest. It only gets what is new, and stays as it is when Jira does not answer.
    setProblem(full ? answer : '')
    setAsking(false)
  }
  // The chosen line can be one of the others. Its key stands there until its name is known.
  const { value } = props, unknown = Boolean(value) && !data.some(option => option.value === value), nameless = unknown && full
  useEffect(() => { if (nameless) void ask() }, [value, nameless])

  return (
    <Select
      {...props}
      data={unknown ? [{ value: value!, label: value! }, ...data] : data}
      onDropdownOpen={() => void ask()}
      filter={({ options, search }) => {
        const words = search.trim().toLowerCase()
        const found = (options as Choice[]).filter(option => option.label.toLowerCase().includes(words))
        const note = problem || (asking && words ? 'Looking in Jira…' : asking || found.length > JIRA_LINES ? `Only the first ${JIRA_LINES}. Type to search.` : '')
        return note ? [...found.slice(0, JIRA_LINES), { value: NOTE, label: note, disabled: true }] : found
      }}
      renderOption={row => (row.option.value === NOTE ? <span className="pick-more">{row.option.label}</span> : nameRows.renderOption(row))}
    />
  )
}
