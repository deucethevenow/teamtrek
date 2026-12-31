import crypto from 'crypto';
import type { Pool } from 'pg';
import { CHALLENGE, WEEKS } from '../challenge.config';
import * as C from '../shared/challenge';
import type { Snapshot, UserRow } from '../shared/challenge';
import { claimPost, confirmPost, loadSnapshot, releasePost } from './db';
import * as P from './posts';
import type { SlackClient } from './slack';

export interface Deps { pool: Pool; slack: SlackClient; now: () => Date }
const rand = () => crypto.randomInt(0, 2 ** 40) / 2 ** 40;

/** Send a post at most once ever. If Slack fails, the claim is released so a retry can send it. */
export const postOnce = async ({ pool, slack }: Deps, key: string, build: () => P.Message, payload?: unknown) => {
  if (!(await claimPost(pool, key, payload))) return 'already-posted' as const;
  try {
    const m = build();
    if (await slack.post(m.text, m.blocks)) { await confirmPost(pool, key); return 'posted' as const; }
  } catch (err) { console.error(`Building "${key}" failed:`, err); }
  await releasePost(pool, key);
  return 'failed' as const;
};

/** Everything Slack should hear about after somebody logs (or edits) steps. */
export const afterLog = async (deps: Deps, user: UserRow, entry?: { steps: number; type: string; day: string }, day = entry?.day) => {
  const s = await loadSnapshot(deps.pool);
  const today = C.todayIn(deps.now());
  if (entry) { const m = P.logPost(s, user, entry.steps, entry.type, entry.day, today); await deps.slack.post(m.text, m.blocks); }
  if (day) {
    const w = C.weekFor(day);
    const drawn = (await deps.pool.query('SELECT 1 FROM draws WHERE week=$1 AND winner_user_id IS NOT NULL', [w.week])).rowCount;
    if (!drawn && C.vaultFor(s, w, today).open) await postOnce(deps, `vault:${w.week}`, () => P.vaultPost(s, w, user));
    if (!drawn && C.stepsFor(s, user.id, w.start, w.end) >= C.weekThreshold(w)) {
      await postOnce(deps, `raffle:${w.week}:${user.id}`, () => P.weeklyQualifiedPost(s, user, w));
    }
  }
  if (C.stepsFor(s, user.id) >= C.GRAND_PRIZE_STEPS) await postOnce(deps, `grand:${user.id}`, () => P.grandQualifiedPost(s, user));
  const share = C.sumSteps(C.challengeLogs(s)) / C.groupGoal(s.users);
  for (const pct of [50, 100] as const) {
    if (share >= pct / 100) await postOnce(deps, `milestone:${pct}`, () => P.milestonePost(s, pct, user, today), { user_id: user.id });
  }
};

/** Draw a week's raffle (week 0 = grand prize). Does nothing if it already has a winner. */
export const draw = async (pool: Pool, s: Snapshot, week: number, today: string, exclude: number[] = []) => {
  const entries = (week === 0
    ? C.grandQualifiers(s).map((user) => ({ user, tickets: 1 }))
    : C.raffleEntries(s, WEEKS.find((w) => w.week === week)!, today)
  ).filter((e) => e.tickets > 0 && !exclude.includes(e.user.id));
  const win = C.pickWinner(entries, rand());
  if (!win) return null;
  const tickets = entries.map((e) => ({ user_id: e.user.id, tickets: e.tickets }));
  const res = await pool.query(
    `UPDATE draws SET winner_user_id=$2, tickets=$3, drawn_at=now(), announced=FALSE
     WHERE week=$1 AND winner_user_id IS NULL`, [week, win.user.id, JSON.stringify(tickets)]);
  return res.rowCount ? win.user : null;
};

const toWinner = (s: Snapshot, row: any): P.Winner => {
  const tickets: { user_id: number; tickets: number }[] = row.tickets ?? [];
  return {
    week: row.week, user: s.users.find((u) => u.id === row.winner_user_id)!,
    people: tickets.length, totalTickets: tickets.reduce((a, t) => a + t.tickets, 0),
    tickets: tickets.find((t) => t.user_id === row.winner_user_id)?.tickets ?? 0,
  };
};
const weeklyWinners = async (pool: Pool, s: Snapshot, onlyNew: boolean) =>
  (await pool.query(`SELECT * FROM draws WHERE week > 0 AND winner_user_id IS NOT NULL ${onlyNew ? 'AND NOT announced' : ''} ORDER BY week`))
    .rows.map((r) => toWinner(s, r));

export type Job = 'morning' | 'evening' | 'finale';
export const JOBS: Job[] = ['morning', 'evening', 'finale'];

/**
 * Runs one scheduled post. Outside the challenge dates this does nothing, so
 * the schedule can be left on without spamming the channel afterwards.
 */
export const runJob = async (deps: Deps, job: Job, opts: { preview?: boolean; date?: string } = {}) => {
  const { pool } = deps;
  const today = (opts.preview && opts.date) || C.todayIn(deps.now());
  const { start, end } = CHALLENGE;
  const lastLogDay = C.addDays(end, 1), finaleDay = C.addDays(end, 2);
  const s = await loadSnapshot(pool);
  let build: (() => P.Message) | null = null;
  let afterPost = async () => {};

  if (job === 'morning' && today === start) build = () => P.kickoffPost(s, today);
  else if (job === 'morning' && today > start && today <= lastLogDay) {
    if (!opts.preview) for (const w of WEEKS) if (w.end < today) await draw(pool, s, w.week, today);
    const winners = await weeklyWinners(pool, s, true);
    build = () => P.morningPost(s, today, winners);
    afterPost = async () => { await pool.query('UPDATE draws SET announced=TRUE WHERE week = ANY($1)', [winners.map((w) => w.week)]); };
  } else if (job === 'evening' && today >= start && today <= end) build = () => P.eveningPost(s, today);
  else if (job === 'evening' && today === lastLogDay) build = () => P.countdownPost(s);
  else if (job === 'finale' && today >= finaleDay && today <= C.addDays(finaleDay, 7)) {
    if (!opts.preview) await draw(pool, s, 0, today);
    const row = (await pool.query('SELECT winner_user_id FROM draws WHERE week=0')).rows[0];
    const winner = s.users.find((u) => u.id === row?.winner_user_id) ?? null;
    const weekly = await weeklyWinners(pool, s, false);
    build = () => P.finalePost(s, winner, weekly);
    afterPost = async () => { await pool.query('UPDATE draws SET announced=TRUE WHERE week=0'); };
  }

  if (!build) return { job, date: today, status: 'nothing-scheduled' as const };
  if (opts.preview) return { job, date: today, status: 'preview' as const, message: build() };
  const status = await postOnce(deps, job === 'finale' ? 'finale' : `${job}:${today}`, build);
  if (status === 'posted') await afterPost();
  return { job, date: today, status };
};
