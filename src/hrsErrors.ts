// Electron puts "Error invoking remote method '…': Error: " before every error of the main process, so its text is
// never equal to the code that was thrown there.
const SIGNED_OUT = /(?:Error invoking remote method '[^']*':\s*)?(?:Error:\s*)*(?<![\w])AUTH_REQUIRED\s*$/

export const SIGN_IN_AGAIN = 'HRS ended the sign-in. Sign in again.'
/** The answer to "Remove the saved ones" at the sign-in. HRS has its own page for the user name and password. */
export const SIGN_IN_REMOVED = 'The saved user name and password were removed.'
export const SIGN_IN_KEPT = 'The saved user name and password could not be removed.'
export const SIGN_IN_LEFT = 'The app forgot the saved sign-in, but the system keychain did not delete the password.'
/** HRS ended the sign-in. What was asked for was neither read nor saved. */
export const isSignedOut = (message: string) => SIGNED_OUT.test(message)
/** HRS's answer is worthless when a report was saved meanwhile. The next one is right, so such a read is done again. */
export const readAgain = <T>(read: () => Promise<T>) =>
  read().catch(error => (/changed\. Refresh/.test(String(error)) ? read() : Promise.reject(error)))
/** The same message with plain words in the place of the code. */
export const signedOutText = (message: string) => message.replace(SIGNED_OUT, SIGN_IN_AGAIN)
  .replace(/Error invoking remote method '[^']*':\s*(?:Error:\s*)?/g, '')
  .replace(/(?:HRS_TEMPORARY_UNAVAILABLE:\s*)?HRS returned \d{3}\b\.?/g, 'HRS is not available at the moment.')
  .replace(/(?:TypeError:\s*)?\bfetch failed\b\.?/g, 'There is no connection.')
