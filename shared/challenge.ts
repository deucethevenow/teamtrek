/**
 * Challenge rules. Pure functions, shared by the server and the website, so
 * Slack and the app can never disagree about weeks, winners or standings.
 * All dates are 'YYYY-MM-DD' strings; they compare correctly as text and
 * avoid the timezone bug that started every raffle week a day early in 2025.
 */
import {
  CHALLENGE, WEEKS, TWISTS, WEEKLY_PRIZES, GRAND_PRIZE, PRIZES_APPROVED, BONUS_ACTIVITIES, LEVELS, VAULT, Twist,
} from '../challenge.config';

export interface TeamRow { id: number; name: string; color_hex: string; icon: string }
export interface UserRow {
  id: number; username: string; slack_user_id: string | null; team_id: number; avatar_emoji: string; joined_on: string;
}
export interface LogRow { id: number; user_id: number; step_count: number; date_logged: string; activity_type: string }
export interface Snapshot { teams: TeamRow[]; users: UserRow[]; logs: LogRow[] }

// ---------- dates ----------
export const todayIn = (now: Date = new Date(), tz = CHALLENGE.timezone) =>
  now.toLocaleDateString('en-CA', { timeZone: tz });
const toUTC = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const addDays = (d: string, n: number) => new Date(toUTC(d) + n * 86400000).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((toUTC(b) - toUTC(a)) / 86400000);
export const minDate = (a: string, b: string) => (a < b ? a : b);
export const maxDate = (a: string, b: string) => (a > b ? a : b);
export const prettyDate = (d: string) =>
  new Date(toUTC(d)).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
export const isRealDate = (d: unknown): d is string =>
  typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(toUTC(d)) && addDays(d, 0) === d;

export const inChallenge = (d: string) => d >= CHALLENGE.start && d <= CHALLENGE.end;
export const TOTAL_DAYS = daysBetween(CHALLENGE.start, CHALLENGE.end) + 1;
export const dayNumber = (d: string) => daysBetween(CHALLENGE.start, d) + 1;

// ---------- goals ----------
export const DAILY_GOAL = CHALLENGE.dailyGoal;
export const PERSONAL_GOAL = DAILY_GOAL * TOTAL_DAYS;
export const GRAND_PRIZE_STEPS = Math.round(PERSONAL_GOAL * CHALLENGE.grandPrizePct);
export type Week = (typeof WEEKS)[number];
export const weekThreshold = (w: Week) =>
  Math.round(DAILY_GOAL * (daysBetween(w.start, w.end) + 1) * CHALLENGE.rafflePct);
/** The raffle week a date is in; clamps to the first/last week outside the challenge. */
export const weekFor = (d: string): Week =>
  WEEKS.find((w) => d <= w.end) ?? WEEKS[WEEKS.length - 1];
/** Each walker adds one daily goal for every day they're in the challenge. */
export const groupGoal = (users: UserRow[]) =>
  users.reduce((sum, u) => sum + DAILY_GOAL * (daysBetween(maxDate(u.joined_on, CHALLENGE.start), CHALLENGE.end) + 1), 0);

// ---------- totals ----------
export const isBonus = (type: string) => type.startsWith('Bonus:');
export const bonusByName = (text: string) => {
  const t = text.trim().toLowerCase().replace(/^bonus:\s*/, '');
  return BONUS_ACTIVITIES.find((b) => b.alias === t || b.type.toLowerCase() === `bonus: ${t}` || b.label.toLowerCase() === t);
};
export const sumSteps = (logs: LogRow[]) => logs.reduce((s, l) => s + l.step_count, 0);
export const challengeLogs = (s: Snapshot) => s.logs.filter((l) => inChallenge(l.date_logged));
export const stepsFor = (s: Snapshot, userId: number, from = CHALLENGE.start, to = CHALLENGE.end) =>
  sumSteps(s.logs.filter((l) => l.user_id === userId && l.date_logged >= from && l.date_logged <= to));

export interface Ranked { user: UserRow; team?: TeamRow; steps: number }
/** Walkers with steps in the range, highest first. */
export const ranking = (s: Snapshot, from = CHALLENGE.start, to = CHALLENGE.end): Ranked[] =>
  s.users
    .map((user) => ({ user, team: s.teams.find((t) => t.id === user.team_id), steps: stepsFor(s, user.id, from, to) }))
    .filter((r) => r.steps > 0)
    .sort((a, b) => b.steps - a.steps || a.user.id - b.user.id);

