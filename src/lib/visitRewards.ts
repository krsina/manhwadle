import { getAvatarCharacterMeta } from './avatarComposition'
import { supabase } from './supabase'

/** Points for first-week days 1-6. Day 7 is an epic character. Mirrors the server schedule. */
export const FIRST_WEEK_POINTS = [100, 150, 200, 250, 300, 400] as const
export const FIRST_WEEK_DAYS = FIRST_WEEK_POINTS.length + 1

export interface FirstWeekReward {
  step: number
  points: number
  characterId: string | null
}

export interface VisitRewards {
  giftPoints: number
  firstWeek: FirstWeekReward | null
}

export interface FirstWeekProgress {
  claimed: number
  claimedToday: boolean
  characterId: string | null
}

export const VISIT_REWARD_EVENT = 'manhwadle:visit-reward'

export function notifyVisitRewards(rewards: VisitRewards) {
  window.dispatchEvent(new CustomEvent<VisitRewards>(VISIT_REWARD_EVENT, { detail: rewards }))
}

function parseCharacterId(value: unknown): string | null {
  return typeof value === 'string' && getAvatarCharacterMeta(value) ? value : null
}

function parseCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
}

export function parseFirstWeekReward(raw: unknown): FirstWeekReward | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  const step = parseCount(row.step)
  if (step < 1 || step > FIRST_WEEK_DAYS) return null
  return { step, points: parseCount(row.points), characterId: parseCharacterId(row.character_id) }
}

export function parseFirstWeekProgress(raw: unknown): FirstWeekProgress | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  if (row.ok !== true) return null
  return {
    claimed: Math.min(FIRST_WEEK_DAYS, parseCount(row.claimed)),
    claimedToday: row.claimed_today === true,
    characterId: parseCharacterId(row.character_id),
  }
}

export async function fetchFirstWeekProgress(): Promise<FirstWeekProgress | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('get_first_week_rewards')
  return error ? null : parseFirstWeekProgress(data)
}
