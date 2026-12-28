// HRS gives every sign-in a new key, also when the same person signs in again. What waits in the app belongs to a person,
// so HRS is asked who signed in. The answer is a mark instead of a name.
type SignIn = { session: string; user: string | null }
/** The mark of who signed in with this key, '' while HRS has not said it. */
export type Person = (session: string) => string

export function createPeople(read: (session: string) => Promise<string>) {
  const marks = new Map<string, string>(), asked = new Map<string, Promise<void>>()
  return {
    of: (session => marks.get(session) ?? '') as Person,
    /** Asks who signed in, a second time when nothing came. It is only waited for when there is somebody to compare with. */
    async ask(session: string) {
      if (!session || marks.has(session)) return
      const answer = asked.get(session) ?? read(session).catch(() => '').then(mark => mark || read(session))
        .then(mark => { if (mark) marks.set(session, mark) }, () => {}).finally(() => { asked.delete(session) })
      asked.set(session, answer)
      if (marks.size) await answer
    }
  }
}

const bothKnown = (was: SignIn, now: SignIn, person: Person) => !!person(was.session) && !!person(now.session)

/** HRS decides who it is. When it did not say so, only the saved user with whom the app signs in by itself is known to be the same. */
export const samePerson = (was: SignIn, now: SignIn, person: Person) => was.session === now.session ||
  (bothKnown(was, now, person) ? person(was.session) === person(now.session) : !!now.user && now.user === was.user)

/** Who noted what waits here longer than a sign-in: the mark of HRS, and the saved user with whom the app signs in by itself. */
export type Author = { mark: string; user: string }
/** `owner`: the account of the team data, or without one the sign-in at HRS. `jira`: the account that has to do it, '' when Jira has nothing to do. */
type Waiting = { owner: string; by?: Author; jira: string }
/** `profile`: the account of the team data. `jira`: the one that is connected, `foreign` when somebody else connected it. '' for none. */
type Here = Author & { session: string; profile: string; jira: string; foreign: boolean }

/** Whether a change that waits for Jira is of whoever is here now. 'maybe': nobody can tell who noted it. Only its Jira account can do
    it, so whoever is connected there has to see it. */
export function isTheirs({ owner, by, jira }: Waiting, here: Here): boolean | 'maybe' {
  const name = (user: string) => user.trim().toLowerCase().split('@')[0]
  if (owner === 'session-' + here.session) return true
  if (by?.mark && here.mark) return by.mark === here.mark
  if (by?.user && here.user) return name(by.user) === name(here.user)
  if (here.foreign) return false
  if (here.profile && !owner.startsWith('session-')) return owner === here.profile
  return (!jira || !here.jira || jira === here.jira) && 'maybe'
}

/** Why the work of the one before is gone. */
export const whyGone = (was: SignIn, now: SignIn, person: Person) =>
  `${bothKnown(was, now, person) ? 'The HRS account changed' : 'HRS did not say who signed in'}, so what was not logged was removed.`
