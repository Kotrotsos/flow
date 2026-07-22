// Icon catalog search used by the design agent and MCP list_icons.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { searchIcons } from '../server/icons.js'

test('searchIcons finds azure icons by title, name and category', () => {
  const hits = searchIcons('kubernetes')
  assert.ok(hits.some((i) => i.set === 'azure' && i.name === 'kubernetes-services'))
  const byCat = searchIcons('networking', 'azure')
  assert.ok(byCat.length > 5, 'category search yields results')
  assert.ok(byCat.every((i) => i.set === 'azure'))
})

test('searchIcons includes lucide names and caps results', () => {
  const db = searchIcons('database')
  assert.ok(db.some((i) => i.set === 'lucide' && i.name === 'database'))
  assert.ok(searchIcons('a').length <= 40, 'results capped')
  assert.deepEqual(searchIcons('zzz-no-such-icon'), [])
})
