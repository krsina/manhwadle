import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const migration = fs
  .readFileSync(path.resolve('supabase/migrations/20261231090000_new_characters_point_gift.sql'), 'utf8')
  .replace(/\r\n/g, '\n')

describe('new characters point gift migration contract', () => {
  it('grants 10,000 points under one fixed ledger key until the end of January 2027 UTC', () => {
    expect(migration).toContain("p_now >= timestamptz '2027-02-01 00:00:00+00'")
    expect(migration).toContain("10000,\n    'event_gift',\n    'new_characters_2027_01'")
  })

  it('keeps gifts out of lifetime points, which drive level and rank', () => {
    expect(migration).toContain("when p_source_type = 'event_gift' then 0")
  })

  it('grants before the already-visited return and is not callable by clients', () => {
    const visit = migration.slice(migration.indexOf('function public.record_daily_visit()'))
    expect(visit.indexOf('grant_new_characters_gift(v_uid)')).toBeGreaterThan(-1)
    expect(visit.indexOf('grant_new_characters_gift(v_uid)')).toBeLessThan(
      visit.indexOf("'recorded', false"),
    )
    expect(migration).toContain(
      'revoke all on function app_private.grant_new_characters_gift(uuid, timestamptz)\n  from public, anon, authenticated',
    )
  })
})
