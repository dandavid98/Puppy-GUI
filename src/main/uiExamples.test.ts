import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The grey example text in a box is read by everyone who uses Puppy, so it must not name one company's product, domain or team:
// it would read as a thing they are meant to type. (The built-in Seller Insights pack is a feature, not an example, and is not here.)
const COMPANY = /walmart|wal-mart|aitrace|seller|gmv|marketplace/i
const PLACEHOLDER = /placeholder=(?:"([^"]*)"|'([^']*)'|\{`([^`]*)`\}|\{'([^']*)'\})/g

// Read as source, from the Node side: the renderer's own build has no file system, and should not.
const folder = join(__dirname, '../renderer/src/components')
const components = readdirSync(folder).filter((file) => file.endsWith('.tsx'))

describe('example text in the boxes', () => {
  it('finds the components to read, so this cannot pass by reading nothing', () => {
    expect(components.length).toBeGreaterThan(20)
    const found = components.flatMap((file) => [...readFileSync(join(folder, file), 'utf8').matchAll(PLACEHOLDER)])
    expect(found.length).toBeGreaterThan(10)
  })

  it.each(components)('%s names no company in its examples', (file) => {
    const examples = [...readFileSync(join(folder, file), 'utf8').matchAll(PLACEHOLDER)].map((match) => match.slice(1).find(Boolean) ?? '')
    expect(examples.filter((text) => COMPANY.test(text))).toEqual([])
  })
})
