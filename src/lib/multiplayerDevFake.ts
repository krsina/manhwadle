/**
 * DEV-only Versus backend with bot rivals, so a whole match can be played
 * locally without Supabase. Answers the same RPC names and raw payloads as the
 * database, which means the real Versus page runs unchanged on top of it.
 */

import type { Manhwa } from './anilist-types'
import { buildRevealLadder, indexStoryBlurbs, type StoryDescriptionBlurbFile } from './blurbs'
import { loadClientCatalog } from './clientCatalog'
import { compareGuess } from './compare'
import { resolveDailyCharacterCrop } from './crops'
import { displayTitle } from './daily'
import { DEV_VERSUS_EVENT } from './multiplayerDevEvent'
import { multiplayerRoundScore } from './multiplayerScoring'
import {
  MULTIPLAYER_COUNTDOWN_MS,
  MULTIPLAYER_INTERMISSION_MS,
  MULTIPLAYER_ROUND_MS,
  MULTIPLAYER_ROUNDS_PER_MODE,
  type MultiplayerAttemptStatus,
  type MultiplayerMode,
  type MultiplayerRoomStatus,
} from './multiplayerTypes'
import { getLocalOwnerAccount, LOCAL_OWNER_USER_ID, LOCAL_OWNER_USERNAME } from './localOwnerPreview'
import { songsForManhwa } from './songs'

const STORAGE_KEY = 'manhwadle:dev-versus-room'
const MAX_GUESSES = 6
const TICK_MS = 200
/** Answers come from the best-known titles so the demo is guessable. */
const ANSWER_POOL_SIZE = 150

const BOTS = [
  ['Mina', 'avatar_explorer_b', 'stage_sky_meadow'],
  ['PanelHopper', 'avatar_shadow_hunter', 'stage_dusk_plaza'],
  ['Ara', 'avatar_default_female', 'stage_sky_meadow'],
  ['Dae', 'avatar_explorer_a', 'stage_blossom_courtyard'],
  ['Yuri', 'avatar_explorer_b', 'stage_dusk_plaza'],
  ['Han', 'avatar_shadow_hunter', 'stage_blossom_courtyard'],
  ['Sora', 'avatar_explorer_a', 'stage_sky_meadow'],
] as const

interface FakeMember {
  userId: string
  username: string
  avatarId: string | null
  stageId: string | null
  ready: boolean
  active: boolean
  score: number
}

interface FakeAttempt {
  userId: string
  status: MultiplayerAttemptStatus
  guessIds: number[]
  feedback: Record<string, unknown>[]
  score: number
  elapsedMs: number | null
  /** Bot script: when each guess lands, in ms after the round starts. */
  plan: { atMs: number; guessId: number }[]
}

interface FakeRound {
  id: string
  index: number
  mode: MultiplayerMode
  modeRound: number
  status: 'pending' | 'countdown' | 'active' | 'completed'
  answerId: number
  answerLabel: string
  clue: Record<string, unknown>
  startsAt: number | null
  endsAt: number | null
  attempts: FakeAttempt[]
}

interface FakeRoom {
  id: string
  code: string
  status: MultiplayerRoomStatus
  modes: MultiplayerMode[]
  maxPlayers: number
  poolSource: string
  createdAt: number
  phaseEndsAt: number | null
  roundIndex: number | null
  members: FakeMember[]
  rounds: FakeRound[]
  version: number
}

type RpcResponse = { data: Record<string, unknown>; error: null }

let room: FakeRoom | null = null
let restored = false
let ticker: number | null = null

function iso(ms: number | null): string | null {
  return ms == null ? null : new Date(ms).toISOString()
}

function shuffled<T>(items: readonly T[]): T[] {
  const copy = [...items]
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1))
    ;[copy[index], copy[swap]] = [copy[swap]!, copy[index]!]
  }
  return copy
}

function changed(): void {
  if (!room) return
  room.version += 1
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(room))
  } catch {
    // Private mode: the match just won't survive a reload.
  }
  window.dispatchEvent(new Event(DEV_VERSUS_EVENT))
}

function restore(): void {
  if (restored) return
  restored = true
  try {
    const saved = sessionStorage.getItem(STORAGE_KEY)
    if (saved) room = JSON.parse(saved) as FakeRoom
  } catch {
    room = null
  }
}

function closeRoom(): void {
  room = null
  sessionStorage.removeItem(STORAGE_KEY)
}

function isLive(): boolean {
  return room != null && !['completed', 'cancelled', 'expired'].includes(room.status)
}

