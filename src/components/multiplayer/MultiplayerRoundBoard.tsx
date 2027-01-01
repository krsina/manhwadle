import { CharacterClue } from '../CharacterClue'
import { CoverClue } from '../CoverClue'
import { FeedbackGrid } from '../FeedbackGrid'
import { GuessInput } from '../GuessInput'
import { KnownInfoPanel } from '../KnownInfoPanel'
import { SongClue } from '../SongClue'
import { SummaryClue } from '../SummaryClue'
import type { GuessFeedback, Manhwa } from '../../lib/anilist-types'
import { buildKnownInfo } from '../../lib/knowledge'
import { clipSecondsForGuesses, type ManhwaSong } from '../../lib/songs'
import type { StatsModeId } from '../../lib/stats'
import { MultiplayerClueCover, type CountdownStep } from './MultiplayerClueCover'

export interface MultiplayerBoardRound {
  id: string
  mode: StatsModeId
  /** Null until the round starts; the server keeps it back during the countdown. */
  clue: Record<string, unknown> | null
}

interface MultiplayerRoundBoardProps {
  round: MultiplayerBoardRound
  guessPool: Manhwa[]
  guessIds: number[]
  feedback: GuessFeedback[]
  status: 'active' | 'won' | 'lost' | 'surrendered' | 'timeout' | 'withdrawn'
  pending: boolean
  answerLabel?: string | null
  /** When false, caller renders KnownInfo elsewhere (e.g. Versus live rail). */
  showKnownInfo?: boolean
  /** Seconds left before the round starts; a card covers the clue until then. */
  countdownStep?: CountdownStep | null
  onGuess: (manhwa: Manhwa, matchedLabel?: string) => void
}

function numberValue(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

export function MultiplayerModeClue({
  round,
  failedGuesses,
  finished,
  countdownStep = null,
}: {
  round: MultiplayerBoardRound
  failedGuesses: number
  finished: boolean
  countdownStep?: CountdownStep | null
}) {
  const clue = round.clue ?? {}
  const loading = round.clue === null
  const cover = (
    <MultiplayerClueCover
      key={round.id}
      step={countdownStep}
      mode={round.mode}
      imageUrl={stringValue(clue.image_url)}
    />
  )
  if (round.mode === 'summary') {
    const allBlurbs = Array.isArray(clue.blurbs)
      ? clue.blurbs.filter((value): value is string => typeof value === 'string' && Boolean(value.trim()))
      : []
    const unlocked = Math.max(1, Math.min(allBlurbs.length, failedGuesses + 1))
    return (
      <div className="versus-clue-stage is-summary">
        {loading ? (
          <div className="clue is-waiting" />
        ) : (
          <SummaryClue
            blurbs={allBlurbs.slice(0, unlocked)}
            totalBlurbs={allBlurbs.length}
            finished={finished}
          />
        )}
        {cover}
      </div>
    )
  }

  if (round.mode === 'cover') {
    return (
      <CoverClue
        imageUrl={stringValue(clue.image_url)}
        manhwaId={0}
        dateKey={round.id}
        seedPrefix="multiplayer:cover"
        failedGuesses={failedGuesses}
        finished={finished}
        maxGuesses={6}
        focusX={numberValue(clue.focus_x, 50)}
        focusY={numberValue(clue.focus_y, 35)}
        loading={loading}
        overlay={cover}
      />
    )
  }

  if (round.mode === 'character') {
    return (
      <CharacterClue
        crop={{
          manhwaId: 0,
          imageUrl: stringValue(clue.image_url),
          focusX: numberValue(clue.focus_x, 50),
          focusY: numberValue(clue.focus_y, 28),
        }}
        failedGuesses={failedGuesses}
        finished={finished}
        maxGuesses={6}
        progressiveZoom
        loading={loading}
        overlay={cover}
      />
    )
  }

  const song: ManhwaSong = {
    id: stringValue(clue.id) || `multiplayer-${round.id}`,
    manhwaId: 0,
    songTitle: '',
    kind: clue.kind === 'bgm' ? 'bgm' : 'vocal',
    source:
      clue.source === 'anime' ||
      clue.source === 'drama' ||
      clue.source === 'film'
        ? clue.source
        : 'webtoon_ost',
    youtubeId: stringValue(clue.youtube_id),
    startSec: numberValue(clue.start_sec, 0),
  }
  return (
    <div className="versus-clue-stage is-heardle">
      {loading ? (
        <div className="clue is-waiting" />
      ) : (
        <SongClue
          song={song}
          clipSeconds={clipSecondsForGuesses(failedGuesses, 6)}
          failedGuesses={failedGuesses}
          finished={finished}
          maxGuesses={6}
          showVideo={finished || failedGuesses >= 5}
        />
      )}
      {cover}
    </div>
  )
}

export function MultiplayerRoundBoard({
  round,
  guessPool,
  guessIds,
  feedback,
  status,
  pending,
  answerLabel,
  showKnownInfo = true,
  countdownStep = null,
  onGuess,
}: MultiplayerRoundBoardProps) {
  const finished = status !== 'active'
  const failedGuesses = status === 'won' ? Math.max(0, guessIds.length - 1) : guessIds.length
  const excludedIds = new Set(guessIds)
  const knownInfo = buildKnownInfo(feedback)

  return (
    <div className={`multiplayer-board${showKnownInfo ? '' : ' is-clue-focus'}`}>
      <div className="multiplayer-board-main">
        <MultiplayerModeClue
          round={round}
          failedGuesses={failedGuesses}
          finished={finished}
          countdownStep={countdownStep}
        />
        <GuessInput
          pool={guessPool}
          disabled={finished || pending || countdownStep !== null}
          excludedIds={excludedIds}
          onGuess={onGuess}
          disabledPlaceholder={
            countdownStep !== null
              ? 'Get your guess ready'
              : pending
                ? 'Submitting guess…'
                : finished
                  ? answerLabel || 'Waiting for the round to finish…'
                  : undefined
          }
        />
        <FeedbackGrid rows={feedback} />
      </div>
      {showKnownInfo && (
        <aside className="side-rail" aria-label="Known information">
          <KnownInfoPanel info={knownInfo} hasGuesses={feedback.length > 0} />
        </aside>
      )}
    </div>
  )
}
