/**
 * Do two texts say the same thing, whitespace aside? Code Puppy's replay trims each part of a message and the
 * window runs the parts together, so a reply streamed live as "Hello there" can come back as "Hellothere".
 * Both the window (telling repeated messages apart) and the main process (finding a message in Code Puppy's
 * saved history) must use this one rule, or they would disagree about which message is meant.
 */
export function sameText(a: string, b: string): boolean {
  return squash(a) === squash(b)
}

const squash = (text: string) => text.replace(/\s+/g, '')
