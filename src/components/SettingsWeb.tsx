import { useState } from 'react'
import { Fact, Item, Press, Row, useAsk, Wrong } from './SettingsParts'

// The two accounts that are different on a phone. The sign-in to HRS is a page of its own there and nothing of it is saved. Without the
// calendar program of HRS Desktop on the computer which serves the page there is no calendar to sign in to, only the meetings from before.

export function WebHrs() {
  const ask = useAsk()
  const [failed, setFailed] = useState(false)
  const leave = (place: string, everywhere: boolean) => () =>
    void ask.press(place, () => window.hrsWeb!.signOut(everywhere)).then(() => setFailed(false), () => setFailed(true))
  return (
    <Row id="hrs" name="HRS" fact={<Fact>Signed in</Fact>}>
      <div className="set-part">
        {failed && <Wrong running={Boolean(ask.busy)}>Could not sign out. Check your connection and try again.</Wrong>}
        <div className="set-foot">
          <Press look="btn" word="Sign out" wait="Signing out…" about="HRS on this device" busy={ask.busy === 'out'} disabled={Boolean(ask.busy)} onPress={leave('out', false)} />
          <Press look="quiet" word="Sign out on every device" wait="Signing out…" busy={ask.busy === 'all'} disabled={Boolean(ask.busy)} onPress={leave('all', true)} />
        </div>
      </div>
    </Row>
  )
}

export const WebCalendar = () => (
  <Item data-row="calendar">
    <div className="set-row">
      <span className="set-name">Calendar</span>
      <Fact>{window.hrsWeb?.calendar ? 'From HRS Desktop' : 'Needs HRS Desktop on the computer'}</Fact>
    </div>
  </Item>
)