/** Top walker(s) of a day. Ties share the crown. */
export const crownsFor = (s: Snapshot, day: string): Ranked[] => {
  const r = ranking(s, day, day);
  return r.filter((x) => x.steps === r[0].steps);
};
/** Crown count over finished days. Recalculated, so late entries are counted properly. */
export const crownCount = (s: Snapshot, userId: number, today: string) => {
  let n = 0;
  for (let d = CHALLENGE.start; d < today && d <= CHALLENGE.end; d = addDays(d, 1)) {
    if (crownsFor(s, d).some((c) => c.user.id === userId)) n++;
  }
  return n;
};

/** Consecutive goal days, ending today or yesterday. */
export const goalStreak = (s: Snapshot, userId: number, today: string) => {
  let d = minDate(today, CHALLENGE.end);
  if (stepsFor(s, userId, d, d) < DAILY_GOAL) d = addDays(d, -1);
  let n = 0;
  while (d >= CHALLENGE.start && stepsFor(s, userId, d, d) >= DAILY_GOAL) { n++; d = addDays(d, -1); }
  return n;
};
export const longestLogStreak = (s: Snapshot, userId: number) => {
  const days = new Set(challengeLogs(s).filter((l) => l.user_id === userId).map((l) => l.date_logged));
  let best = 0, run = 0;
  for (let d = CHALLENGE.start; d <= CHALLENGE.end; d = addDays(d, 1)) { run = days.has(d) ? run + 1 : 0; best = Math.max(best, run); }
  return best;
};

// ---------- squads ----------
export interface SquadScore { team: TeamRow; members: UserRow[]; steps: number; avg: number }
/**
 * Squad standings: average steps per walker per day. Fair when squads are
 * uneven (3 v 2) and when somebody joins halfway through.
 */
export const squadScores = (s: Snapshot, from: string, to: string): SquadScore[] =>
  s.teams.map((team) => {
    const members = s.users.filter((u) => u.team_id === team.id);
    const steps = members.reduce((sum, u) => sum + stepsFor(s, u.id, from, to), 0);
    const walkerDays = members.reduce((sum, u) => {
      const first = maxDate(u.joined_on, from);
      return sum + (first <= to ? daysBetween(first, to) + 1 : 0);
    }, 0);
    return { team, members, steps, avg: walkerDays ? Math.round(steps / walkerDays) : 0 };
  }).sort((a, b) => b.avg - a.avg || a.team.id - b.team.id);
export const overallSquads = (s: Snapshot, today: string) =>
  squadScores(s, CHALLENGE.start, maxDate(CHALLENGE.start, minDate(today, CHALLENGE.end)));

// ---------- daily twist ----------
export const twistFor = (day: string): Twist | null =>
  inChallenge(day) ? TWISTS[(dayNumber(day) - 1) % TWISTS.length] : null;

/** User ids who completed the day's twist. For "closest", the current leader(s). */
export const twistWinners = (s: Snapshot, day: string): number[] => {
  const t = twistFor(day);
  if (!t) return [];
  const goal = t.steps ?? 0;
  const total = (id: number, d = day) => stepsFor(s, id, d, d);
  const types = (id: number) => s.logs.filter((l) => l.user_id === id && l.date_logged === day).map((l) => l.activity_type);
  const ids = s.users.map((u) => u.id);
  switch (t.kind) {
    case 'target': return ids.filter((id) => total(id) >= goal);
    case 'beatYesterday': return ids.filter((id) => {
      const y = total(id, addDays(day, -1));
      return y > 0 && total(id) >= y + goal;
    });
    case 'bonus': return ids.filter((id) => types(id).includes(t.activity!));
    case 'combo': return ids.filter((id) => total(id) >= goal && types(id).some(isBonus));
    case 'squad': return s.teams.flatMap((team) => {
      const m = s.users.filter((u) => u.team_id === team.id && u.joined_on <= day).map((u) => u.id);
      return m.length && m.every((id) => total(id) >= goal) ? m : [];
    });
    case 'closest': {
      const ok = ids.filter((id) => total(id) > 0 && total(id) <= goal);
      const best = Math.max(...ok.map((id) => total(id)));
      return ok.filter((id) => total(id) === best);
    }
  }
};

