import type { CSSProperties } from 'react'
import { DEFAULT_AVATAR_ID } from '../../lib/avatarComposition'
import { avatarStageCssUrl, DEFAULT_STAGE_ID } from '../../lib/avatarStages'
import { multiplayerSharedPlacement } from '../../lib/multiplayerStandings'
import { PixelAvatar } from '../PixelAvatar'
import { MultiplayerGuessPips } from './MultiplayerGuessPips'

export interface MultiplayerRosterMember {
  userId: string
  username: string
  avatarId?: string | null
  stageId?: string | null
  seat: number
  ready: boolean
  status: 'active' | 'withdrawn'
  totalScore: number
  placement?: number | null
  guessCount: number
  attemptStatus?: string | null
  isHost: boolean
  isSelf: boolean
}

interface MultiplayerRosterProps {
  members: MultiplayerRosterMember[]
  maxPlayers: number
  showScores?: boolean
  outcomeEmphasis?: Readonly<Record<string, 'solve' | 'fail'>>
  scoreEmphasisUserId?: string | null
}

function attemptLabel(member: MultiplayerRosterMember): string {
  switch (member.attemptStatus) {
    case 'won':
      return 'Solved'
    case 'surrendered':
      return 'Gave up'
    case 'timed_out':
      return 'Out of time'
    case 'lost':
      return 'No luck'
    case 'active':
      return member.guessCount === 1 ? '1 guess' : `${member.guessCount} guesses`
    default:
      return member.guessCount > 0 ? `${member.guessCount} guesses` : 'Waiting'
  }
}

function attemptFailed(member: MultiplayerRosterMember): boolean {
  return (
    member.attemptStatus === 'lost' ||
    member.attemptStatus === 'surrendered' ||
    member.attemptStatus === 'timed_out'
  )
}

export function MultiplayerRoster({
  members,
  maxPlayers,
  showScores = false,
  outcomeEmphasis = {},
  scoreEmphasisUserId = null,
}: MultiplayerRosterProps) {
  const byScore = [...members].sort(
    (left, right) => right.totalScore - left.totalScore || left.seat - right.seat,
  )
  // Everyone is tied for first until somebody scores, so hold the ranks back.
  const ranked = showScores && (byScore[0]?.totalScore ?? 0) > 0
  // Lobby keeps seat order; scoreboards rank by points.
  const sorted = showScores
    ? byScore
    : [...members].sort((left, right) => left.seat - right.seat)

  return (
    <ol className="multiplayer-roster" aria-label={showScores ? 'Live standings' : 'Room players'}>
      {sorted.map((member) => {
        const sharedPlacement = multiplayerSharedPlacement(byScore, member)
        const podium = ranked && sharedPlacement <= 3 ? ` is-podium-${sharedPlacement}` : ''
        const stageStyle = {
          ['--avatar-stage-url' as string]: avatarStageCssUrl(
            member.stageId ?? DEFAULT_STAGE_ID,
          ),
        } as CSSProperties
        const outcomeCue = outcomeEmphasis[member.userId]
        return (
          <li
            className={`multiplayer-player${member.isSelf ? ' is-self' : ''}${
              member.status === 'withdrawn' ? ' is-withdrawn' : ''
            }${member.attemptStatus === 'won' ? ' is-solved' : ''}${
              attemptFailed(member) ? ' is-failed' : ''
            }${outcomeCue === 'solve' ? ' is-cue-solve' : ''}${
              outcomeCue === 'fail' ? ' is-cue-fail' : ''
            }${scoreEmphasisUserId === member.userId ? ' is-cue-score' : ''
            }`}
            key={member.userId}
          >
            <span
              className={`multiplayer-player-rank${podium}`}
              aria-label={
                ranked
                  ? `Place ${sharedPlacement}`
                  : showScores
                    ? 'Not ranked yet'
                    : `Seat ${member.seat}`
              }
            >
              {ranked ? sharedPlacement : showScores ? '–' : member.seat}
            </span>
            <span
              className="multiplayer-player-portrait avatar-stage-well"
              style={stageStyle}
              aria-hidden="true"
            >
              <PixelAvatar
                characterId={member.avatarId ?? DEFAULT_AVATAR_ID}
                size="sm"
                decorative
                className="multiplayer-player-avatar"
              />
            </span>
            <span className="multiplayer-player-id">
              <span className="multiplayer-player-name">
                <span className="multiplayer-player-handle">{member.username}</span>
                {member.isHost && <span className="multiplayer-player-tag">Host</span>}
                {member.isSelf && (
                  <span className="multiplayer-player-tag is-self-tag">You</span>
                )}
              </span>
              {showScores && (
                <small className="multiplayer-player-note">
                  {member.attemptStatus && (
                    <MultiplayerGuessPips
                      used={member.guessCount}
                      outcome={
                        member.attemptStatus === 'won'
                          ? 'hit'
                          : attemptFailed(member)
                            ? 'out'
                            : null
                      }
                    />
                  )}
                  <span className="multiplayer-player-note-text">{attemptLabel(member)}</span>
                </small>
              )}
            </span>
            <span className="multiplayer-player-state">
              {showScores ? (
                <strong className="multiplayer-player-score">
                  {member.totalScore.toLocaleString()}
                </strong>
              ) : (
                <span
                  className={`multiplayer-ready${
                    member.status === 'withdrawn'
                      ? ' is-left'
                      : member.ready
                        ? ' is-ready'
                        : ' is-waiting'
                  }`}
                >
                  {member.status === 'withdrawn'
                    ? 'Left'
                    : member.ready
                      ? 'Ready'
                      : 'Not ready'}
                </span>
              )}
            </span>
          </li>
        )
      })}
      {!showScores &&
        Array.from({ length: Math.max(0, maxPlayers - members.length) }, (_, index) => (
          <li className="multiplayer-player is-empty" key={`empty-${index}`}>
            <span className="multiplayer-player-rank">{members.length + index + 1}</span>
            <span className="multiplayer-player-portrait is-empty" aria-hidden="true" />
            <span className="multiplayer-player-id">
              <span className="multiplayer-player-name">Open slot</span>
            </span>
          </li>
        ))}
    </ol>
  )
}
