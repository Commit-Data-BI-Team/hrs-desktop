import type { DigSource } from './dig'
import { dayText, plural } from '../monthModel'
import { projectCaps } from '../teamView'

// What an engine knows of a person before the first question: the day, what can be asked for here, and the names. No hours: those are in tables.

const CUSTOMERS = 60, PROJECTS = 8
const name = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 80)

/** time: HH:MM. month: the one that the person looks at. customers: those with reports, most hours first. */
export async function aboutText(source: DigSource, { time, month, customers }: { time: string; month: string; customers: string[] }): Promise<string> {
  const { today, routes, shown, manager, team, missions, goals, threads, mail } = source
  const projects = new Map<string, Set<string>>(), nicks = new Map<string, Set<string>>()
  for (const { customerName, projectName, alias, learnedAliases = [] } of routes) {
    projects.set(customerName, (projects.get(customerName) ?? new Set()).add(name(projectName)))
    for (const other of [alias, ...learnedAliases]) if (other && name(other) !== name(shown(customerName))) nicks.set(customerName, (nicks.get(customerName) ?? new Set()).add(name(other)))
  }
  const all = [...new Set([...customers, ...projects.keys()])].filter(customer => customer.trim()), first = all.slice(0, CUSTOMERS)
  const several = (names: string[], most: number) => names.slice(0, most).join(', ') + (names.length > most ? ` and ${names.length - most} more` : '')
  const has = (here: boolean, what: string) => `- ${what}: ${here ? 'yes' : 'no'}`
  return [
    `NOW\nToday is ${dayText(today)} ${today.slice(0, 4)} (${today}), ${time}. The person looks at ${month}. Workdays are Sunday to Thursday, without holidays.`,
    [
      'WHAT CAN BE ASKED HERE', '- the reports of this person and their days: yes', has(Boolean(threads), 'matters (threads)'), has(source.meetings(month, []) !== null, 'the calendar (meetings)'),
      has(Boolean(mail), 'what the mail asks for'), has(Boolean(team), team ? `the team, ${plural(team.people.length, 'person').replace(/persons$/, 'people')}` : manager ? 'the team (not available)' : 'the team (only a manager sees it)'),
      has(Boolean(missions && projectCaps(missions).length), 'hour budgets of projects'), has(Boolean(goals?.length), 'goals of this person')
    ].join('\n'),
    first.length ? `CUSTOMERS: name (other names): projects. ${customers.length ? 'Most hours first.' : ''}\n${first.map(customer =>
      `${name(shown(customer))}${nicks.has(customer) ? ` (${several([...nicks.get(customer)!], 4)})` : ''}: ${several([...(projects.get(customer) ?? [])], PROJECTS) || 'no open project'}`).join('\n')}${all.length > first.length ? `\nand ${all.length - first.length} more` : ''}` : ''
  ].filter(Boolean).join('\n\n')
}