function startTicker(): void {
  if (ticker !== null || !isLive()) return
  ticker = window.setInterval(() => {
    advance(Date.now())
    if (!isLive() && ticker !== null) {
      window.clearInterval(ticker)
      ticker = null
    }
  }, TICK_MS)
}

function finishGuess(attempt: FakeAttempt, round: FakeRound, guessId: number, atMs: number): boolean {
  attempt.guessIds.push(guessId)
  const correct = guessId === round.answerId
  if (correct) {
    attempt.status = 'won'
    attempt.score = multiplayerRoundScore(attempt.guessIds.length, atMs)
    const member = room?.members.find((entry) => entry.userId === attempt.userId)
    if (member) member.score += attempt.score
  } else if (attempt.guessIds.length >= MAX_GUESSES) {
    attempt.status = 'lost'
  }
  if (attempt.status !== 'active') attempt.elapsedMs = Math.round(atMs)
  return correct
}

function advance(now: number): void {
  if (!room) return
  if (room.status === 'lobby') {
    // Bots trickle in, then ready up, like friends using the invite code.
    const elapsed = now - room.createdAt
    const target = Math.min(room.maxPlayers - 1, BOTS.length, Math.floor(elapsed / 700))
    let dirty = false
    while (room.members.length - 1 < target) {
      const index = room.members.length - 1
      const [username, avatarId, stageId] = BOTS[index]!
      room.members.push({
        userId: `dev-bot-${index}`, username, avatarId, stageId, ready: false, active: true, score: 0,
      })
      dirty = true
    }
    room.members.forEach((member, index) => {
      if (index > 0 && !member.ready && elapsed > 1_800 + index * 800) {
        member.ready = true
        dirty = true
      }
    })
    if (dirty) changed()
    return
  }

  const round = room.roundIndex == null ? null : room.rounds[room.roundIndex]
  if (!round) return

  if (room.status === 'countdown' && now >= (room.phaseEndsAt ?? 0)) {
    room.status = 'active'
    round.status = 'active'
    round.startsAt = now
    round.endsAt = now + MULTIPLAYER_ROUND_MS
    room.phaseEndsAt = round.endsAt
    changed()
  } else if (room.status === 'active') {
    let dirty = false
    const elapsed = now - (round.startsAt ?? now)
    for (const attempt of round.attempts) {
      const next = attempt.plan[attempt.guessIds.length]
      if (attempt.status === 'active' && next && elapsed >= next.atMs) {
        finishGuess(attempt, round, next.guessId, next.atMs)
        dirty = true
      }
    }
    if (now >= (round.endsAt ?? 0)) {
      for (const attempt of round.attempts) {
        if (attempt.status === 'active') attempt.status = 'timed_out'
      }
    }
    if (round.attempts.every((attempt) => attempt.status !== 'active')) {
      round.status = 'completed'
      room.status = 'intermission'
      room.phaseEndsAt = now + MULTIPLAYER_INTERMISSION_MS
      dirty = true
    }
    if (dirty) changed()
  } else if (room.status === 'intermission' && now >= (room.phaseEndsAt ?? 0)) {
    const nextIndex = round.index + 1
    if (nextIndex >= room.rounds.length) {
      room.status = 'completed'
      room.phaseEndsAt = null
    } else {
      room.roundIndex = nextIndex
      room.status = 'countdown'
      room.phaseEndsAt = now + MULTIPLAYER_COUNTDOWN_MS
      room.rounds[nextIndex]!.status = 'countdown'
      room.rounds[nextIndex]!.startsAt = room.phaseEndsAt
    }
    changed()
  }
}

async function clueFor(
  mode: MultiplayerMode,
  manhwa: Manhwa,
  blurbs: Map<number, string[]>,
): Promise<Record<string, unknown> | null> {
  if (mode === 'summary') {
    const tiers = blurbs.get(manhwa.id)
    return tiers ? { blurbs: buildRevealLadder(tiers, manhwa.description ?? '') } : null
  }
  if (mode === 'cover') {
    return manhwa.coverImage ? { image_url: manhwa.coverImage, focus_x: 50, focus_y: 35 } : null
  }
  if (mode === 'character') {
    const crop = resolveDailyCharacterCrop(manhwa, 'dev', 'versus', [], { mainOnly: true })
    return crop ? { image_url: crop.imageUrl, focus_x: crop.focusX, focus_y: crop.focusY } : null
  }
  const song = songsForManhwa(manhwa.id)[0]
  return song
    ? { id: song.id, kind: song.kind, source: song.source, youtube_id: song.youtubeId, start_sec: song.startSec ?? 0 }
    : null
}