// ---------- raffles ----------
export interface Entry { user: UserRow; steps: number; qualified: boolean; twists: number; tickets: number }
/** Raffle standing for a week: 1 ticket for qualifying + 1 per twist completed that week. */
export const raffleEntries = (s: Snapshot, w: Week, today: string): Entry[] => {
  const twistsBy: Record<number, number> = {};
  for (let d = w.start; d <= minDate(w.end, today); d = addDays(d, 1)) {
    // "closest" isn't settled until the day is over
    if (d === today && twistFor(d)?.kind === 'closest') continue;
    twistWinners(s, d).forEach((id) => { twistsBy[id] = (twistsBy[id] ?? 0) + 1; });
  }
  return s.users.map((user) => {
    const steps = stepsFor(s, user.id, w.start, w.end);
    const qualified = steps >= weekThreshold(w);
    const twists = twistsBy[user.id] ?? 0;
    return { user, steps, qualified, twists, tickets: qualified ? 1 + twists : 0 };
  }).sort((a, b) => b.steps - a.steps || a.user.id - b.user.id);
};
export const grandQualifiers = (s: Snapshot) => s.users.filter((u) => stepsFor(s, u.id) >= GRAND_PRIZE_STEPS);

/** Weighted pick. `rand` is a number in [0,1). */
export const pickWinner = <T extends { tickets: number }>(entries: T[], rand: number): T | null => {
  const total = entries.reduce((n, e) => n + e.tickets, 0);
  if (!total) return null;
  let n = Math.floor(rand * total);
  for (const e of entries) { if (n < e.tickets) return e; n -= e.tickets; }
  return null;
};

// ---------- prizes ----------
// ---------- prize vault ----------
export interface Vault { week: number; entries: number; target: number; pct: number; open: boolean; over: boolean; hint: string | null }
/** Entries counted toward a week's vault: everyone's, up to a few per walker per day. */
export const vaultFor = (s: Snapshot, w: Week, today: string): Vault => {
  const perDay: Record<string, number> = {};
  s.logs.forEach((l) => { if (l.date_logged >= w.start && l.date_logged <= w.end) { const k = `${l.user_id}:${l.date_logged}`; perDay[k] = (perDay[k] ?? 0) + 1; } });
  const entries = Object.values(perDay).reduce((n, x) => n + Math.min(x, VAULT.maxEntriesPerWalkerPerDay), 0);
  const walkerDays = s.users.reduce((n, u) => { const first = maxDate(u.joined_on, w.start); return n + (first <= w.end ? daysBetween(first, w.end) + 1 : 0); }, 0);
  const target = Math.max(1, Math.ceil(walkerDays * VAULT.entriesPerWalkerDay));
  const pct = Math.min(100, Math.floor((entries / target) * 100));
  return { week: w.week, entries, target, pct, open: entries >= target, over: today > w.end,
    hint: pct >= 50 ? WEEKLY_PRIZES.find((p) => p.week === w.week)?.hint ?? null : null };
};
export const LOCKED_PRIZE: Prize = { title: 'Locked in the vault', emoji: '🔐', description: 'Every entry anyone logs turns the dial. Fill it together to see what\'s inside.' };

// ---------- levels ----------
export const levelFor = (steps: number) => {
  const i = LEVELS.reduce((best, l, k) => (steps >= l.steps ? k : best), 0);
  const next = LEVELS[i + 1] ?? null;
  return { number: i + 1, ...LEVELS[i], next, pct: next ? Math.floor(((steps - LEVELS[i].steps) / (next.steps - LEVELS[i].steps)) * 100) : 100 };
};

export interface Prize { title: string; emoji: string; description: string; benefit?: string; tip?: string }
export const weeklyPrize = (week: number): Prize => {
  const p = WEEKLY_PRIZES.find((x) => x.week === week);
  return PRIZES_APPROVED && p ? p : { title: 'Mystery Prize', emoji: '🎁', description: 'Top secret for now. The big reveal is coming.' };
};
export const grandPrize = (): Prize =>
  PRIZES_APPROVED ? GRAND_PRIZE : { title: 'Mystery Grand Prize', emoji: '🏆', description: 'Top secret for now. The big reveal is coming.' };
