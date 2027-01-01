/** Screens that stay in the code while nothing leads to them. Take a name out of this list and its tab is back. */
const HIDDEN: readonly string[] = ['reports', 'sprints']

// The tests of the hidden screens start the app with HRS_E2E_HIDDEN_SCREENS=1, and the main process writes this address.
// In the phone version somebody could write it too, and would see two more screens of their own hours.
const forTests = typeof location !== 'undefined' && new URLSearchParams(location.search).get('hidden') === 'shown'

export const isHidden = (panel: string) => !forTests && HIDDEN.includes(panel)
