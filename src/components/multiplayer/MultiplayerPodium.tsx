import type { CSSProperties } from 'react'
import { DEFAULT_AVATAR_ID } from '../../lib/avatarComposition'
import { avatarStageCssUrl, DEFAULT_STAGE_ID } from '../../lib/avatarStages'
import { multiplayerSharedPlacement } from '../../lib/multiplayerStandings'
import { PixelAvatar } from '../PixelAvatar'
import type { MultiplayerRosterMember } from './MultiplayerRoster'

/** Top three of a finished match. Expects members already sorted by score. */
export function MultiplayerPodium({ members }: { members: MultiplayerRosterMember[] }) {
  return (
    <ol className="versus-podium" aria-label="Podium">
      {members.slice(0, 3).map((member, index) => {
        const placement = multiplayerSharedPlacement(members, member)
        const stageStyle = {
          ['--avatar-stage-url' as string]: avatarStageCssUrl(member.stageId ?? DEFAULT_STAGE_ID),
        } as CSSProperties
        return (
          <li
            key={member.userId}
            className={`versus-podium-spot is-slot-${index + 1} is-place-${placement}${
              member.isSelf ? ' is-self' : ''
            }`}
          >
            <span className="versus-podium-portrait avatar-stage-well" style={stageStyle} aria-hidden="true">
              <PixelAvatar
                characterId={member.avatarId ?? DEFAULT_AVATAR_ID}
                size="sm"
                decorative
                className="multiplayer-player-avatar"
              />
            </span>
            <span className="versus-podium-name">
              <span className="multiplayer-player-handle">{member.username}</span>
              {member.isSelf && <span className="multiplayer-player-tag is-self-tag">You</span>}
            </span>
            <span className="versus-podium-step">
              <span className="versus-podium-place" aria-label={`Place ${placement}`}>{placement}</span>
              <strong>{member.totalScore.toLocaleString()}</strong>
            </span>
          </li>
        )
      })}
    </ol>
  )
}
