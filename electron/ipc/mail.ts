import { ipcMain, shell, type WebContents } from 'electron'
import type { EngineId } from '../../src/ai/contract'
import type { MailAnswer, MailMark, MailStep } from '../../src/mail/contract'
import * as account from '../ai/account'
import { whenEmptied } from '../mail/empty'
import * as kept from '../mail/kept'
import { readMailbox } from '../mail/read'
import { isOutlook } from '../mail/threads'
import { MicrosoftError, microsoftToken } from '../microsoft/token'
import { offline } from '../utils/secretVault'
import { validateEnum, validateExactObject, validateStringLength } from '../utils/validation'

// The person's own mail, which is read when they ask for it. The page gets tasks and never the text of a mail. Nothing of a mail stands
// in an error, and nothing is written to a log.

/** The invented mailbox of the tests. A real token never goes there, and no test asks Microsoft for one. */
const root = account.forTests(process.env.HRS_GRAPH_ORIGIN)
const invented: typeof microsoftToken = async () => {
  if (!root) throw new MicrosoftError('other')
  return { token: 'invented-token', account: 'dana.levi@acme.example.com', expires: Date.now() / 1000 + 3600, scopes: ['Mail.Read', 'User.Read'] }
}
const MARKS: readonly MailMark[] = ['', 'done', 'hidden']

/** sign: gives the token that reads the mail. */
export function registerMailIpc(tray: () => WebContents | undefined, sign: typeof microsoftToken = root || offline ? invented : microsoftToken) {
  const verify = (sender: WebContents) => { if (sender !== tray() || sender.isDestroyed()) throw Error('Tray only') }
  const on = (name: string, answer: (page: WebContents, ...args: unknown[]) => unknown) => ipcMain.handle('mail:' + name, (event, ...args) => { verify(event.sender); return answer(event.sender, ...args) })

  /** The engine for which the person pressed last. */
  let agreed: EngineId | null = null
  /** engine: the one in use at the press. */
  async function reading(page: WebContents, engine: EngineId | null, again: boolean, ask: boolean, quiet: boolean, stop: AbortController): Promise<MailAnswer> {
    const { signal } = stop, step = (step: MailStep) => { if (!signal.aborted && !page.isDestroyed()) page.send('mail:step', step) }
    /** When the person took another engine meanwhile, nobody stopped it: the state says who read the mail until now, and the page asks for the new one. */
    const ended = (): MailAnswer => account.state().engine === engine ? { stopped: true } : { state: kept.state() }
    await kept.open()
    if (signal.aborted) return ended()
    // Nobody signs in for nothing. The model on this computer is too small for whole threads, as for documents.
    if (!engine || engine === 'local') return { ai: 'key', state: kept.state() }
    const { locked, read, engine: was = engine } = kept.state()
    // In a new list beside the locked one everything is open again that was ticked off, so it begins only when the person wants that.
    if (locked && !again) return { state: kept.state() }
    // What begins by itself goes only to the engine for which the person pressed, now or before.
    if (!quiet) agreed = engine
    else if (agreed !== engine && !(read && was === engine)) return { state: kept.state() }
    let allowed = false
    try {
      const signIn = async (refused?: string) => {
        // The permission stays when a token ends, so it is asked for only once.
        const first = ask && !refused
        step({ at: first ? 'permission' : 'sign-in', done: 0, of: 0 })
        // What the sign-in has to say, such as the question of DUO, reaches the page by itself. A quiet one says nothing.
        const given = await sign({ need: 'Mail.Read', ask: first, quiet, refused, sender: page, signal, progress: () => {} })
        allowed = given.scopes.some(scope => /^mail\.read/i.test(scope))
        return given
      }
      let { token, account: who } = await signIn()
      // The mail goes to the engine of the press. When the person took another one meanwhile, they press for that one.
      if (signal.aborted || account.state().engine !== engine) return ended()
      kept.begin(who)
      const problem = await readMailbox({ token, account: who, signal, root, renew: async () => token = (await signIn(token)).token }, engine, stop, again, step)
      return problem ? { ai: problem, state: kept.state() } : { state: kept.state() }
    } catch (error) {
      if (!(error instanceof MicrosoftError)) return signal.aborted ? ended() : { microsoft: 'other' }
      if (error.problem === 'stopped') return ended()
      // The person gave the permission, and the mailbox says no all the same. To ask for it once more would lead here again.
      return { microsoft: allowed && error.problem === 'permission' ? 'admin' : error.problem, ...(error.message ? { why: error.message } : {}) }
    }
  }
  let running: { engine: EngineId | null; again: boolean; ask: boolean; quiet: boolean; stop: AbortController; done: Promise<MailAnswer> } | undefined
  async function read(page: WebContents, again: boolean, ask: boolean, quiet: boolean): Promise<MailAnswer> {
    const { engine } = account.state()
    while (running) {
      // A second press belongs to the reading that runs, unless it wants more than that one, or another engine. A quiet one gives up where a press goes on.
      if (!running.stop.signal.aborted && running.engine === engine && (running.again || !again) && (running.ask || !ask) && (!running.quiet || quiet)) return running.done
      running.stop.abort()
      await running.done
    }
    const stop = new AbortController(), mine = running = { engine, again, ask, quiet, stop, done: reading(page, engine, again, ask, quiet, stop).finally(() => { if (running === mine) running = undefined }) }
    return mine.done
  }
  // A reading that runs would bring back what is removed.
  const leave = () => { running?.stop.abort(); agreed = null; kept.empty() }
  whenEmptied(leave, login => { if (!kept.isFor(login)) leave() })

  on('state', async () => { await kept.open(); return kept.state() })
  on('read', (page, how) => {
    const { again, ask, quiet } = validateExactObject<{ again?: unknown; ask?: unknown; quiet?: unknown }>(how ?? {}, ['again', 'ask', 'quiet'], 'reading')
    return read(page, again === true, ask === true, quiet === true)
  })
  on('stop', () => running?.stop.abort())
  on('mark', async (_page, id, mark) => {
    await kept.open()
    kept.mark(validateStringLength(id, 1, 100), validateEnum(mark, MARKS))
    await kept.saved()
  })
  on('open', async (_page, id) => {
    await kept.open()
    const address = kept.webOf(validateStringLength(id, 1, 100))
    if (!isOutlook(address)) throw new Error('This mail has no address in Outlook on the web.')
    await shell.openExternal(address)
  })
}
