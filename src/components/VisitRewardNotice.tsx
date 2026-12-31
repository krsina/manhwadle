import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { avatarAssetUrl, getAvatarCharacterMeta } from '../lib/avatarComposition'
import { shopLookPath, SHOP_PATH } from '../lib/routes'
import {
  FIRST_WEEK_DAYS,
  VISIT_REWARD_EVENT,
  type VisitRewards,
} from '../lib/visitRewards'

interface RewardLine {
  title: string
  detail: string
}

function rewardLines({ giftPoints, firstWeek }: VisitRewards): RewardLine[] {
  const lines: RewardLine[] = []
  if (giftPoints > 0) {
    lines.push({
      title: `+${giftPoints.toLocaleString('en-US')} points`,
      detail: 'New characters gift',
    })
  }
  if (firstWeek) {
    const detail = `Day ${firstWeek.step} of ${FIRST_WEEK_DAYS}`
    const name = getAvatarCharacterMeta(firstWeek.characterId)?.name ?? 'Epic character'
    lines.push(
      firstWeek.step < FIRST_WEEK_DAYS
        ? { title: `+${firstWeek.points} points`, detail }
        : { title: `${name} unlocked`, detail },
    )
  }
  return lines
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
  const characterId = rewards.firstWeek?.characterId ?? null

  return (
    <div
      className="visit-reward-popup"
      role="status"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      {characterId ? (
        <img className="visit-reward-art" src={avatarAssetUrl(characterId)} alt="" />
      ) : null}
      <div className="visit-reward-lines">
        {rewardLines(rewards).map((line) => (
          <p key={line.detail}>
            <strong>{line.title}</strong>
            <span>{line.detail}</span>
          </p>
        ))}
      </div>
      <Link
        className="visit-reward-link"
        to={characterId ? shopLookPath({ collection: true, tab: 'characters' }) : SHOP_PATH}
        onClick={() => setRewards(null)}
      >
        {characterId ? 'View' : 'Shop'}
      </Link>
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
