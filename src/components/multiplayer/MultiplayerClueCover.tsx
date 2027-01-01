import { useEffect, useState } from 'react'
import { ModeGlyph } from '../ModeGlyph'
import { multiplayerModeGlyphKey } from './multiplayerModeMeta'

export type CountdownStep = 3 | 2 | 1

/** Longest the card waits on a slow image before lifting anyway. */
const IMAGE_WAIT_MS = 800
/** Enough to tile the widest card; the rest is clipped. */
const PATTERN_GLYPHS = Array.from({ length: 170 }, (_, index) => index)

interface MultiplayerClueCoverProps {
  /** Null once the round is live. */
  step: CountdownStep | null
  /** Its icon is the pattern on the card. */
  mode: string
  /** Image under the card; it lifts once this has loaded, not onto a blank frame. */
  imageUrl?: string
}

/** Counts down on top of the clue, then slides off it when the round starts. */
export function MultiplayerClueCover({ step, mode, imageUrl = '' }: MultiplayerClueCoverProps) {
  // Joining or reloading mid-round: there was no countdown, so nothing to lift.
  const [sawCountdown] = useState(step !== null)
  const [settledUrl, setSettledUrl] = useState('')
  const live = step === null

  useEffect(() => {
    if (!sawCountdown || !live || !imageUrl) return
    const settle = () => setSettledUrl(imageUrl)
    const image = new Image()
    image.onload = settle
    image.onerror = settle
    image.referrerPolicy = 'no-referrer'
    image.src = imageUrl
    const timer = window.setTimeout(settle, IMAGE_WAIT_MS)
    return () => {
      window.clearTimeout(timer)
      image.onload = null
      image.onerror = null
    }
  }, [sawCountdown, live, imageUrl])

  if (!sawCountdown) return null
  const lifted = live && (!imageUrl || settledUrl === imageUrl)
  return (
    <div className={`versus-clue-cover${lifted ? ' is-lifted' : ''}`}>
      <div className="versus-clue-cover-card" aria-hidden="true">
        <span className="versus-clue-cover-pattern">
          {PATTERN_GLYPHS.map((index) => (
            <ModeGlyph key={index} presentationKey={multiplayerModeGlyphKey(mode)} />
          ))}
        </span>
        <strong key={step ?? 'go'}>{step ?? 'Go'}</strong>
      </div>
      <span className="visually-hidden" role="timer" aria-live="polite" aria-atomic="true">
        {live ? '' : `Round starts in ${step}`}
      </span>
    </div>
  )
}
