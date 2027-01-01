import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MultiplayerRoundBoard } from './MultiplayerRoundBoard'

const MODES = ['summary', 'character', 'cover', 'heardle'] as const

function board(mode: (typeof MODES)[number], countdownStep: 3 | 2 | 1 | null) {
  return renderToStaticMarkup(
    <MultiplayerRoundBoard
      round={{ id: 'round-1', mode, clue: null }}
      guessPool={[]}
      guessIds={[]}
      feedback={[]}
      status="active"
      pending={false}
      showKnownInfo={false}
      countdownStep={countdownStep}
      onGuess={() => {}}
    />,
  )
}

describe('MultiplayerClueCover', () => {
  it.each(MODES)('covers the %s clue and locks guessing until the round starts', (mode) => {
    const html = board(mode, 2)
    expect(html).toContain('<strong>2</strong>')
    expect(html).toContain('Round starts in 2')
    expect(html).toContain('Get your guess ready')
    expect(html).toContain('disabled=""')
    expect(html).not.toContain('unavailable')
  })

  it('shows no card when joining a round already under way', () => {
    expect(board('summary', null)).not.toContain('versus-clue-cover')
  })
})
