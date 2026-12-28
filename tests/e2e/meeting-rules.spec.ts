import { expect, test } from '@playwright/test'
import { meetingPeople, ownSide, ruleFor, typedRule } from '../../src/meetingRules'

const me = 'dana@office.example', boss = 'noa@office.example', guest = 'guest@acme.example'
const meetings = [[me, boss, guest], [me, 'eli@office.example'], [me, boss, 'kim@orchid.example']]

test('the customer of a meeting is remembered by its guest from outside, never by a colleague or by yourself', () => {
  const own = ownSide([me], meetings)
  expect(ruleFor([me, boss, guest], own)).toBe('email:' + guest)
  expect(ruleFor([boss, me], own)).toBeNull()
  expect(ruleFor([], own)).toBeNull()
})
test('the office is known from the meetings alone, but not from only a few of them', () => {
  expect(ruleFor([me, boss], ownSide([], meetings))).toBeNull()
  expect(ruleFor([guest], ownSide([], meetings))).toBe('email:' + guest)
  expect(ruleFor([guest, 'lee@acme.example'], ownSide([me], meetings.slice(0, 1)))).toBe('email:' + guest)
})
test('an address, a domain and a name are understood as they are typed', () => {
  for (const [typed, rule] of [
    [' Guest@Acme.example ', 'email:guest@acme.example'], ['acme.example', 'domain:acme.example'], ['@acme.example', 'domain:acme.example'],
    ['Dana Example', 'name:dana example'], ['נ.הדגמה', 'name:נ.הדגמה'], ['', ''], ['email:', ''],
    ['email: guest@acme.example', 'email:guest@acme.example'], ['domain:acme.example', 'domain:acme.example'], ['name:dana example', 'name:dana example']
  ]) expect(typedRule(typed), typed).toBe(rule)
})
test('every participant is one person, also with a comma inside the name', () => {
  const people = (participants: string | null, ...attendeeEmails: string[]) => meetingPeople({ participants, attendeeEmails })
  expect(people('Dana Example; נועה הדגמה', guest, me)).toEqual(['Dana Example', 'נועה הדגמה'])
  expect(people('Example, Dana; Katz, Omer; ', guest, me)).toEqual(['Example, Dana', 'Katz, Omer'])
  expect(people('Example, Dana', guest)).toEqual(['Example, Dana'])
  // A list from before this version.
  expect(people('Dana Example, נועה הדגמה', guest, me)).toEqual(['Dana Example', 'נועה הדגמה'])
  expect([people(null), people('')]).toEqual([[], []])
})
