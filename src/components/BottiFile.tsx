import { IconFileSpreadsheet } from '@tabler/icons-react'
import { useSyncExternalStore } from 'react'
import type { AskStore } from '../botti/ask'
import { notesOf } from '../botti/compose'
import type { ExcelFile, Shown } from '../botti/page'
import { Short } from './BottiViews'
import './BottiFile.css'

/** The Excel file of an answer. On the computer it is in the Downloads folder by now, on a phone it is saved by a press. */
export function BottiFile({ store, shown: { page, tables }, file }: { store: AskStore; shown: Shown; file: ExcelFile }) {
  const kept = useSyncExternalStore(store.subscribe, () => store.fileAt(file)), state = kept?.state, isHere = state === 'saved'
  // What a view of the same table says below itself is not said twice.
  const said = notesOf(page.views, tables).flat(), notes = file.notes.filter(note => !said.includes(note))
  return (
    <section className="tu-card bf" aria-label="Excel file">
      <IconFileSpreadsheet className="bf-icon" size={26} stroke={1.5} aria-hidden="true" />
      <div className="bf-words">
        <bdi className="bf-name">{kept && 'name' in kept ? kept.name : file.name}</bdi>
        <span className="tu-muted" dir="ltr" role="status">{state === 'failed' ? 'Not saved' : state === 'gone' ? 'Moved or deleted' : file.said}</span>
      </div>
      <div className="bf-do">
        {isHere && <><button type="button" className="tu-link" onClick={() => void store.openFile(file, 'folder')}>Show in folder</button><button type="button" className="tu-btn" onClick={() => void store.openFile(file)}>Open</button></>}
        {!isHere && state !== 'saving' && <button type="button" className="tu-btn" onClick={() => void store.saveAs(file)}>Save</button>}
      </div>
      {!!notes.length && <div className="bv-notes bf-notes">{notes.map(note => <Short key={note} className="tu-small tu-muted">{note}</Short>)}</div>}
    </section>
  )
}
