import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { POINT_GIFT_EVENT } from '../lib/pointGift'
import { SHOP_PATH } from '../lib/routes'

/** One-time notice shown when a visit grants event points. */
export function PointGiftNotice() {
  const [points, setPoints] = useState(0)

  useEffect(() => {
    function onGift(event: Event) {
      setPoints((event as CustomEvent<number>).detail)
    }
    window.addEventListener(POINT_GIFT_EVENT, onGift)
    return () => window.removeEventListener(POINT_GIFT_EVENT, onGift)
  }, [])

  if (points <= 0) return null

  return (
    <div className="status-banner point-gift-notice" role="status">
      <p className="status-banner-text">
        You got {points.toLocaleString('en-US')} points to celebrate the new characters.
      </p>
      <div className="point-gift-actions">
        <Link to={SHOP_PATH} className="btn btn-primary" onClick={() => setPoints(0)}>
          Open shop
        </Link>
        <button type="button" className="btn btn-ghost" onClick={() => setPoints(0)}>
          Dismiss
        </button>
      </div>
    </div>
  )
}
