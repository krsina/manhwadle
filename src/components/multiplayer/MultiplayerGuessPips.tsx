interface MultiplayerGuessPipsProps {
  used: number
  max?: number
  /** Colors the last used pip once the attempt is over. */
  outcome?: 'hit' | 'out' | null
}

/** One dot per guess. Decorative: callers supply the text equivalent. */
export function MultiplayerGuessPips({ used, max = 6, outcome = null }: MultiplayerGuessPipsProps) {
  return (
    <span className="multiplayer-guess-pips" aria-hidden="true">
      {Array.from({ length: max }, (_, index) => {
        const last = index === used - 1
        return (
          <span
            key={index}
            className={`${index < used ? 'is-used' : ''}${last && outcome ? ` is-${outcome}` : ''}`}
          />
        )
      })}
    </span>
  )
}
