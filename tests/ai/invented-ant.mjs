// An invented "ant" for the tests of the sign-in to Claude: a small program that answers as the real one does (version 2.24.0), put where
// HRS Desktop looks for it. No browser, no network and no real account. Only for the Mac and Linux, because it is a script.
//   const ant = inventedAnt(userData); ant.is({ browser: 'yes' }); ant.asked()
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export const WHO = 'Acme · dana@example.invalid', CODE = 'invented-code#invented', PAGE = 'https://platform.claude.com/oauth/authorize?code=true&state=invented'

/** Runs as the program. */
function program(fs, at) {
  const [, , , what, ...rest] = process.argv, home = process.env.ANTHROPIC_CONFIG_DIR, is = () => JSON.parse(fs.readFileSync(at + '/is.json', 'utf8'))
  const file = home + '/credentials/default.json', say = text => process.stderr.write(text + '\n'), now = is()
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }
  const keep = token => { for (const one of ['configs', 'credentials']) fs.mkdirSync(home + '/' + one, { recursive: true }); fs.writeFileSync(home + '/configs/default.json', '{}'); fs.writeFileSync(file, JSON.stringify({ token }), { mode: 0o600 }) }
  const names = Object.keys(process.env)
  fs.appendFileSync(at + '/asked.txt', JSON.stringify({ what, rest, pid: process.pid, anthropic: names.filter(name => /^ANTHROPIC_/i.test(name)), others: names.includes('INVENTED') }) + '\n')
  if (what === 'login') {
    say('Opening your browser to authenticate...'); say("If your browser doesn't open, visit the URL below and paste the code here:\n"); say(PAGE); say('\nWaiting for authentication...'); process.stderr.write('Code: ')
    const done = (code, text) => { if (!code) keep(1); say(text); process.exit(code) }, exchange = 'exchange code for token: '
    // It reads one code. Of one with another state, or of an empty one, it says nothing and waits on for the browser.
    process.stdin.setEncoding('utf8').once('data', text => {
      const [code, state] = text.trim().split('#')
      if (!code || state !== undefined && state !== CODE.split('#')[1]) return
      if (code === CODE.split('#')[0]) done(0, 'Logged in'); else done(1, exchange + 'token endpoint returned 400 Bad Request (request_id=invented): {"error":"invalid_grant"}')
    })
    const ends = {
      yes: [0, '✓ Logged in to Acme as dana@example.invalid'], no: [1, 'authorization denied: access_denied: '], late: [1, 'timed out waiting for authorization'],
      offline: [1, exchange + 'Post "https://platform.claude.com/v1/oauth/token": dial tcp: lookup platform.claude.com: no such host'],
      down: [1, exchange + 'token endpoint returned 503 Service Unavailable (request_id=invented): '], full: [1, 'write credentials: write default.json: no space left on device']
    }
    setInterval(() => { const end = ends[is().browser]; if (end) done(...end) }, 20)
  }
  if (what === 'print-credentials') {
    const got = read()
    if (!got) { say('not logged in'); process.exit(1) }
    if (now.expired && now.renews === 'offline') say('warning: token for profile "default" is expired and refresh failed: dial tcp: lookup platform.claude.com: no such host')
    else if (now.expired && now.renews === 'refused') say('warning: token for profile "default" is expired and refresh failed: token endpoint returned 400 Bad Request (request_id=invented): {"error":"invalid_grant"}')
    else if (now.expired) { keep(got.token + 1); got.token++; fs.writeFileSync(at + '/is.json', JSON.stringify({ ...now, expired: false })) }
    process.stdout.write('token-' + got.token + '\n')
  }
  if (what === 'status') process.stdout.write('Active profile:  default\n' + (now.nameless ? '' : '  Logged in to Acme as dana@example.invalid\n'))
  if (what === 'logout') {
    const end = () => { if (read() && now.renews === 'offline') say('warning: could not revoke the tokens for profile "default" on the server'); fs.rmSync(file, { force: true }); say('✓ Logged out of profile "default".'); process.exit(0) }
    if (now.slow) setInterval(() => { if (!is().slow) end() }, 20); else end()
  }
}

/** The script itself, for a folder in which the test says how things are. */
export const scriptFor = at => `#!/bin/sh\nexec '${process.execPath}' '${at}/ant.cjs' "$@"\n`
/** at: where it keeps what it was asked. */
export function prepare(at) {
  mkdirSync(at, { recursive: true })
  writeFileSync(at + '/ant.cjs', `const CODE = ${JSON.stringify(CODE)}, PAGE = ${JSON.stringify(PAGE)}\n;(${program})(require('node:fs'), ${JSON.stringify(at)})\n`)
  const all = {}, asked = () => existsSync(at + '/asked.txt') ? readFileSync(at + '/asked.txt', 'utf8').trim().split('\n').map(line => JSON.parse(line)) : []
  const it = {
    /** browser: what comes of it there, 'yes', 'no' or 'late', or what goes wrong after it, 'offline', 'down' or 'full'. expired: the hour of the token is over. renews: 'offline' or 'refused', when that does not work. nameless: its status does not say who it is. slow: signing out lasts until this is false again. */
    is(next) { writeFileSync(at + '/next.json', JSON.stringify(Object.assign(all, next))); renameSync(at + '/next.json', at + '/is.json') },
    /** What it was started with, and the same as one word each. */
    asked, words: () => asked().map(({ what }) => what),
    /** Whether the one that waits for the browser still runs. */
    waits: () => asked().some(({ what, pid }) => { try { return what === 'login' && process.kill(pid, 0) } catch { return false } })
  }
  it.is({ browser: '' })
  return it
}
export function inventedAnt(userData) {
  const at = path.join(userData, 'invented-ant'), root = path.join(userData, 'claude/program/2.24.0'), it = prepare(at)
  mkdirSync(root, { recursive: true }); writeFileSync(path.join(root, 'ant'), scriptFor(at)); chmodSync(path.join(root, 'ant'), 0o755)
  return { ...it, home: path.join(userData, 'claude/sign-in') }
}
