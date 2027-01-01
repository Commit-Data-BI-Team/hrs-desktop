/** The words of somebody else stand between two tags, and nothing in them can end that or begin another one: the "<" of such a tag becomes another sign.
    With the tag taken out, "<</note/note>" would be one again. */
export const framed = (text: string, ...tags: string[]) => text.replace(new RegExp(`<(?=[^\\p{L}\\p{N}<>]*(?:${tags.join('|')})\\b)`, 'giu'), '‹')
