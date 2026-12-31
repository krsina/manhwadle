import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { AVATAR_CHARACTER_META } from './avatarComposition'
import { AVATAR_WAVE_143_META } from './avatarWave143'

const migration = fs.readFileSync(
  path.resolve('supabase/migrations/20261230200000_avatar_wave_143_shop.sql'),
  'utf8',
)
const PRICES = { common: 2000, rare: 4000, epic: 7000, legendary: 10000 } as Record<string, number>
const sqlText = (value: string) => `'${value.replace(/'/g, "''")}'`

describe('avatar wave 143', () => {
  it('adds 143 characters with ids and names unique across the catalog', () => {
    expect(AVATAR_WAVE_143_META).toHaveLength(143)
    expect(new Set(AVATAR_CHARACTER_META.map((c) => c.id)).size).toBe(AVATAR_CHARACTER_META.length)
    expect(new Set(AVATAR_CHARACTER_META.map((c) => c.name)).size).toBe(AVATAR_CHARACTER_META.length)
  })

  it('keeps the client catalog and the migration in step', () => {
    const rows = [
      ...migration.matchAll(
        /\('(avatar_[a-z0-9_]+)', 'avatar', null, ('(?:[^']|'')+'),\s+('(?:[^']|'')+'),\s+(\d+), '(\w+)', '([a-z0-9_]+)', (\d+), true\)/g,
      ),
    ]
    expect(rows.map((row) => row.slice(1, 7))).toEqual(
      AVATAR_WAVE_143_META.map((c) => [
        c.id,
        sqlText(c.name),
        sqlText(c.description),
        String(c.price),
        c.rarity,
        c.assetKey,
      ]),
    )
    expect(new Set(rows.map((row) => row[7])).size).toBe(143)
    for (const c of AVATAR_WAVE_143_META) expect(c.price).toBe(PRICES[c.rarity])
    expect(migration).not.toContain('active = false')
    expect(migration).not.toContain('avatar_awakening')
  })

  it('ships a 256x256 PNG for every character', () => {
    for (const c of AVATAR_WAVE_143_META) {
      const png = fs.readFileSync(path.resolve('public/avatar-characters/style-a', c.assetPath))
      expect([c.id, png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([c.id, 256, 256])
    }
  })
})
