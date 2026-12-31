import type { LogRow, UserRow, Vault } from './shared/challenge';

export interface User extends UserRow { banked_steps: number; raffle_tickets: number; grand_prize_entry: boolean }
export type ActivityLog = LogRow;
export interface Prize {
  id: number; week_number: number | null; prize_type: 'weekly' | 'grand'; title: string; description: string; emoji: string;
  winner_user_id: number | null; winner_name: string | null; winner_emoji: string | null; drawn_at: string | null; vault: Vault | null;
}
export interface RaffleEntry { user_id: number; username: string; avatar_emoji: string; team_id: number; steps: number; qualified: boolean; twists: number; tickets: number }
