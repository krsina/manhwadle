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

const VISIBLE_MS = 6000

/** Pop-up shown once when a visit grants rewards. Closes itself; waits while hovered or focused. */
export function VisitRewardNotice() {
  const [rewards, setRewards] = useState<VisitRewards | null>(null)
  const [held, setHeld] = useState(false)
  const [tabHidden, setTabHidden] = useState(() => document.hidden)

  useEffect(() => {
    function onReward(event: Event) {
      setHeld(false)
      setRewards((event as CustomEvent<VisitRewards>).detail)
    }
    function onVisibility() {
      setTabHidden(document.hidden)
    }
    window.addEventListener(VISIT_REWARD_EVENT, onReward)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener(VISIT_REWARD_EVENT, onReward)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  useEffect(() => {
    if (!rewards || held || tabHidden) return
    const timer = window.setTimeout(() => setRewards(null), VISIBLE_MS)
    return () => window.clearTimeout(timer)
  }, [rewards, held, tabHidden])

  if (!rewards) return null
  const { giftPoints, firstWeek } = rewards
  const gotCharacter = Boolean(firstWeek?.characterId)

  return (
    <div
      className="visit-reward-popup"
      role="status"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <div className="visit-reward-copy">
        {giftPoints > 0 ? (
          <p>You got {giftPoints.toLocaleString('en-US')} points to celebrate the new characters.</p>
        ) : null}
        {firstWeek ? <p>{firstWeekText(firstWeek)}</p> : null}
        <Link
          to={gotCharacter ? shopLookPath({ collection: true, tab: 'characters' }) : SHOP_PATH}
          onClick={() => setRewards(null)}
        >
          {gotCharacter ? 'See characters' : 'Open shop'}
        </Link>
      </div>
      <button
        type="button"
        className="visit-reward-close"
        aria-label="Dismiss"
        onClick={() => setRewards(null)}
      >
        ×
      </button>
    </div>
  )
}
