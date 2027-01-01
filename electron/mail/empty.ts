// The sign-in of HRS and the settings only say here who uses this computer from now on, or that somebody else does. They need nothing else of the mail.

let empty = () => {}, named: (login: string) => void = () => {}
/** work: ends a reading that runs, and removes all that is kept. who: hears how HRS greets the one who is signed in. */
export const whenEmptied = (work: () => void, who: (login: string) => void) => { empty = work; named = who }
export const emptyMail = () => empty()
/** The mail of anybody else goes away. */
export const mailIsFor = (login: string) => named(login)
