/** Text without a word about its letters: UTF-8, UTF-16 with its mark, or the Hebrew of old Windows files. */
export function letters(bytes: Uint8Array): string {
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : ''
  try { return new TextDecoder(wide || 'utf-8', { fatal: true }).decode(bytes) } catch { return new TextDecoder('windows-1255').decode(bytes) }
}
