import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MultiplayerPodium } from './MultiplayerPodium'

function member(userId: string, totalScore: number, isSelf = false) {
  return {
    userId,
    username: userId,
    seat: 1,
    ready: true,
    status: 'active' as const,
    totalScore,
    guessCount: 0,
    isHost: false,
    isSelf,
  }
}

describe('MultiplayerPodium', () => {
  it('shows only the top three, with ties sharing a place', () => {
    const html = renderToStaticMarkup(
      <MultiplayerPodium
        members={[member('ann', 900), member('bo', 900, true), member('cy', 300), member('di', 100)]}
      />,
    )
    expect(html.match(/is-place-1/g)).toHaveLength(2)
    expect(html).toContain('is-place-3')
    expect(html).toContain('>You<')
    expect(html).not.toContain('>di<')
  })

  it('handles a two-player match', () => {
    const html = renderToStaticMarkup(
      <MultiplayerPodium members={[member('ann', 900), member('bo', 0)]} />,
    )
    expect(html.match(/<li /g)).toHaveLength(2)
  })
})
