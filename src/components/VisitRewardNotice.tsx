import { useEffect, useRef, useState } from 'react'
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
const TICK_MS = 250

/**
 * Reads live state rather than tracking enter/leave events: a missed leave event
 * (common after a tap) would keep the pop-up open for good.
 */
function isHeld(popup: HTMLElement | null): boolean {
  if (document.hidden) return true
  if (!popup) return false
  const hovered = window.matchMedia('(hover: hover)').matches && popup.matches(':hover')
  return hovered || popup.querySelector(':focus-visible') !== null
}

/** Pop-up shown once when a visit grants rewards. Closes itself; waits while hovered or focused. */
export function VisitRewardNotice() {
  const [rewards, setRewards] = useState<VisitRewards | null>(null)
  const popupRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function onReward(event: Event) {
      setRewards((event as CustomEvent<VisitRewards>).detail)
    }
    window.addEventListener(VISIT_REWARD_EVENT, onReward)
    return () => window.removeEventListener(VISIT_REWARD_EVENT, onReward)
  }, [])

  useEffect(() => {
    if (!rewards) return
    let left = VISIBLE_MS
    const timer = window.setInterval(() => {
      left = isHeld(popupRef.current) ? VISIBLE_MS : left - TICK_MS
      if (left <= 0) setRewards(null)
    }, TICK_MS)
    return () => window.clearInterval(timer)
  }, [rewards])

  if (!rewards) return null
  const characterId = rewards.firstWeek?.characterId ?? null

  return (
    <div ref={popupRef} className="visit-reward-popup" role="status">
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
