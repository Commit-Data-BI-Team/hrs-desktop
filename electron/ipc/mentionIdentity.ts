// Editor tokens contain labels, not IDs. Never silently pick the last user
// when a stale draft or a second directory search introduces a collision.
export function uniqueMentions<T extends { label: string }>(mentions: T[], id: (value: T) => string) {
  const byLabel = new Map<string, T>()
  for (const mention of mentions) {
    const key = mention.label.trim().toLocaleLowerCase()
    const previous = byLabel.get(key)
    if (previous && id(previous) !== id(mention))
      throw Error('Ambiguous mention: ' + mention.label + '. Remove it and select the intended user.')
    byLabel.set(key, mention)
  }
  return byLabel
}

/** For a service that does not know this person: the name alone. The id behind it only tells two people of one name apart. */
export const nameOnly = (label: string) => '@' + label.trim().replace(/ \((?:jira|slack):[^)]*\)$/, '')
