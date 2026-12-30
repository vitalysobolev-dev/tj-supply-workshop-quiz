import { supabase } from './supabase'
import type {
  AnswerResult, Choice, GameState, LifelineConfig, LifelineKind, Leaderboard, LeaderRow, Me, RosterEntry, RosterList, Round, RoundId,
} from './types'

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data as T
}

export const getMe = () => rpc<Me>('get_me')
export const listRoster = () => rpc<RosterList>('list_roster')
export const claimPlayer = (id: number, code: string) =>
  rpc<Me>('claim_player', { p_roster_id: id, p_code: code || null })
export const releaseMe = () => rpc<boolean>('release_me')
export const becomeAdmin = (code: string) => rpc<Me>('become_admin', { p_code: code })
export const adminRoster = () => rpc<RosterEntry[]>('admin_roster')
export const adminAddRoster = (names: string[]) => rpc<void>('admin_add_roster', { p_names: names })
export const adminRemove = (id: number) => rpc<void>('admin_remove_roster', { p_roster_id: id })
export const adminRelease = (id: number) => rpc<void>('admin_release', { p_roster_id: id })
export const getState = (round: RoundId) => rpc<GameState>('get_state', { p_round: round })
export const startAttempt = (round: RoundId) => rpc<GameState>('start_attempt', { p_round: round })
export const beginQuestion = (round: RoundId) => rpc<GameState>('begin_question', { p_round: round })
export const submitAnswer = (round: RoundId, choice: Choice | null) =>
  rpc<AnswerResult>('submit_answer', { p_round: round, p_choice: choice })
export const playLifeline = (round: RoundId, kind: LifelineKind) =>
  rpc<GameState>('use_lifeline', { p_round: round, p_kind: kind })
export const getLeaderboard = (round: RoundId) => rpc<Leaderboard>('get_leaderboard', { p_round: round })

export const adminSetRound = (
  round: RoundId,
  patch: { status?: Round['status']; lifelines?: boolean; visible?: boolean; seconds?: number },
) =>
  rpc<Round>('admin_set_round', {
    p_round: round,
    p_status: patch.status ?? null,
    p_lifelines: patch.lifelines ?? null,
    p_visible: patch.visible ?? null,
    p_seconds: patch.seconds ?? null,
  })
export const adminResults = (round: RoundId) => rpc<LeaderRow[]>('admin_results', { p_round: round })
export const adminReset = (rosterId: number, round: RoundId) =>
  rpc<void>('admin_reset_attempt', { p_roster_id: rosterId, p_round: round })

export async function listRounds(): Promise<Round[]> {
  const { data, error } = await supabase.from('rounds').select('*').order('id', { ascending: false })
  if (error) throw new Error(error.message)
  return data as Round[]
}

export async function listLifelines(): Promise<LifelineConfig[]> {
  const { data, error } = await supabase.from('lifeline_config').select('*')
  if (error) throw new Error(error.message)
  return data as LifelineConfig[]
}
