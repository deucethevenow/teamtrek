import { Team, User, ActivityLog, TeamStats, UserStats, DailyTeamStat, Badge, GlobalProgress } from '../types';
import { BADGES } from '../constants';
import { CHALLENGE, JOURNEY } from '../challenge.config';
import * as C from '../shared/challenge';

/**
 * Everything the screens need, from one download of teams + users + logs.
 * The maths comes from shared/challenge.ts, the same code the Slack bot uses.
 * If the server can't be reached we say so; we never pretend steps were saved.
 */
type Data = { teams: Team[]; users: User[]; logs: ActivityLog[] };

/** Set by AuthGate. Clerk refreshes these every minute, so ask for one per request. */
let getToken: () => Promise<string | null> = async () => null;
export const setTokenSource = (fn: typeof getToken) => { getToken = fn; };

export const request = async (path: string, init: RequestInit = {}) => {
  const token = await getToken();
  const res = await fetch(`/api${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  const body = await res.json().catch(() => null);
  if (!res.ok || body === null) throw new Error(body?.error ?? 'Could not reach the server. Please try again.');
  return body;
};

class DataService {
  private online = true;
  private last: Data = { teams: [], users: [], logs: [] };
  private pending: Promise<Data> | null = null;

  /** Calls made at the same moment share one download. */
  private load(): Promise<Data> {
    return (this.pending ??= (async () => {
      try {
        const [teams, users, logs] = await Promise.all([request('/teams'), request('/users'), request('/logs')]);
        this.online = true;
        this.last = { teams, users, logs };
      } catch (err) {
        console.warn('Could not load data', err);
        this.online = false;
      } finally {
        setTimeout(() => { this.pending = null; }, 300);
      }
      return this.last;
    })());
  }
  private changed() { this.pending = null; }

  getIsOnline() { return this.online; }
  today() { return C.todayIn(); }
  async getAllTeams() { return (await this.load()).teams; }
  async getAllUsers() { return (await this.load()).users; }

  // ---------- actions (throw with a readable message on failure) ----------
  async logActivity(steps: number, type: string, date = this.today()) {
    await request('/logs', { method: 'POST', body: JSON.stringify({ step_count: steps, activity_type: type, date_logged: date }) });
    this.changed();
  }
  async updateLog(id: number, steps: number, type: string, date: string) {
    await request(`/logs/${id}`, { method: 'PATCH', body: JSON.stringify({ step_count: steps, activity_type: type, date_logged: date }) });
    this.changed();
  }
  async deleteLog(id: number) {
    await request(`/logs/${id}`, { method: 'DELETE' });
    this.changed();
  }

  // ---------- one walker ----------
  async getTodaySteps(userId: number) { const d = this.today(); return C.stepsFor(await this.load(), userId, d, d); }
  async getWeeklySteps(userId: number) { const w = C.weekFor(this.today()); return C.stepsFor(await this.load(), userId, w.start, w.end); }
  async getTotalMonthSteps(userId: number) { return C.stepsFor(await this.load(), userId); }
  async getUserLogs(userId: number) {
    return (await this.load()).logs.filter((l) => l.user_id === userId)
      .sort((a, b) => b.date_logged.localeCompare(a.date_logged) || b.id - a.id);
  }
  async getTwist(userId: number) {
    const day = this.today(), data = await this.load(), winners = C.twistWinners(data, day);
    return { twist: C.twistFor(day), done: winners.includes(userId), names: data.users.filter((u) => winners.includes(u.id)).map((u) => u.username) };
  }
  async getRaffleParticipants() { return (await this.load()).users.filter((u) => u.raffle_tickets > 0); }
  async getGrandPrizeParticipants() { return (await this.load()).users.filter((u) => u.grand_prize_entry); }

  // ---------- group ----------
  async getGlobalProgress(): Promise<GlobalProgress> {
    const data = await this.load();
    const totalSteps = C.sumSteps(C.challengeLogs(data)), goal = C.groupGoal(data.users);
    const share = goal ? totalSteps / goal : 0;
    return {
      totalSteps, goal, percentage: Math.min(100, Math.floor(share * 100)),
      currentLocation: [...JOURNEY].reverse().find((j) => share >= j.at)!.label,
    };
  }
  async getTeamStats(): Promise<TeamStats[]> {
    const data = await this.load();
    return C.overallSquads(data, this.today()).map((x) => ({
      team: x.team, totalSteps: x.steps, memberCount: x.members.length, averageSteps: x.avg,
      members: data.users.filter((u) => u.team_id === x.team.id),
    }));
  }
  /** Last 7 challenge days, average per walker. */
  async getTeamDailyHistory(): Promise<DailyTeamStat[]> {
    const data = await this.load();
    const last = C.minDate(this.today(), CHALLENGE.end);
    const out: DailyTeamStat[] = [];
    for (let d = C.maxDate(CHALLENGE.start, C.addDays(last, -6)); d <= last; d = C.addDays(d, 1)) {
      out.push({ date: d.slice(5), teams: C.squadScores(data, d, d).map((x) => ({ teamId: x.team.id, totalSteps: x.avg })) });
    }
    return out;
  }
  async getUserStats(): Promise<UserStats[]> {
    const data = await this.load(), today = this.today();
    return data.users.map((user) => {
      const logs = C.challengeLogs(data).filter((l) => l.user_id === user.id);
      const streak = C.goalStreak(data, user.id, today);
      return {
        user, streak, totalSteps: C.sumSteps(logs),
        teamName: data.teams.find((t) => t.id === user.team_id)?.name ?? 'Unknown',
        badges: this.badges(logs as ActivityLog[], streak, C.crownCount(data, user.id, today)),
      };
    }).sort((a, b) => b.totalSteps - a.totalSteps);
  }
  private badges(logs: ActivityLog[], streak: number, wins: number): Badge[] {
    const byDay: Record<string, number> = {};
    logs.forEach((l) => { byDay[l.date_logged] = (byDay[l.date_logged] ?? 0) + l.step_count; });
    const earned: Record<string, boolean> = {
      streak_3: streak >= 3,
      hydration: logs.some((l) => l.activity_type === 'Bonus: Hydration'),
      high_stepper: Object.values(byDay).some((n) => n >= 15000),
      weekend: logs.some((l) => [0, 6].includes(new Date(`${l.date_logged}T00:00:00Z`).getUTCDay())),
      daily_winner: wins > 0,
    };
    return BADGES.map((b) => ({
      ...b, earned: !!earned[b.id],
      description: b.id === 'daily_winner' && wins ? `Top walker on ${wins} day${wins > 1 ? 's' : ''}!` : b.description,
    }));
  }
}

export const db = new DataService();
