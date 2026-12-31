import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getAvatarCharacterMeta } from '../lib/avatarComposition'
import { shopLookPath, SHOP_PATH } from '../lib/routes'
import {
  FIRST_WEEK_DAYS,
  VISIT_REWARD_EVENT,
  type FirstWeekReward,
  type VisitRewards,
} from '../lib/visitRewards'

function firstWeekText(reward: FirstWeekReward): string {
  if (reward.step < FIRST_WEEK_DAYS) {
    return `First week, day ${reward.step} of ${FIRST_WEEK_DAYS}: you got ${reward.points} points.`
  }
  const name = reward.characterId ? getAvatarCharacterMeta(reward.characterId)?.name : null
  return `First week complete: you got ${name ?? 'an epic character'}${name ? ', an epic character' : ''}.`
}

/** Shown once when a visit grants rewards. */
export function VisitRewardNotice() {
  const [rewards, setRewards] = useState<VisitRewards | null>(null)

  useEffect(() => {
    function onReward(event: Event) {
      setRewards((event as CustomEvent<VisitRewards>).detail)
    }
    window.addEventListener(VISIT_REWARD_EVENT, onReward)
    return () => window.removeEventListener(VISIT_REWARD_EVENT, onReward)
  }, [])

  if (!rewards) return null
  const { giftPoints, firstWeek } = rewards
  const gotCharacter = Boolean(firstWeek?.characterId)

  return (
    <div className="status-banner visit-reward-notice" role="status">
      <div>
        {giftPoints > 0 ? (
          <p className="status-banner-text">
            You got {giftPoints.toLocaleString('en-US')} points to celebrate the new characters.
          </p>
        ) : null}
        {firstWeek ? <p className="status-banner-text">{firstWeekText(firstWeek)}</p> : null}
      </div>
      <div className="visit-reward-actions">
        <Link
          to={gotCharacter ? shopLookPath({ collection: true, tab: 'characters' }) : SHOP_PATH}
          className="btn btn-primary"
          onClick={() => setRewards(null)}
        >
          {gotCharacter ? 'See characters' : 'Open shop'}
        </Link>
        <button type="button" className="btn btn-ghost" onClick={() => setRewards(null)}>
          Dismiss
        </button>
      </div>
    </div>
  )
}
