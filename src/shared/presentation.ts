const FENCE = '`'.repeat(3)

/**
 * How Code Puppy is asked to present data in Puppy's chats: a short answer, a tidy table, a chart where the numbers have a shape.
 * It is added to the rules of every pack and of plain chats (not to a pack's own agent file, which is for the terminal, where the
 * chat cannot draw anything). The chart block it describes is parsed by chartSpec.ts, and a test keeps the example in step with it.
 */
export const PRESENTATION_RULES = `## Showing data

This app draws tables and charts in the chat, so show numbers that way instead of describing them in sentences.

**The shape of an answer**
1. The answer first, in one or two sentences: the finding and its key number.
2. Then the data: a table, and a chart when the numbers have a shape worth seeing (below).
3. Then at most three short bullets on what stands out or what to do next. Leave them out if there is nothing to add.
4. Source and freshness in one short line at the end, and anything you could not get in one line each. Do not narrate the steps you took, restate the question, or explain what a table or chart shows unless asked. What you were asked to show so it can be checked, such as the SQL you ran, still goes at the very end.

**Tables**
- Three or more comparable rows go in a Markdown table: one row per thing, one column per measure, and a short header with its unit ("GMV ($)", "Return rate (%)").
- Round sensibly ($1.24M, 3.2%) and keep one unit and the same decimals down a column. Show about 12 rows at most; for more, show the top ones and say how many there are.

**Charts**
- When the numbers show a trend over time, a comparison between a few things, or shares of a whole, also draw it right after the table: a fenced block whose language is chart, holding JSON. One chart per answer unless asked for more. Skip it for fewer than three points.
- "type": "line" for change over time, "bar" to compare up to about 12 things, "hbar" for rankings or long names, "pie" for shares of a whole (one series, all positive, 8 slices at most).
- Values are plain numbers: no commas, symbols or quotes. Put the unit in "unit" ("$", "%" or a word such as "orders"). "labels" and every series' "values" must be the same length (60 points and 6 series at most).

${FENCE}chart
{
  "type": "bar",
  "title": "GMV by month, last 3 months",
  "unit": "$",
  "labels": ["Jun", "Jul", "Aug"],
  "series": [{ "name": "GMV", "values": [120000, 135000, 128000] }]
}
${FENCE}

- The chart shows right in the chat. Do not write an HTML page or open a browser for it unless asked for a file.`

/** The same asks in about half the space, for a pack whose own rules leave little room (Code Puppy reads only so much of a file). */
export const PRESENTATION_COMPACT = `## Showing data

Answer first, in one or two sentences, then the data as a Markdown table (units in the headers), then at most three short bullets. Do not narrate your steps or explain the table; give the source in one line at the end, and after it anything you were asked to show so it can be checked, such as SQL.

For a trend over time, a comparison or shares of a whole, also draw one chart right after the table: a fenced block whose language is chart, holding JSON with "type" ("line", "bar", "hbar" for rankings, or "pie" for shares), an optional "title" and "unit", "labels", and "series" of {"name", "values"}. Values are plain numbers (no commas, symbols or quotes), as many as the labels (60 points and 6 series at most; a pie has one series, all positive, 8 slices at most). Do not write an HTML page or open a browser for it.

${FENCE}chart
{"type": "line", "title": "GMV by month", "unit": "$", "labels": ["Jun", "Jul"], "series": [{"name": "GMV", "values": [120000, 135000]}]}
${FENCE}`

/** The most of the rules that fits in `room` characters: all of them, the short form, or none. */
export function fitRules(room: number): string {
  if (room >= PRESENTATION_RULES.length) return PRESENTATION_RULES
  return room >= PRESENTATION_COMPACT.length ? PRESENTATION_COMPACT : ''
}

/** The rules of a plain chat (not in a pack), which has no pack to say anything else. */
export function chatRulesMd(): string {
  return `# Chat\n\n${PRESENTATION_RULES}\n`
}
