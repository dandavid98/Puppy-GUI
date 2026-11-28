/**
 * Tests only: take apart what `inlinePython` built, so tests read the script and
 * its arguments by meaning, not by position (one new interpreter flag once
 * shifted every index and broke four test files).
 */
export function parseInline(args: string[]): { script: string; rest: string[] } {
  const at = args.indexOf('-c')
  if (at < 0) throw new Error(`not an inline Python command: ${args.join(' ')}`)
  return { script: args[at + 1], rest: args.slice(at + 2) }
}
