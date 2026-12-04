const ASSIGNMENT = /^(\s*(?:export\s+)?)([A-Za-z_][A-Za-z0-9_]*)(\s*=).*$/

/** The `NAME=value` lines of a `.env` file: `export` prefixes, quotes and trailing comments handled, the last of a repeated name wins. */
export function parseEnv(text: string): Record<string, string> {
  const values: Record<string, string> = {}
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line)
    if (!match) continue
    const [, name, raw] = match
    const quoted = /^(["'])(.*)\1/.exec(raw)
    values[name] = quoted ? quoted[2] : raw.replace(/\s+#.*$/, '')
  }
  return values
}

/**
 * The same file with `values` set, as `NAME="value"`, and every other line kept as it was. EVERY assignment of a
 * name is replaced, not just one: readers disagree on which of two wins (this file's `parseEnv` takes the last,
 * Python's dotenv-style loaders often the first), so leaving one stale would be a coin toss. A name not yet in
 * the file is added at its end. Commented-out lines are never touched.
 */
export function setEnvValues(text: string, values: Record<string, string>): string {
  for (const [name, value] of Object.entries(values)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error(`${name} is not a NAME for a NAME=value line.`)
    if (/["\r\n\\]/.test(value)) throw new Error(`The value for ${name} has a quote, backslash or line break: Puppy will not write it.`)
  }
  const missing = new Set(Object.keys(values))
  const lines = text.split(/\r?\n/).map((line) => {
    const match = ASSIGNMENT.exec(line)
    if (!match || !(match[2] in values)) return line
    missing.delete(match[2])
    return `${match[1]}${match[2]}${match[3]}"${values[match[2]]}"`
  })
  const body = lines.join('\n').replace(/\n*$/, '')
  const added = [...missing].map((name) => `${name}="${values[name]}"`)
  return [body, ...added].filter(Boolean).join('\n') + '\n'
}
