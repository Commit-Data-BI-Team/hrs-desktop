import { expect, test } from '@playwright/test'
import { groundV2 } from '../../electron/ai/smartV2'

const edit = (field:string, change:string, op:Record<string,string>) =>
  ({ intent:'edit', field, change, ops:[{ action:'change', ...op }] })

const cases = [
  // One-sided proposals for a turn that states the whole replacement range.
  { text:"Change yesterday's report to 10:00-11:00",
    raw:edit('start','10:00',{ customer:'yesterday', day:'yesterday', start:'10:00' }),
    want:{ intent:'edit', field:'range', change:'10:00-11:00', customer:'' } },
  { text:'תשנה את הדיווח של אתמול ל-10:00 עד 11:00',
    raw:edit('end','11:00',{ customer:'את', day:'אתמול', end:'11:00' }),
    want:{ intent:'edit', field:'range', change:'10:00 עד 11:00', customer:'' } },
  // A real selector survives the range.
  { text:"Change yesterday's Acme report to 10:00-11:00",
    raw:edit('end','11:00',{ customer:'Acme', day:'yesterday', end:'11:00' }),
    want:{ intent:'edit', field:'range', change:'10:00-11:00', customer:'Acme' } },
  // Start-only, a comment and two quoted ranges stay as proposed.
  { text:"Change yesterday's start to 10:00",
    raw:edit('start','10:00',{ day:'yesterday', start:'10:00' }),
    want:{ intent:'edit', field:'start', change:'10:00' } },
  { text:'תשנה את ההתחלה של אתמול ל-10:00',
    raw:edit('start','10:00',{ day:'אתמול', start:'10:00' }),
    want:{ intent:'edit', field:'start', change:'10:00' } },
  { text:"Change yesterday's comment to moved to 10:00-11:00",
    raw:edit('comment','moved to 10:00-11:00',{ day:'yesterday', note:'moved to 10:00-11:00' }),
    want:{ intent:'edit', field:'comment', change:'moved to 10:00-11:00' } },
  { text:"Change yesterday's report from 9:00-10:00 to 10:00-11:00",
    raw:edit('start','10:00',{ day:'yesterday', start:'10:00' }),
    want:{ intent:'edit', field:'start', change:'10:00' } },
]

for (const { text, raw, want } of cases) {
  test(`smart v2 edit grounding: ${text}`, async () => {
    expect(await groundV2(raw, text)).toMatchObject(want)
  })
}
