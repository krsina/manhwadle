/**
 * Append catalog.config.json `includeIds` that are missing from src/data/manhwa.json.
 * Existing titles are left alone, apart from merging title-aliases into synonyms.
 *
 * Stores factual metadata only: synopsis and character bios are not kept.
 *
 * Usage: node scripts/add-catalog-titles.mjs
 */
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadCatalogConfig } from './catalog-config.mjs'
import { toGameManhwa } from './lib/game-manhwa.mjs'

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data')
const BATCH = 10

const QUERY = `
query ($ids: [Int]) {
  Page(perPage: ${BATCH}) {
    media(id_in: $ids, type: MANGA, countryOfOrigin: "KR", isAdult: false) {
      id idMal status(version: 2) genres synonyms siteUrl popularity
      description(asHtml: false)
      title { english romaji native }
      startDate { year }
      coverImage { large }
      tags { name rank isMediaSpoiler }
      characters(page: 1, perPage: 25, sort: [ROLE, RELEVANCE, ID]) {
        edges {
          role
          node { id name { full native alternative } image { large medium } siteUrl favourites }
        }
      }
    }
  }
}`

async function fetchBatch(ids) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: QUERY, variables: { ids } }),
    })
    if (res.status === 429) {
      const wait = Number(res.headers.get('retry-after')) || 30
      await new Promise((r) => setTimeout(r, wait * 1000))
      continue
    }
    const json = await res.json()
    if (!res.ok || json.errors) throw new Error(`AniList ${res.status}: ${JSON.stringify(json.errors)}`)
    return json.data.Page.media
  }
  throw new Error('AniList rate limited')
}

function toEntry(media) {
  const edges = media.characters?.edges || []
  const characterById = new Map(edges.map((e) => [e.node.id, e.node]))
  const appearances = edges.map((e) => ({ characterId: e.node.id, role: e.role }))
  const names = [media.title.romaji, media.title.native, ...(media.synonyms || [])]
  const aliases = [...new Set(names.map((n) => n?.trim()).filter(Boolean))]
  const game = toGameManhwa(
    { ...media, titles: media.title, aliases, startYear: media.startDate?.year },
    characterById,
    new Map([[media.id, appearances]]),
  )
  // The synopsis is only read for its "(Source: …)" publisher tag.
  return { ...game, description: '' }
}

const { includeIds, excludeIds } = await loadCatalogConfig()
const path = join(DATA, 'manhwa.json')
const pool = JSON.parse(await readFile(path, 'utf8'))
const have = new Set([...pool.map((m) => m.id), ...excludeIds])
const wanted = includeIds.filter((id) => !have.has(id))

const added = []
for (let i = 0; i < wanted.length; i += BATCH) {
  added.push(...(await fetchBatch(wanted.slice(i, i + BATCH))))
}
const gotIds = new Set(added.map((m) => m.id))
const absent = wanted.filter((id) => !gotIds.has(id))
if (absent.length) throw new Error(`Not found as SFW Korean manga on AniList: ${absent.join(', ')}`)

added.sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0) || a.id - b.id)
pool.push(...added.map(toEntry))

const { aliases } = JSON.parse(await readFile(join(DATA, 'title-aliases.json'), 'utf8'))
for (const m of pool) {
  const extra = aliases[String(m.id)]
  if (extra) m.synonyms = [...new Set([...(m.synonyms || []), ...extra])]
}

await writeFile(path, JSON.stringify(pool, null, 2) + '\n', 'utf8')
console.log(`Added ${added.length} titles; manhwa.json now has ${pool.length}`)
