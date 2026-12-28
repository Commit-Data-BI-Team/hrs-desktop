// A meeting is remembered for a customer by one of its attendees. The person's own address stands in every meeting,
// and a colleague joins the meetings of many customers: neither of them says whose meeting it is.
export type OwnSide = { addresses: Set<string>; domains: Set<string> }
const domainOf = (email: string) => email.split('@')[1] ?? ''

/** known = the addresses this person is signed in with. meetings = the attendees of each meeting, in lower case. */
export function ownSide(known: (string | null | undefined)[], meetings: string[][]): OwnSide {
  const addresses = new Set(known.map(value => value?.trim().toLowerCase() ?? '').filter(value => value.includes('@')))
  const domains = new Set([...addresses].map(domainOf))
  const invited = meetings.filter(list => list.length)
  if (invited.length >= 3) {
    const seen = new Map<string, number>()
    for (const list of invited) for (const who of new Set([...list, ...list.map(domainOf)])) seen.set(who, (seen.get(who) ?? 0) + 1)
    for (const [who, times] of seen) {
      if (who.includes('@') && times === invited.length) addresses.add(who)
      if (who && !who.includes('@') && times * 2 > invited.length) domains.add(who)
    }
  }
  return { addresses, domains }
}

/** Who later meetings of the same customer are known by: the first attendee from outside. null = nobody, so no rule is made. */
export function ruleFor(emails: string[], own: OwnSide): string | null {
  const guest = own.domains.size ? emails.find(email => domainOf(email) && !own.domains.has(domainOf(email))) : undefined
  return guest ? `email:${guest}` : null
}

/** A rule as it is typed: an address, a domain ("client.com", "@client.com") or a name. A rule from the list is one already. */
export function typedRule(typed: string): string {
  const [, kind, who] = /^(?:(email|domain|name):)?\s*@?(.*)$/s.exec(typed.trim().toLowerCase())!
  if (!who) return ''
  return `${kind ?? (who.includes('@') ? 'email' : /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(who) ? 'domain' : 'name')}:${who}`
}

/** The people of a meeting. The calendar puts ";" between them, because a name can be "Example, Dana". Older lists have ",". */
export function meetingPeople({ participants, attendeeEmails }: { participants?: string | null; attendeeEmails?: string[] | null }) {
  const names = participants ?? ''
  const people = names.includes(';') ? names.split(';') : attendeeEmails?.length === 1 ? [names] : names.split(',')
  return people.map(name => name.trim()).filter(Boolean)
}
