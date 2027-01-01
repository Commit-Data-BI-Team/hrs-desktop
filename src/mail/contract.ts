import type { AiProblem, EngineId } from '../ai/contract'

// What the page knows about the person's mail: the tasks that were found in it, and never the text of a mail.

/** One message of a thread. */
export type MailMove = { at: string; who: string; mine: boolean }
export type MailMark = '' | 'done' | 'hidden'
export type MailTask = {
  /** Stays the same when the mail is read again, so what was ticked stays ticked. */
  id: string
  /** What the person has to do, in the language of the mail, beginning with what to do: "Send Dana the new offer". */
  todo: string
  /** Words of the mail that ask for it, exactly as they stand there. '' when there are none. */
  quote: string
  subject: string
  /** Who asks. */
  who: string
  /** Everybody else in the thread, by name. */
  people: string[]
  /** The domains of the others, from which the page knows the customer. */
  domains: string[]
  /** When it was asked, as an ISO time in UTC. */
  asked: string
  /** YYYY-MM-DD, or '' when the thread does not say until when. */
  due: string
  /** reply: only an answer is missing. promise: the person said that they would do it. */
  kind: 'reply' | 'do' | 'promise'
  /** waiting: the person did their part and others have to do theirs. done: the thread shows that it is settled. */
  state: 'open' | 'waiting' | 'done'
  /** When the person last wrote in the thread after it was asked, '' when they did not. It is counted, no engine says it. */
  answered: string
  /** The whole thread, oldest first. */
  moves: MailMove[]
  mark: MailMark
}
export type MailState = {
  /** A mark of the person at HRS, once HRS has said who it is. */
  of?: string
  /** When the mail was read last, as an ISO time in UTC. '' never. */
  read: string
  /** The first day of what was read, YYYY-MM-DD. */
  from: string
  /** Threads that were read, and those that the engine did not get to. */
  threads: number
  left: number
  /** Whose mailbox it is. */
  account: string
  /** The service that read it last. New mail goes to another one only after the person pressed for that, so with another one in use nothing is read by itself. */
  engine?: EngineId
  /** There is a list from before, and the system gives no key for it, for example after "Deny" at the Keychain. It asks again when the app is started again. Until then everything else here is empty and nothing is read, except with `again`. */
  locked?: true
  tasks: MailTask[]
}
/** What it is doing right now. done and of count threads. slow: the plan at the service is small, so it gets one part after the other, with pauses. That takes minutes, and goes on by itself. */
export type MailStep = { at: 'sign-in' | 'permission' | 'mail' | 'engine'; done: number; of: number; slow?: true }
export type MicrosoftProblem = 'user' | 'password' | 'duo' | 'chrome' | 'permission' | 'admin' | 'declined' | 'busy' | 'late' | 'network' | 'other'
/** What was found before it failed is in the state all the same. The state alone is also the answer when nothing was read because the list is `locked`, or because the person did not press yet for the engine that is in use now. */
export type MailAnswer = { state: MailState } | { stopped: true } | { microsoft: MicrosoftProblem; why?: string } | { ai: AiProblem; state: MailState }

export type MailApi = {
  state: () => Promise<MailState>
  /** Reads what is new since the last time. `again` reads the two weeks from the beginning, also beside a list that is `locked`: what it finds then is for this run, and the other list is back as soon as there is a key. `ask` may open a window of Microsoft in which the person gives the permission.
   *  `quiet`: nobody pressed for it. Its sign-in asks for nothing, and it ends with `duo` where it would need the person. */
  read: (how?: { again?: boolean; ask?: boolean; quiet?: boolean }) => Promise<MailAnswer>
  stop: () => Promise<void>
  mark: (id: string, mark: MailMark) => Promise<void>
  /** Opens the thread in Outlook on the web, in the person's browser. */
  open: (id: string) => Promise<void>
  onStep: (handler: (step: MailStep) => void) => () => void
}
