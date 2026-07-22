// Build server/iconsets/<set>/ from raw icon drops in asset/.
// Currently: Azure Public Service Icons — slugs the filenames, dedupes,
// copies the SVGs and writes a manifest the client picker consumes.
import fs from 'node:fs'
import path from 'node:path'

const SRC = 'asset/Azure_Public_Service_Icons/Icons'
const OUT = 'server/iconsets/azure'

const slugOf = (file) =>
  path.basename(file, '.svg')
    .toLowerCase()
    .replace(/^[0-9]+\s*[-_]icon[-_]service[-_]/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

const titleOf = (slug) =>
  slug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')

fs.rmSync(OUT, { recursive: true, force: true })
fs.mkdirSync(OUT, { recursive: true })

const entries = []
const seen = new Set()
for (const category of fs.readdirSync(SRC).sort()) {
  const dir = path.join(SRC, category)
  if (!fs.statSync(dir).isDirectory()) continue
  for (const file of fs.readdirSync(dir).sort()) {
    if (!file.endsWith('.svg')) continue
    const slug = slugOf(file)
    if (!slug || seen.has(slug)) continue
    seen.add(slug)
    fs.copyFileSync(path.join(dir, file), path.join(OUT, `${slug}.svg`))
    entries.push({ name: slug, title: titleOf(slug), category })
  }
}
entries.sort((a, b) => a.title.localeCompare(b.title))
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(entries))
console.log(`azure: ${entries.length} icons → ${OUT}`)
