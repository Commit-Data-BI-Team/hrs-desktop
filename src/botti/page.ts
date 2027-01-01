import type { AiProblem, Query, Table } from '../ai/contract'
import type { MailTask } from '../mail/contract'
import type { Lineage, WorkLine } from './contract'

// A page of Botti does not exist before somebody asks for it. The engine reads the question, looks at the data, sorts it into categories of
// its own when that helps, and then composes the page: whether a picture says it better than words, which one, and what stands first.
// This file is the language in which it does that. Nothing here knows a question. What a view shows always comes out of a table of the
// app, so a page can be put together in any way and every number on it is still right.

// ---------- the data ----------

/**
 * What hours can be added up by. work: one piece of work, which is a task with the same comment. thread: a matter that went on over several
 * days. group: the categories that the engine made for this question (Sorting). kind: for customers, or internal. hour: of the day.
 */
export type Dimension = 'customer' | 'project' | 'task' | 'work' | 'thread' | 'group' | 'kind' | 'person' | 'day' | 'week' | 'month' | 'weekday' | 'hour'

/** What a column holds. It decides the axis, the order and how a value is written. */
export type Kind =
  | 'name' // a customer, a person, a category: no order of its own
  | 'text' // a comment, a title
  | 'day' | 'week' | 'month' // YYYY-MM-DD, the first day of it
  | 'weekday' // 0 is Sunday
  | 'hour' // of the day, 0 to 23
  | 'time' // minutes after midnight
  | 'hours' // a length, in minutes
  | 'percent' | 'count' | 'number'
/**
 * of: whose names they are, so that a customer has the same colour on every chart. unit: what stands behind a number, such as "₪".
 * adds: false when several of its values cannot be added up, such as hours a day, or days that two customers share.
 */
export type Field = { name: string; kind: Kind; of?: Dimension; unit?: string; adds?: false }
/** null: not known, which is not the same as nothing. */
export type Cell = string | number | null
/** One report that a number is made of. whole: the report of which this is only a part, such as what of it was in one hour of the day. */
export type Behind = { date: string; from: string; to: string; minutes: number; customer: string; project: string; task: string; comment: string; person: string; /** As HRS numbers the task. */ taskId?: number; whole?: Behind }
/**
 * A table for drawing: every row, also those that an engine does not get to see, with one value for each field. A table by two dimensions has
 * one row for each pair here, whatever it looks like for reading.
 */
export type Data = {
  fields: Field[]
  rows: Cell[][]
  /** What all rows are together, for each field. null where that says nothing. */
  total?: Cell[]
  /** What the rows are added up by, one dimension or two, with the key of each row: two tables are set against each other by it, and categories remember it. */
  keys?: { of: Dimension | 'mail'; all: string[] }[]
  /** So many rows at the beginning are not in the words. */
  skipped?: number
  /** Those of the notes that only an engine needs, such as a formula that was wrong. A page does not show them. */
  hints?: string[]
  /** The reports of each row, for whoever wants to know where a number comes from. */
  behind?: Behind[][]
  /** The reports of a field in a row, where these are not those of its row: one time out of two, or all rows up to this one. null: they are. more: what only its sum has. */
  apart?: ({ of: (row: number) => Behind[]; more?: Behind[] } | null)[]
  /**
   * The rows are matters, or tasks out of the mail: in the same order. They are shown with everything that can be done with them.
   * lines: each row is the work of one day on one matter, so they are shown day by day. Its id is '' when the comment says nothing.
   * days: the first and the last day that count. A matter can be longer than that.
   */
  threads?: { all: Lineage; ids: string[]; lines?: WorkLine[]; days?: [from: string, to: string] }
  /** What is asked when a row is pressed, because the answer to it is what stands behind the row. '': nothing. */
  asks?: string[]
  mail?: MailTask[]
}

// ---------- what the engine asks for ----------

/** A column that the app computes from the others: "[Hours] * 250", "[Used] / [Cap] * 100", "running([Hours])". */
export type Calc = { name: string; how: string; as: 'hours' | 'percent' | 'count' | 'number'; unit: string }
/**
 * Only the rows for which this holds, by the name of a field. min: at least, max: at most. value: as it stands in the table, or an ISO day.
 * most, least: so many rows with the largest or the smallest values, of those that the other conditions leave.
 */
export type Where = { field: string; is: 'is' | 'not' | 'has' | 'min' | 'max' | 'most' | 'least'; value: string }
/** A question to the app. Empty lists and '' mean: all, none. */
export type Dig = Omit<Query, 'about' | 'by'> & {
  /** threads: matters from their first report to the last one. mail: what the mail asks for. findings: what stands out. */
  about: Query['about'] | 'threads' | 'mail' | 'findings'
  by: '' | Dimension
  /** A second dimension inside the first one: the customers of each week. */
  split: '' | Dimension
  /** Only what is in these categories. */
  groups: string[]
  /** "[5:Hours]" takes the value from table 5 of the conversation, out of the row that is about the same: the same customer, the same week. */
  calc: Calc[]
  where?: Where[]
}
/** The rows of a table, each in one category, as it suits the question. From then on `by: 'group'` adds up by them, for any time. */
export type Sorting = { table: number; /** What the categories are: "Type of work". */ name: string; groups: { name: string; rows: number[] }[] }

