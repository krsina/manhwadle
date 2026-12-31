export const POINT_GIFT_EVENT = 'manhwadle:point-gift-granted'

export function notifyPointGift(points: number) {
  window.dispatchEvent(new CustomEvent<number>(POINT_GIFT_EVENT, { detail: points }))
}
