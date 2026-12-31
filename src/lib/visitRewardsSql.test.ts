import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  FIRST_WEEK_DAYS,
  FIRST_WEEK_POINTS,
  parseFirstWeekProgress,
  parseFirstWeekReward,
} from './visitRewards'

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

const firstWeek = fs
  .readFileSync(path.resolve('supabase/migrations/20261231100000_first_week_rewards.sql'), 'utf8')
  .replace(/\r\n/g, '\n')

describe('first week rewards migration contract', () => {
  it('matches the schedule shown to players', () => {
    expect(firstWeek).toContain(`array[${FIRST_WEEK_POINTS.join(', ')}]`)
    expect(firstWeek).toContain(`step between 1 and ${FIRST_WEEK_DAYS}`)
  })

  it('allows one step per day and keeps the grant private', () => {
    expect(firstWeek).toContain('primary key (user_id, step)')
    expect(firstWeek).toContain('unique (user_id, date_key)')
    expect(firstWeek).toContain('enable row level security')
    expect(firstWeek).toContain(
      'revoke all on function app_private.grant_first_week_reward(uuid) from public, anon, authenticated',
    )
  })

  it('keeps the new characters gift in the visit call', () => {
    expect(firstWeek).toContain('grant_new_characters_gift(v_uid)')
  })
})

describe('first week parsing', () => {
  it('reads a reward and rejects unknown steps', () => {
    expect(parseFirstWeekReward({ step: 2, points: 150, character_id: null })).toEqual({
      step: 2,
      points: 150,
      characterId: null,
    })
    expect(parseFirstWeekReward(null)).toBeNull()
    expect(parseFirstWeekReward({ step: 8 })).toBeNull()
  })

  it('reads progress', () => {
    expect(
      parseFirstWeekProgress({ ok: true, claimed: 7, claimed_today: true, character_id: 'avatar_moth_empress' }),
    ).toEqual({ claimed: 7, claimedToday: true, characterId: 'avatar_moth_empress' })
    expect(parseFirstWeekProgress({ ok: false })).toBeNull()
  })
})
