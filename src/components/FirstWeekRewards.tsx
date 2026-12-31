import { useEffect, useState } from 'react'
import { getAvatarCharacterMeta } from '../lib/avatarComposition'
import {
  FIRST_WEEK_DAYS,
  FIRST_WEEK_POINTS,
  VISIT_REWARD_EVENT,
  fetchFirstWeekProgress,
  type FirstWeekProgress,
} from '../lib/visitRewards'

function statusText({ claimed, claimedToday, characterId }: FirstWeekProgress): string {
  if (claimed >= FIRST_WEEK_DAYS) {
    const name = characterId ? getAvatarCharacterMeta(characterId)?.name : null
    return name ? `All done. ${name} joined your collection.` : 'All done.'
  }
  const points = FIRST_WEEK_POINTS[claimed]
  const next = points ? `${points} points` : 'an epic character'
  return `${claimedToday ? 'Come back tomorrow for' : 'Up next:'} ${next}. Missing a day will not reset it.`
}

export function FirstWeekTrack({ progress }: { progress: FirstWeekProgress }) {
  // Keep the finished track up for the rest of the day, then retire it.
  if (progress.claimed >= FIRST_WEEK_DAYS && !progress.claimedToday) return null

  return (
    <section className="first-week" aria-labelledby="first-week-heading">
      <div className="first-week-head">
        <h2 id="first-week-heading" className="home-section-title">
          First week rewards
        </h2>
        <p className="first-week-status">{statusText(progress)}</p>
      </div>
      <ol className="first-week-track">
        {Array.from({ length: FIRST_WEEK_DAYS }, (_, index) => {
          const points = FIRST_WEEK_POINTS[index]
          const claimed = index < progress.claimed
          const next = index === progress.claimed
          return (
            <li
              key={index}
              className={`first-week-day${claimed ? ' is-claimed' : ''}${next ? ' is-next' : ''}${points ? '' : ' is-epic'}`}
              aria-current={next ? 'step' : undefined}
            >
              <span className="first-week-label">Day {index + 1}</span>
              <strong>{points ? `◆ ${points}` : 'Epic character'}</strong>
              <span className="first-week-state">{claimed ? 'Claimed' : next ? 'Next' : ''}</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** Home panel for the seven-visit reward track. The server grants each step on visit. */
export function FirstWeekRewards({ userId }: { userId: string }) {
  const [progress, setProgress] = useState<FirstWeekProgress | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      const next = await fetchFirstWeekProgress()
      if (!cancelled && next) setProgress(next)
    }
    function onReward() {
      void load()
    }
    setProgress(null)
    void load()
    window.addEventListener(VISIT_REWARD_EVENT, onReward)
    return () => {
      cancelled = true
      window.removeEventListener(VISIT_REWARD_EVENT, onReward)
    }
  }, [userId])

  return progress ? <FirstWeekTrack progress={progress} /> : null
}