function botPlan(answerId: number, pool: Manhwa[]): FakeAttempt['plan'] {
  const solves = Math.random() < 0.72
  const count = solves ? 2 + Math.floor(Math.random() * 5) : MAX_GUESSES
  const misses = shuffled(pool.filter((manhwa) => manhwa.id !== answerId))
  let atMs = 3_000
  return Array.from({ length: count }, (_, index) => {
    atMs += 2_500 + Math.random() * 6_500
    return {
      atMs,
      guessId: solves && index === count - 1 ? answerId : misses[index]!.id,
    }
  })
}

async function buildRounds(current: FakeRoom): Promise<FakeRound[]> {
  const [catalog, blurbDoc] = await Promise.all([
    loadClientCatalog(),
    import('../data/storyDescriptionBlurb.json'),
  ])
  const blurbs = indexStoryBlurbs(blurbDoc.default as StoryDescriptionBlurbFile)
  const popular = catalog.slice(0, ANSWER_POOL_SIZE)
  const used = new Set<number>()
  const rounds: FakeRound[] = []
  for (const mode of current.modes) {
    // Songs are sparse, so that mode looks past the popular slice.
    const candidates = shuffled(mode === 'heardle' ? catalog : popular)
    let modeRound = 0
    for (const manhwa of candidates) {
      if (modeRound >= MULTIPLAYER_ROUNDS_PER_MODE) break
      if (used.has(manhwa.id)) continue
      const clue = await clueFor(mode, manhwa, blurbs)
      if (!clue) continue
      used.add(manhwa.id)
      modeRound += 1
      rounds.push({
        id: `dev-round-${rounds.length + 1}`,
        index: rounds.length,
        mode,
        modeRound,
        status: 'pending',
        answerId: manhwa.id,
        answerLabel: displayTitle(manhwa),
        clue,
        startsAt: null,
        endsAt: null,
        attempts: current.members.map((member, index) => ({
          userId: member.userId,
          status: 'active',
          guessIds: [],
          feedback: [],
          score: 0,
          elapsedMs: null,
          plan: index === 0 ? [] : botPlan(manhwa.id, popular),
        })),
      })
    }
  }
  return rounds
}

/** Mirrors the member-safe view: rivals' guesses stay hidden until the round ends. */
function snapshot(current: FakeRoom): Record<string, unknown> {
  const ranked = [...current.members].sort((left, right) => right.score - left.score)
  return {
    room: {
      id: current.id,
      code: current.code,
      host_user_id: LOCAL_OWNER_USER_ID,
      status: current.status,
      selected_modes: current.modes,
      rounds_per_mode: MULTIPLAYER_ROUNDS_PER_MODE,
      max_players: current.maxPlayers,
      member_count: current.members.length,
      current_round_index: current.roundIndex,
      taste: 'both',
      pool_source: current.poolSource,
      created_at: iso(current.createdAt),
      phase_ends_at: iso(current.phaseEndsAt),
    },
    members: current.members.map((member) => ({
      user_id: member.userId,
      username: member.username,
      avatar_id: member.avatarId,
      stage_id: member.stageId,
      is_host: member.userId === LOCAL_OWNER_USER_ID,
      is_ready: member.ready,
      is_active: member.active,
      score: member.score,
      rank: ranked.findIndex((entry) => entry.score === member.score) + 1,
    })),
    rounds: current.rounds.map((round) => ({
      id: round.id,
      index: round.index,
      mode: round.mode,
      mode_round: round.modeRound,
      status: round.status,
      clue: round.status === 'active' || round.status === 'completed' ? round.clue : null,
      answer_id: round.status === 'completed' ? round.answerId : null,
      answer_label: round.status === 'completed' ? round.answerLabel : null,
      max_guesses: MAX_GUESSES,
      starts_at: iso(round.startsAt),
      ends_at: iso(round.endsAt),
    })),
    attempts: current.rounds
      .filter((round) => round.status !== 'pending')
      .flatMap((round) => round.attempts.map((attempt) => {
        const viewer = attempt.userId === LOCAL_OWNER_USER_ID
        const visible = viewer || round.status === 'completed'
        return {
          round_id: round.id,
          user_id: attempt.userId,
          status: attempt.status,
          guess_count: attempt.guessIds.length,
          guess_ids: visible ? attempt.guessIds : null,
          feedback: viewer ? attempt.feedback : null,
          score: attempt.score,
          elapsed_ms: attempt.elapsedMs,
          is_viewer: viewer,
        }
      })),
    list_contributions: [],
    pool_summary: {},
    server_now: iso(Date.now()),
    version: current.version,
  }
}

