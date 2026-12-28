import { expect, test } from '@playwright/test'
import { failed, readable } from '../../src/plainWords'
import { signInWords, startWords } from '../../src/signInWords'

const PAGE = '<!DOCTYPE html><html><head><title>502 Bad Gateway</title></head><body><center><h1>502 Bad Gateway</h1></center></body></html>'

test('a message keeps what happened and loses what only a program can read', () => {
  expect(readable(`Error invoking remote method 'hrs:logWork': Error: HRS rejected the save (400). {"detail":"Overlapping hours on this day: 09:00-12:20"} Nothing was saved.`))
    .toBe('HRS rejected the save. Overlapping hours on this day: 09:00-12:20. Nothing was saved.')
  expect(readable('HRS_DAY_CHANGED: Refresh and review the changed day before saving.')).toBe('Refresh and review the changed day before saving.')
  expect(readable(`Saved in HRS: 2026-12-21. Only retry unsaved meetings. ${PAGE}`)).toBe('Saved in HRS: 2026-12-21. Only retry unsaved meetings.')
  expect(readable("Error invoking remote method 'hrs:getReports': Error: AUTH_REQUIRED")).toBe('HRS ended the sign-in. Sign in again.')
  expect(readable("Error invoking remote method 'hrs:logWork': Error: HRS_TEMPORARY_UNAVAILABLE: HRS returned 503")).toBe('HRS is not available at the moment.')
  // Sentences of the app stay as they are, also with names and braces that are no JSON.
  for (const text of ['Ledger review is capped at 40:00.', 'סופרמרקט הדגמה (2) overlaps 09:00–12:00.', 'Task {draft} was renamed.']) expect(readable(text)).toBe(text)
})

test('a failure says what happened first, and gives a reason only when a person can read it', () => {
  const file = 'The file could not be saved.'
  expect(failed(file, new Error("Error invoking remote method 'app:saveExport': Error: EACCES: permission denied, open '/Users/dana/Reports/a.xlsx'")))
    .toBe('The file could not be saved. This folder is protected. Choose another one.')
  expect(failed(file, new Error('TypeError: fetch failed (https://demo.example.invalid/rest/v1/work_reports?select=*)'))).toBe('The file could not be saved. There is no connection.')
  expect(failed(file, 'JIRA 400: {"errorMessages":[],"errors":{"parent":"The epic is closed"}}')).toBe('The file could not be saved. The epic is closed.')
  expect(failed(file, 'Only a manager can rename it.')).toBe('The file could not be saved. Only a manager can rename it.')
  expect(failed(file, 'Shared tasks database is not installed. Apply Supabase migration 002_shared_fictive_tasks.sql.')).toBe('The file could not be saved. It is not set up for the team yet.')
  for (const raw of [`Unexpected token < in JSON at position 0 while reading ${PAGE}`, "Cannot read properties of undefined (reading 'reports')", 'JIRA 400: {"errorMessages":["cut o', PAGE, '', undefined]) expect(failed(file, raw)).toBe(file)
})

test('what the team server says about itself becomes words of the app', () => {
  const said = (raw: string) => failed('The name could not be saved.', Error(`Error invoking remote method 'supabase:renameSharedFictiveTask': Error: ${raw}`))
  for (const raw of ['Auth session missing!', 'Invalid Refresh Token: Refresh Token Not Found', 'JWT expired', 'Sign in to Supabase to load reports.', 'The team data is not connected. Connect it in Settings.'])
    expect(said(raw)).toBe('The name could not be saved. The team data is not connected. Connect it in Settings.')
  for (const raw of ['upstream connect error or disconnect/reset before headers. reset reason: connection termination', 'no healthy upstream', 'Bad Gateway', 'Service Unavailable',
    'Could not query the database for the schema cache. Retrying.', 'Database error querying schema']) expect(said(raw)).toBe('The name could not be saved. The server does not answer at the moment.')
})

test('a list of the team that could not be read has one plain reason, whatever the server or the network answered', () => {
  const list = 'The projects could not be loaded.', partial = 'Partial report: completeness could not be verified. Refresh before exporting.'
  const said = (error: string) => failed(list, new Error(`Error invoking remote method 'supabase:getWorkReports': Error: ${error}`))
  for (const raw of ['{}', PAGE]) expect(said(raw)).toBe(list)
  for (const before of ['', `${partial} `]) {
    expect(said(`${before}The team data does not answer.`)).toBe(`${list} The team data does not answer.`)
    expect(said(`${before}TypeError: fetch failed`)).toBe(`${list} There is no connection.`)
    expect(said(`${before}canceling statement due to statement timeout`)).toBe(`${list} It took too long to answer.`)
  }
  for (const raw of [partial, `${partial} ${PAGE}`, `${partial} {}`]) expect(said(raw)).toBe(`${list} The list did not arrive completely.`)
})

test('the sign-in says why it is there, whatever the check of the session answered', () => {
  const now = { error: null, away: false, late: false, asked: false, saved: true, automatic: true }
  const ended = ['Your HRS session ended.']
  for (const error of ["Error invoking remote method 'hrs:checkSession': Error: Session expired. Please log in again.", 'Session expired. Please login again.', "Error invoking remote method 'hrs:getReports': Error: AUTH_REQUIRED"])
    expect(signInWords({ ...now, error })).toEqual(ended)
  // Nobody was signed in before, so no session can have ended.
  expect(signInWords({ ...now, error: 'Session expired. Please login again.', saved: false, automatic: false })[0]).toBe('You are not signed in to HRS.')
  // The app tries again by itself only with a saved password; only then it may say so.
  const away = { ...now, error: 'HRS is temporarily unavailable.', away: true }
  expect(signInWords(away)[1]).toBe('Trying again every minute.')
  expect(signInWords({ ...away, automatic: false })[1]).toBe('Check your connection.')
  expect(signInWords({ ...now, error: PAGE })).toEqual(['The sign-in could not be checked.'])
})

test('the start says what it waits for', () => {
  expect(startWords('Rechecking approved HRS session…')).toBe('Checking the sign-in to HRS…')
  expect(startWords('Loading Jira tasks 2/7…')).toBe('Loading Jira tasks, 2 of 7…')
  expect(startWords('HRS is temporarily unavailable. Retrying…')).toBe('HRS does not answer. Trying again…')
  expect(startWords('A new step of the start')).toBe('Starting…')
})