// ---------- what stands on a page ----------

/**
 * The form of a chart follows from what its fields stand for, as in a grammar: bar with x = Hours and y = Customer is a ranking, bar with
 * x = Week, y = Hours and color = Customer are stacked columns, cell with x = Week, y = Weekday and color = Hours is a calendar.
 */
export type Mark =
  | 'bar' | 'line' | 'area' | 'dot'
  | 'tick' // a short stroke at a value, such as the target on a bar
  | 'pie' | 'ring' | 'tile' // the parts of a whole: size and color
  | 'cell' // one field for each x and y, as strong as its color
  | 'span' // from x to x2: a plan in time, the hours of a day
  | 'flow' // from x to y, as wide as its size
/** Each is the name of a field, or ''. stack: how several colours share one bar. label: what is written at the mark. */
export type Layer = { mark: Mark; x: string; y: string; x2: string; color: string; size: string; label: string; stack: '' | 'stack' | 'share' | 'side' }
/** A line across a chart. at: a value as people write it ("9:00", "40", "2026-12-15"), or what the app computes: mean, median. */
export type Mean = { at: string; text: string }
/** One number out of a table. row: the first cell of its row, or 'total'. of: the field that holds the whole, for a bar under the number. */
export type Figure = { name: string; row: string; field: string; of: string }
export type Sort = '' | 'most' | 'least' | 'name'

export type View = {
  title: string
  /** A short line below, or ''. */
  note: string
  /** Two halves in a row stand beside each other. */
  width: 'full' | 'half'
} & (
  /** Words: a heading (a title alone), a summary, something to watch out for. Lines that begin with "- " are a list. */
  | { as: 'text'; text: string; tone: Tone }
  | { as: 'numbers'; table: number; figures: Figure[] }
  /** The first layer makes the axes, the others lie on it. facet: a small chart for each value of this field. top: the first so many, the rest as one. near: the names that matter here. */
  | { as: 'chart'; table: number; layers: Layer[]; facet: string; sort: Sort; top: number; lines: Mean[]; near: string[] }
  /** One line for each row: its name, one quiet line below it, a value at the end, a bar. group: a heading for each value of this field. */
  | { as: 'items'; table: number; name: string; more: string[]; value: string; bar: string; group: string; sort: Sort; top: number }
  /** The exact numbers. fields: which columns and in which order, [] for all. */
  | { as: 'table'; table: number; fields: string[]; sort: Sort; top: number }
)
export type Tone = '' | 'good' | 'warn' | 'bad'
export type Page = {
  /** The answer, in one to three sentences. */
  say: string
  views: View[]
  /** Other directions for this answer, in the words of the person. Mostly none. */
  next: string[]
  /** The answer comes as an Excel file, too. */
  file?: FileAsk
}
/** Which tables become sheets. reports: not the table itself, but the reports that it is made of, one in each row. name: '' when the app finds one. */
export type FileAsk = { name: string; sheets: { name: string; table: number; as: 'table' | 'reports' }[] }
/** The file itself, made by the app. said: "42 reports, 168:00". notes: what is not in it, or what one has to know about it. They stand in the file, too. content: base64. */
export type ExcelFile = { name: string; said: string; notes: string[]; content: string }
/** A page together with every table of its conversation. A view names its table by the number, counted from 1. */
export type Shown = { question: string; page: Page; tables: Table[]; file?: ExcelFile; /** "Export this" says nothing by itself: the question whose tables these are. */ of?: string }

// ---------- one step of the engine ----------

export type Thought =
  /** doing: what the person reads in the meantime. The sortings are done first, so the questions beside them can use them already. */
  | { kind: 'look'; doing: string; sort: Sorting[]; look: Dig[] }
  | { kind: 'page'; page: Page }
  | { kind: 'ask'; text: string; choices: string[] }
  /** These words are a report. Smart Log takes them. */
  | { kind: 'log'; text: string }
export type ThoughtAnswer = { thought: Thought } | { problem: AiProblem }

/** So many looks for one question, questions in one look, views on one page, and sheets in one file. */
export const LOOKS = 5, DIGS = 5, VIEWS = 6, SHEETS = 6

// ---------- what the app finds by itself ----------

/** Something that stands out in the person's own data. No engine is needed for it. */
export type Finding = {
  id: string
  /** "Acme took 62% of December". */
  text: string
  /** The number of it, for a table: what it is, now and before. */
  value: number | null
  before: number | null
  kind: Kind
  tone: Tone
  /** How much it matters, 0 to 100. */
  weight: number
  /** What is asked when it is pressed, or the day that is opened. */
  question: string
  day: string
}
/** The colour of a name, when it has one of its own. null: the next one of the chart. */
export type Tint = (field: Field, name: string) => string | null
