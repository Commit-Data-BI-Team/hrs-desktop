import type { ThreadAnswer, ThreadItem } from '../botti/contract'
import type { Data, ThoughtAnswer } from '../botti/page'

// What the page, the app behind it and a language model say to each other. No provider, no React, no HRS here.

/** 'local' is the model on this computer. 'chatgpt' is the person's own ChatGPT plan, 'openai' a key of the OpenAI platform. */
export type EngineId = 'claude' | 'chatgpt' | 'openai' | 'gemini' | 'grok' | 'mistral' | 'deepseek' | 'groq' | 'openrouter' | 'azure' | 'local'

/** Why an engine gave no answer. The page has one short sentence for each. */
export type AiProblem =
  | 'key' // refused, expired or withdrawn
  | 'credit' // nothing left to pay with
  | 'limit' // too many requests, or the limit of the plan
  | 'busy' // the service has a problem of its own
  | 'network' // it was not reached
  | 'refused' // it does not want to answer this
  | 'form' // its answer could not be read
  | 'file' // it could not read the documents: too long, damaged, or with a password
  | 'program' // the program for the sign-in to Claude did not run on this computer
  | 'withheld' // the computer did not hand over the key or the sign-in, for example after "Deny" at the Keychain. It is still there
  | 'off' // the Google project of the key does not have the Gemini API turned on
  | 'billing' // the Google project of the key has no billing
  | 'stopped' // the person cancelled

export type AiState = {
  /** The engine in use. null: the rules of the app read alone. */
  engine: EngineId | null
  /** The model in use, and what its service calls it. */
  model: string
  modelName: string
  /** The engines that have a key or a sign-in here. */
  kept: EngineId[]
  /** The engine in use has a sign-in in the browser and not a key. ChatGPT always has one, Claude can have either. */
  signedIn?: true
  /** The ChatGPT account or the Claude Console account in use, and the address of the Azure resource. Never a key. */
  who: string
  /** What the last request to it met. null: it answered. */
  problem: AiProblem | null
  /** A sign-in to Claude that is on its way. */
  signingIn?: SigningIn
}
/** The program for it is fetched, the browser is awaited, or Claude is tried. page: an address that ends with a code, when the browser does not come back by itself. */
export type SigningIn = { at: 'program'; percent: number } | { at: 'browser'; page: string } | { at: 'claude' }
export type AiModel = { id: string; name: string }

/** One line of a conversation. `engine` is a Step as JSON, `app` is what the app answered to a "look". Only the page keeps it. */
export type Turn = { from: 'person' | 'engine' | 'app'; text: string }
/** facts: what the app knows, written for a model (src/ai/facts.ts). The rules and the form are added by the app behind the page (src/ai/prompt.ts). */
export type AiCall = { facts: string; turns: Turn[] }
export type AiAnswer = { step: Step } | { problem: AiProblem }

/** What the documents of a project say. total and day, the hours of a working day: 0 when they do not say it. note: what the person has to check, or ''. */
export type Plan = { tasks: PlanTask[]; total: number; day: number; note: string }
/** hours or days, as the documents give it. Both 0: they give none. */
export type PlanTask = { name: string; description: string; hours: number; days: number }
/** Why a document cannot be read. */
export type PaperProblem =
  | 'old' // Word or PowerPoint from before 2007
  | 'locked' // with a password
  | 'damaged'
  | 'empty' // nothing to read in it
  | 'long' // more than an engine takes
  | 'together' // each one is short enough, all of them are not
  | 'unseen' // a PDF or a picture, and the engine takes only text
  | 'kind' // no document
  | 'picture' // a kind of picture that neither an engine nor this computer reads
  | 'gone' // moved or deleted since it was chosen
/** paper: the name of the document that cannot be read. silent: the engine stopped in the middle of its answer. */
export type PlanAnswer = { plan: Plan } | { problem: AiProblem | 'silent' } | { paper: string; why: PaperProblem }

