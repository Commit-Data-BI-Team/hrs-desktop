export const SMART_MODEL = 'qwen3:4b'
export const MODEL_BYTES = 2497293931
/** What the one download brings: the model, and the program that runs it when it is not there yet. */
export const downloadSize = (model: { engineBytes: number }) => `${((MODEL_BYTES + (model.engineBytes || 0)) / 1e9).toFixed(1)} GB`
export type SetupAction = 'download' | 'later' | 'cancel' | 'enable' | 'disable' | 'dismiss'
export type ModelState = {
  phase: 'missing' | 'paused' | 'engine' | 'model' | 'checking' | 'ready' | 'off' | 'error' | 'unsupported'
  notice: boolean
  engineBytes: number
  completed?: number
  total?: number
  error?: string
}
/** What the local model reads and answers at most: longer texts and lists belong to the rules. */
export const MODEL_LIMIT = { text: 600, entries: 8 }
/** What Smart Log reads at once: a month with a line for every day. One line of it is read as a whole, which takes the longer the longer it is. */
export const SENTENCE_LIMIT = 6000, LINE_LIMIT = 1500
// Exact snippets of the input only. Numbers, IDs, destinations and times
// are resolved independently by the client, never supplied by the LLM.
// intent is the model's semantic proposal (new report vs. correction of a
// logged one). change is the verbatim new value of an edit and field says
// what it replaces ('' = several things, or not an edit). All three are
// absent when the reply has the former four-field shape.
// One report of a create. text is the user's own contiguous segment; every
// other string is a verbatim span of the input ('' = not written). day and
// until are date words, time/start/end/duration hour words - none of them is
// resolved here. workdays = each working day from day to until, inclusive.
export type SmartClause = {
  text: string; customer: string; project: string; task: string; note: string
  day: string; until: string
  period: 'single' | 'workdays' | 'week' | 'lastWeek' | 'nextWeek' | 'month' | 'monthToDate' | 'lastMonth'
  time: string; start: string; end: string; duration: string; fullDay: boolean
}
// One proposed step of a Smart Log 2.0 plan. Every string is a verbatim span of
// that user turn ('' = not written); nothing is a resolved date, hour or id.
// target selects an existing draft row, toCustomer receives transferred time.
export type SmartOp = {
  action: 'add' | 'split' | 'fill' | 'copy' | 'meetings' | 'change' | 'remove' | 'transfer' | 'same' | 'clarify'
  customer: string; task: string; note: string; day: string; until: string; exclude: string
  period: 'single' | 'workdays' | 'week' | 'lastWeek' | 'nextWeek' | 'month' | 'monthToDate' | 'lastMonth'
  scope: 'total' | 'daily' | 'ambiguous' | ''
  amount: string; start: string; end: string; target: string; toCustomer: string
}
// items lists every report of a structured create (one or more). planError
// replaces it when the plan is truncated, incomplete or not the user's words.
export type DraftHints = {
  customer: string; project: string; task: string; note: string
  intent?: 'create' | 'edit' | 'clarify'
  change?: string
  field?: 'start' | 'end' | 'duration' | 'range' | 'comment' | ''
  items?: SmartClause[]
  planError?: string
  v2?: SmartOp[]
}
export type SmartLogApi = {
  status(): Promise<ModelState>
  change(action: SetupAction): Promise<ModelState>
  onChange(listener:(state:ModelState)=>void): () => void
  extract(text:string,mode?:'plan'|'revise'): Promise<DraftHints>
  cancelExtraction(): Promise<void>
}

/** One click on the Log screen: list the short and empty past workdays of a month, or its unreported meetings, for review. */
export type SmartRequest = { id: number; kind: 'fill' | 'meetings'; month: string }
