/**
 * Sync game data from ETL outputs into src/data for the Vite app.
 *
 * Sources (topN from catalog.config.json):
 *   manhwadle-etl/output/top-{topN}.json
 *   manhwadle-etl/output/storyDescriptionBlurb.json
 *
 * Writes:
 *   src/data/manhwa.json                  (full top-N pool + nested characters)
 *   src/data/storyDescriptionBlurb.json   (authored t0/t1 ladder)
 *
 * Usage: node scripts/sync-game-data.mjs
 *
 * Note: Summary mode still filters to titles with blurbs at runtime.
 * Cover/Character use the full synced catalog.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadCatalogConfig, topExportFileName } from './catalog-config.mjs'
import { hasRealCharacterImage } from './lib/character-image.mjs'
import { toGameManhwa } from './lib/game-manhwa.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
const ETL_OUT = join(ROOT, 'manhwadle-etl', 'output')
const DATA_DIR = join(ROOT, 'src', 'data')

async function loadTitleAliases() {
  try {
    const raw = await readFile(join(DATA_DIR, 'title-aliases.json'), 'utf8')
    const doc = JSON.parse(raw)
    return doc.aliases && typeof doc.aliases === 'object' ? doc.aliases : {}
  } catch {
    return {}
  }
}

async function loadCharacterAliases() {
  try {
    const raw = await readFile(join(DATA_DIR, 'character-aliases.json'), 'utf8')
    const doc = JSON.parse(raw)
    return doc.aliases && typeof doc.aliases === 'object' ? doc.aliases : {}
  } catch {
    return {}
  }
}

function mergeTitleAliases(pool, aliasMap) {
  let touched = 0
  for (const m of pool) {
    const extra = aliasMap[String(m.id)]
    if (!Array.isArray(extra) || extra.length === 0) continue
    const syn = new Set(m.synonyms || [])
    const before = syn.size
    for (const a of extra) {
      if (a && String(a).trim()) syn.add(String(a).trim())
    }
    if (syn.size > before) {
      m.synonyms = [...syn]
      touched += 1
    }
  }
  return touched
}

/** Merge curated extras into each character's alternative list (case-insensitive dedupe). */
function mergeCharacterAliases(pool, aliasMap) {
  let touched = 0
  for (const m of pool) {
    for (const character of m.characters || []) {
      const extra = aliasMap[String(character.id)]
      if (!Array.isArray(extra) || extra.length === 0) continue
      const fullKey = (character.name?.full || '').trim().toLowerCase()
      const alts = [...(character.name?.alternative || [])]
      const seen = new Set(alts.map((a) => a.trim().toLowerCase()).filter(Boolean))
      if (fullKey) seen.add(fullKey)
      let added = 0
      for (const raw of extra) {
        const a = String(raw || '').trim()
        if (!a) continue
        const key = a.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        alts.push(a)
        added += 1
      }
      if (added > 0) {
        character.name.alternative = alts
        touched += 1
      }
    }
  }
  return touched
}

const { topN, excludeIds, includeIds } = await loadCatalogConfig()
const topFileName = topExportFileName(topN)
const topPath = join(ETL_OUT, topFileName)
const excludeSet = new Set(excludeIds)

const topDoc = JSON.parse(await readFile(topPath, 'utf8'))
const blurbsPath = join(ETL_OUT, 'storyDescriptionBlurb.json')
const blurbsDoc = JSON.parse(await readFile(blurbsPath, 'utf8'))

const characterById = new Map((topDoc.characters || []).map((c) => [c.id, c]))
const appearancesByManhwa = new Map()
for (const app of topDoc.appearances || []) {
  if (!appearancesByManhwa.has(app.manhwaId)) appearancesByManhwa.set(app.manhwaId, [])
  appearancesByManhwa.get(app.manhwaId).push(app)
}

const blurbEntries = (blurbsDoc.entries || []).filter((e) => !excludeSet.has(e.manhwaId))
const blurbIds = new Set(blurbEntries.map((e) => e.manhwaId))
// Full top-N catalog for Cover/Character + autocomplete; Summary filters blurbs in-game.
const pool = (topDoc.manhwa || [])
  .filter((m) => !excludeSet.has(m.id))
  .map((m) => toGameManhwa(m, characterById, appearancesByManhwa))

if (pool.length === 0) {
  throw new Error(`No manhwa in ${topFileName}`)
}

// Hand-added titles (add-catalog-titles.mjs) sit outside the top-N export; carry them over.
const pooledIds = new Set(pool.map((m) => m.id))
const includeSet = new Set(includeIds)
const shipped = JSON.parse(await readFile(join(DATA_DIR, 'manhwa.json'), 'utf8'))
pool.push(...shipped.filter((m) => includeSet.has(m.id) && !pooledIds.has(m.id)))

const shippedBlurbs = JSON.parse(
  await readFile(join(DATA_DIR, 'storyDescriptionBlurb.json'), 'utf8'),
)
for (const entry of shippedBlurbs.entries || []) {
  if (!includeSet.has(entry.manhwaId) || blurbIds.has(entry.manhwaId)) continue
  blurbEntries.push(entry)
  blurbIds.add(entry.manhwaId)
}

const withBlurbs = pool.filter((m) => blurbIds.has(m.id)).length
const withChars = pool.filter((m) => m.characters.length > 0).length
const totalChars = pool.reduce((sum, m) => sum + m.characters.length, 0)
const skippedNoImage = [...characterById.values()].filter((c) => !hasRealCharacterImage(c)).length
const sample = pool[0]

await mkdir(DATA_DIR, { recursive: true })
const aliasMap = await loadTitleAliases()
const aliasTouched = mergeTitleAliases(pool, aliasMap)
const characterAliasMap = await loadCharacterAliases()
const characterAliasTouched = mergeCharacterAliases(pool, characterAliasMap)
await writeFile(join(DATA_DIR, 'manhwa.json'), JSON.stringify(pool, null, 2) + '\n', 'utf8')
const blurbsOut = { ...blurbsDoc, entries: blurbEntries }
await writeFile(
  join(DATA_DIR, 'storyDescriptionBlurb.json'),
  JSON.stringify(blurbsOut, null, 2) + '\n',
  'utf8',
)

console.log(
  `Synced game data (catalog topN=${topN}, excluded=${excludeIds.length}):\n` +
    `  source: ${topFileName}\n` +
    `  manhwa.json: ${pool.length} titles (${withChars} with characters, ${totalChars} attached, ${withBlurbs} with blurbs)\n` +
    `  skipped characters with default/missing image: ${skippedNoImage}\n` +
    `  title-aliases merged into ${aliasTouched} titles\n` +
    `  character-aliases merged into ${characterAliasTouched} characters\n` +
    `  storyDescriptionBlurb.json: ${blurbEntries.length} entries` +
    (excludeIds.length ? ` (dropped ${excludeIds.length} excluded)` : '') +
    `\n` +
    `  sample #1 ${sample?.title?.english}: ${sample?.characters?.length ?? 0} chars` +
    (sample?.characters?.[0]
      ? ` (first ${sample.characters[0].role}: ${sample.characters[0].name.full})`
      : ''),
)
