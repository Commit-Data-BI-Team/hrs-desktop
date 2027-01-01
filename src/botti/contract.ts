import type { AiProblem } from '../ai/contract'

// Work in time order, and which piece of work goes back to which. Everything is made of the comments of the person's own reports.

/** One report of a month, as src/personalInsights.ts has it, with what the lineage needs. */
export type WorkRow = {
  date: string
  customer: string
  project: string
  minutes: number
  task?: string
  taskId?: number
  comment?: string
  from?: string
  to?: string
  meeting?: boolean
  missionId?: string
  issueKey?: string
}
/**
 * Why a step belongs to its thread. key: the same Jira issue, or the same key in the comment. words: the comments share their subject.
 * goes-on: the comment only says that it goes on ("המשך", "continued"). task: nothing but the same shared task connects them. ai: the engine said so.
 */
export type Why = 'first' | 'key' | 'words' | 'goes-on' | 'task' | 'ai'
/** The reports of one day on one matter. */
export type WorkStep = { date: string; minutes: number; text: string; rows: number[]; why: Why; shared: string[] }
/** One matter from its first report to its last one. */
export type WorkThread = {
  id: string
  /** What it is about, in the words of the comments. */
  name: string
  /** Where most of its hours are. */
  customer: string
  project: string
  /** Everywhere that it has hours, in that order, when it is more than one place: an issue can be on the tasks of two customers. */
  places?: { customer: string; project: string }[]
  /** The tasks that its reports are on. */
  tasks: string[]
  issueKeys: string[]
  first: string
  last: string
  days: number
  minutes: number
  steps: WorkStep[]
  /** Something that comes again and again, such as a weekly meeting, and not one piece of work. */
  series: boolean
  /** The threads that this one came out of, with the words that say so. */
  after: { id: string; words: string[] }[]
}
/** The work of one day on one matter, or of one customer when the comments say nothing. start: when it began, HH:mm or ''. */
export type WorkLine = { date: string; start: string; text: string; customer: string; minutes: number }
export type Lineage = { threads: WorkThread[]; /** For each row the place of its thread in threads, -1 for a comment that says nothing ("שוטף"). */ of: number[] }

/** One comment as the engine gets it: each different one once, with the days on which it was written. One that only names a step ("תיקון שאילתה") stands there once for every day. n counts from 1. */
export type ThreadItem = { n: number; days: string[]; customer: string; project: string; task: string; text: string; issue?: string }
/**
 * What the engine is asked for, and what it gives: the numbers of the comments that are one matter. Hours and days are never its business.
 * after: the matters that this one came out of, by their place in `threads`, counted from 0. An empty name is left to the app.
 */
export type ThreadPlan = { threads: { name: string; items: number[]; after: number[] }[] }
export type ThreadAnswer = { plan: ThreadPlan } | { problem: AiProblem }