/** What Cancel can end: the question of Smart Log (turn), the one of Botti (think), the attempt to connect an engine. */
export type Stoppable = 'turn' | 'think' | 'connect'
export type AiApi = {
  state(): Promise<AiState>
  onChange(listener: (state: AiState) => void): () => void
  /** Tries the key with one small request. It is kept only when the engine accepted it. address: only for Azure. */
  connect(engine: EngineId, key: string, address?: string): Promise<AiState>
  /** Use an engine that is kept already. */
  use(engine: EngineId | null): Promise<AiState>
  models(): Promise<AiModel[]>
  model(id: string): Promise<AiState>
  /** Forgets the key or ends the sign-in. */
  forget(engine: EngineId): Promise<AiState>
  /** "Continue with ChatGPT": the address to open, and who signed in here before. other: for somebody else than that. */
  signIn(other?: boolean): Promise<{ address: string; who: string }>
  /** On the computer itself the way back is caught, and '' waits for it. On a phone it is pasted. */
  signedIn(pasted: string): Promise<AiState>
  /** Signs in to the Claude Console in the browser of this computer, and answers when that is over. `signingIn` of the state tells how far it is.
      join: does not begin one, but waits for the one that is on its way. */
  signInClaude(join?: boolean): Promise<AiState>
  /** The code of its page, for a browser that did not come back. false: it cannot be right, and the browser is still awaited. */
  signInCode(code: string): Promise<boolean>
  turn(call: AiCall): Promise<AiAnswer>
  /** The next step to a page of Botti (src/botti/think.ts). */
  think(call: AiCall): Promise<ThoughtAnswer>
  /** Ends this one. What another part of the app has asked goes on. */
  stop(what: Stoppable): Promise<void>
  /** Which comments are about the same matter. The items are those of threadItems (src/ai/threads.ts), and lineage (src/botti/threads.ts) takes the answer. */
  threads(items: ThreadItem[]): Promise<ThreadAnswer>
  stopThreads(): Promise<void>
  /** Reads documents that were chosen with selectIntegrationAttachments, by their ids. */
  plan(files: string[]): Promise<PlanAnswer>
  stopPlan(): Promise<void>
}

/** What an engine answers. Every field is always there, so that every service accepts the form; what a kind does not use is empty. */
export type Step = {
  /** look: the app shows these tables and asks again. report: new reports. change: the draft on the screen, as it is after the change.
   *  edit: reports that HRS has already. answer: to a question. ask: one question back. */
  kind: 'look' | 'report' | 'change' | 'edit' | 'answer' | 'ask'
  /** answer and ask: the words for the person. report, change, edit: a short remark, or ''. */
  text: string
  /** ask: up to four answers to press. */
  choices: string[]
  /** answer: the number of the table that goes with it, counted from 1 over the whole conversation. 0: none. */
  table: number
  look: Query[]
  rows: StepRow[]
  edits: StepEdit[]
}
/** What a report takes from the person, and what the engine added to it. */
export type Guess = 'day' | 'hours' | 'task' | 'comment'
export type StepRow = {
  /** YYYY-MM-DD */
  date: string
  /** HH:MM. Both '' when only the length is known; the app then finds the free time. */
  from: string
  to: string
  /** The length when from and to are ''. Otherwise 0. */
  minutes: number
  /** "t12" of the facts. '' when it is open which one. */
  task: string
  /** The customer as the facts write it, when `task` is ''. */
  customer: string
  comment: string
  /** "m3" of the facts, when the report is this meeting. */
  meeting: string
  /** The person's own words that this report comes from. */
  said: string
  guessed: Guess[]
}
/** '' and 0 mean: stays as it is. */
export type StepEdit = { report: string; remove: boolean; date: string; from: string; to: string; minutes: number; task: string; comment: string }

/** A question to the app. It computes, the engine never does. Empty lists and '' mean: all, none. */
export type Query = {
  /** reports: the person's own. days: with target and gap. team: colleagues, only for a manager. caps: hour budgets of projects. */
  about: 'reports' | 'days' | 'meetings' | 'team' | 'caps'
  from: string
  to: string
  /** A second time to compare with. */
  versusFrom: string
  versusTo: string
  customers: string[]
  projects: string[]
  tasks: string[]
  people: string[]
  /** Words in the comment or in the title of the meeting. */
  words: string
  by: '' | 'customer' | 'project' | 'task' | 'person' | 'day' | 'week' | 'month' | 'weekday'
  /** days: missing has no report, short has too few hours, gaps are both, over has more than the target, off is no workday. meetings: toReport. */
  only: '' | 'missing' | 'short' | 'gaps' | 'over' | 'off' | 'toReport'
  /** The single reports or meetings instead of sums. */
  list: boolean
}
/** What the app answers: for the engine as JSON, for the person as a small table. Every number in it is final and written as people read it ("37:30"). */
export type Table = {
  title: string
  head: string[]
  rows: string[][]
  /** The same columns, or empty. */
  total: string[]
  /** What the reader has to know: a month that did not load, the names that were not found and those that are close. */
  notes: string[]
  /** The same as values, for a chart. It stays in the app. */
  data?: Data
}
/** What stands on the screen after a question. */
export type Answer = { question: string; text: string; table: Table | null }

/** What a shared task can hold. Jira takes 255 letters for a name. */
export const TASK_LENGTHS = { name: 240, notes: 4000 }

/** At most so many tables are looked up for one sentence, and so many at once. */
export const LOOKS = 4, TABLES = 4