function fail(error: string): RpcResponse {
  return { data: { ok: false, error }, error: null }
}

async function submitGuess(current: FakeRoom, args: Record<string, unknown>): Promise<RpcResponse> {
  const round = current.rounds.find((entry) => entry.id === args.p_round_id)
  const attempt = round?.attempts.find((entry) => entry.userId === LOCAL_OWNER_USER_ID)
  if (!round || round.status !== 'active') return fail('round_not_active')
  if (!attempt || attempt.status !== 'active') return fail('attempt_not_active')
  const catalog = await loadClientCatalog()
  const guess = catalog.find((manhwa) => manhwa.id === args.p_guess_id)
  const answer = catalog.find((manhwa) => manhwa.id === round.answerId)
  if (!guess || !answer) return fail('invalid_guess')
  const row = compareGuess(guess, answer)
  attempt.feedback.push({
    guess_id: guess.id,
    is_correct: row.isCorrect,
    title_keyword_matches: row.titleKeywordMatches,
    genres: row.genres,
    year: row.year,
    status: row.status,
    publisher: row.publisher,
    tags: row.tags,
  })
  const correct = finishGuess(attempt, round, guess.id, Date.now() - (round.startsAt ?? 0))
  changed()
  return { data: { ok: true, accepted: true, correct, state: snapshot(current) }, error: null }
}

export async function callDevVersusRpc(
  name: string,
  args: Record<string, unknown> = {},
): Promise<RpcResponse> {
  restore()
  startTicker()

  if (name === 'multiplayer_get_my_active_room') {
    const active = isLive() && room
      ? {
          id: room.id, code: room.code, status: room.status, is_host: true,
          member_count: room.members.length, max_players: room.maxPlayers,
        }
      : null
    return { data: { ok: true, room: active }, error: null }
  }
  if (name === 'multiplayer_join_room') return fail('room_not_found')
  if (name === 'multiplayer_create_room') {
    const account = getLocalOwnerAccount()
    const now = Date.now()
    room = {
      id: `dev-room-${now}`,
      code: 'DEMQ2345',
      status: 'lobby',
      modes: args.p_selected_modes as MultiplayerMode[],
      maxPlayers: Number(args.p_max_players),
      poolSource: String(args.p_pool_source),
      createdAt: now,
      phaseEndsAt: null,
      roundIndex: null,
      members: [{
        userId: LOCAL_OWNER_USER_ID,
        username: LOCAL_OWNER_USERNAME,
        avatarId: account.equippedAvatarId,
        stageId: account.equippedStageId,
        ready: false,
        active: true,
        score: 0,
      }],
      rounds: [],
      version: 1,
    }
    changed()
    startTicker()
    return { data: { ok: true, created: true, state: snapshot(room) }, error: null }
  }

  const current = room
  if (!current || current.id !== args.p_room_id) return fail('room_not_found')
  const self = current.members[0]!

  switch (name) {
    case 'multiplayer_get_state':
      break
    case 'multiplayer_set_ready':
      self.ready = Boolean(args.p_ready)
      changed()
      break
    case 'multiplayer_update_settings':
      current.modes = args.p_selected_modes as MultiplayerMode[]
      current.maxPlayers = Number(args.p_max_players)
      current.poolSource = String(args.p_pool_source)
      changed()
      break
    case 'multiplayer_start_match':
      current.rounds = await buildRounds(current)
      current.roundIndex = 0
      current.status = 'countdown'
      current.phaseEndsAt = Date.now() + MULTIPLAYER_COUNTDOWN_MS
      current.rounds[0]!.status = 'countdown'
      current.rounds[0]!.startsAt = current.phaseEndsAt
      changed()
      break
    case 'multiplayer_submit_guess':
      return submitGuess(current, args)
    case 'multiplayer_surrender': {
      const attempt = current.rounds
        .find((round) => round.id === args.p_round_id && round.status === 'active')
        ?.attempts.find((entry) => entry.userId === LOCAL_OWNER_USER_ID)
      if (!attempt || attempt.status !== 'active') return fail('attempt_not_active')
      attempt.status = 'surrendered'
      changed()
      break
    }
    case 'multiplayer_leave_room': {
      current.status = 'cancelled'
      const state = snapshot(current)
      closeRoom()
      return { data: { ok: true, state }, error: null }
    }
    default:
      return fail('dev_versus_unsupported')
  }
  return { data: { ok: true, state: snapshot(current) }, error: null }
}
