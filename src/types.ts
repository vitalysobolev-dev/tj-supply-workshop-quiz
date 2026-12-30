export type Choice = 'a' | 'b' | 'c' | 'd'
export const CHOICES: Choice[] = ['a', 'b', 'c', 'd']
export type RoundId = 'warmup' | 'final'
export type LifelineKind = 'fifty_fifty' | 'audience' | 'friend'

export interface Round {
  id: RoundId
  title: string
  status: 'locked' | 'open' | 'closed'
  seconds_per_question: number
  lifelines_enabled: boolean
  leaderboard_visible: boolean
}

export interface LifelineConfig {
  kind: LifelineKind
  label: string
  video_url: string
  pause_ms: number
}

export interface Me {
  display_name: string | null
  roster_id: number | null
  is_admin: boolean
}

export interface RosterEntry {
  id: number
  name: string
  taken: boolean
}

export interface RosterList {
  needs_code: boolean
  players: RosterEntry[]
}

export interface QuestionView {
  id: number
  category: string | null
  difficulty: string | null
  body: string
  options: Record<Choice, string>
}

export interface LifelineUse {
  question_id: number
  result: {
    hide?: Choice[]
    suggestion?: Choice
    confidence?: 'sure' | 'fairly' | 'unsure'
  } & Partial<Record<Choice, number>>
}

export interface GameState {
  round: Round
  total: number
  phase: 'none' | 'ready' | 'question' | 'finished'
  position?: number
  points?: number
  score?: number
  total_ms?: number
  rank?: number | null
  remaining_ms?: number
  question?: QuestionView | null
  lifelines?: Partial<Record<LifelineKind, LifelineUse>>
}

export interface AnswerResult {
  correct: boolean
  correct_choice: Choice
  your_choice: Choice | null
  points: number
  explanation: string | null
  finished: boolean
  score: number
}

export interface LeaderRow {
  rank: number
  name: string
  roster_id?: number
  score: number
  total_ms: number
  answered: number
  finished: boolean
  is_me?: boolean
}

export interface Leaderboard {
  status: Round['status']
  visible: boolean
  total: number
  rows: LeaderRow[]
}
