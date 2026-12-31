import { describe, expect, it } from 'vitest';
import { CHALLENGE, ROSTER, SQUADS, TWISTS, WEEKS } from '../challenge.config';
import * as C from '../shared/challenge';
import { parseSteps } from '../server/app';

const user = (id: number, team_id: number, joined_on = CHALLENGE.start) => ({ id, username: `U${id}`, slack_user_id: `S${id}`, team_id, avatar_emoji: '🙂', joined_on });
const snap = (logs: [number, string, number, string?][], users = [user(1, 1), user(2, 1), user(3, 2)]): C.Snapshot => ({
  teams: SQUADS, users, logs: logs.map(([user_id, date_logged, step_count, t], i) => ({ id: i, user_id, date_logged, step_count, activity_type: t ?? 'Walking' })),
});
const dayOf = (kind: string) => { // first day with that twist, after day 1
  for (let d = C.addDays(CHALLENGE.start, 1); d <= CHALLENGE.end; d = C.addDays(d, 1)) if (C.twistFor(d)!.kind === kind) return d;
  throw new Error(kind);
};

describe('config', () => {
  it('weeks cover every challenge day exactly once', () => {
    expect(WEEKS[0].start).toBe(CHALLENGE.start);
    expect(WEEKS.at(-1)!.end).toBe(CHALLENGE.end);
    WEEKS.slice(1).forEach((w, i) => expect(w.start).toBe(C.addDays(WEEKS[i].end, 1)));
  });
  it('roster is valid', () => {
    expect(new Set(ROSTER.map((r) => r.slack_user_id)).size).toBe(ROSTER.length);
    ROSTER.forEach((r) => { expect(SQUADS.some((s) => s.id === r.team_id)).toBe(true); expect(r.slack_user_id).toMatch(/^U[A-Z0-9]+$/); });
    expect(TWISTS[0].kind).not.toBe('beatYesterday');
  });
});
describe('dates', () => {
  it('uses Mountain Time, not UTC', () => {
    expect(C.todayIn(new Date('2027-01-01T06:59:00Z'))).toBe('2026-12-31');
    expect(C.todayIn(new Date('2027-01-01T07:00:00Z'))).toBe('2027-01-01');
  });
  it('assigns raffle weeks and thresholds', () => {
    expect(C.weekFor('2027-01-10').week).toBe(1);
    expect(C.weekFor('2027-01-11').week).toBe(2);
    expect(C.weekFor('2027-01-31').week).toBe(4);
    expect(WEEKS.map(C.weekThreshold)).toEqual([42000, 29400, 29400, 29400]);
    expect(C.GRAND_PRIZE_STEPS).toBe(151900);
  });
  it('rejects fake dates', () => { expect(C.isRealDate('2027-02-30')).toBe(false); expect(C.isRealDate('2027-01-09')).toBe(true); });
});
it('parses step counts people actually type', () => {
  expect(['8500', '8,500', '8.5k', '12K', '50,000'].map(parseSteps)).toEqual([8500, 8500, 8500, 12000, 50000]);
  expect(['8,50', 'abc', '-5', '8.5', '5000x', ''].map(parseSteps)).toEqual([null, null, null, null, null, null]);
});
describe('standings', () => {
  it('scores uneven squads by average', () => {
    const s = snap([[1, '2027-01-01', 8000], [2, '2027-01-01', 8000], [3, '2027-01-01', 9000]]);
    const [first] = C.squadScores(s, '2027-01-01', '2027-01-01');
    expect(first.team.id).toBe(2); // 9,000 avg beats 8,000 avg even though 16,000 total is higher
  });
  it('does not punish a squad for a late joiner', () => {
    const s = snap([[1, '2027-01-01', 7000], [1, '2027-01-02', 7000], [2, '2027-01-02', 7000]], [user(1, 1), user(2, 1, '2027-01-02'), user(3, 2)]);
    expect(C.squadScores(s, '2027-01-01', '2027-01-02')[0].avg).toBe(7000);
  });
  it('shares the crown on ties and recounts after late entries', () => {
    const s = snap([[1, '2027-01-01', 9000], [2, '2027-01-01', 9000]]);
    expect(C.crownCount(s, 1, '2027-01-02')).toBe(1);
    expect(C.crownCount(s, 1, '2027-01-01')).toBe(0); // day isn't over
    s.logs.push({ id: 9, user_id: 3, date_logged: '2027-01-01', step_count: 9500, activity_type: 'Walking' });
    expect(C.crownCount(s, 1, '2027-01-02')).toBe(0);
  });
  it('counts goal streaks without breaking on an unfinished today', () => {
    const s = snap([[1, '2027-01-01', 7000], [1, '2027-01-02', 7000], [1, '2027-01-03', 10]]);
    expect(C.goalStreak(s, 1, '2027-01-03')).toBe(2);
  });
});
describe('daily twist', () => {
  it('beatYesterday needs a logged yesterday', () => {
    const d = dayOf('beatYesterday'), y = C.addDays(d, -1);
    expect(C.twistWinners(snap([[1, y, 5000], [1, d, 9000], [2, d, 9000]]), d)).toEqual([1]);
  });
  it('squad is all or nothing', () => {
    const d = dayOf('squad');
    expect(C.twistWinners(snap([[1, d, 3000], [3, d, 3000]]), d)).toEqual([3]);
    expect(C.twistWinners(snap([[1, d, 3000], [2, d, 3000]]), d)).toEqual([1, 2]);
  });
  it('closest without going over', () => {
    const d = dayOf('closest');
    expect(C.twistWinners(snap([[1, d, 8889], [2, d, 8000], [3, d, 8500]]), d)).toEqual([3]);
    expect(C.twistWinners(snap([]), d)).toEqual([]);
  });
  it('bonus and combo', () => {
    const b = dayOf('bonus'), c = dayOf('combo');
    expect(C.twistWinners(snap([[1, b, 750, C.twistFor(b)!.activity], [2, b, 9000]]), b)).toEqual([1]);
    expect(C.twistWinners(snap([[1, c, 5000], [2, c, 5000], [2, c, 300, 'Bonus: Hydration']]), c)).toEqual([2]);
  });
});
describe('raffle', () => {
  it('twist tickets only count once you qualify', () => {
    const s = snap([[1, '2027-01-01', 42000], [2, '2027-01-01', 7000]]);
    const e = C.raffleEntries(s, WEEKS[0], '2027-01-11');
    expect(e.find((x) => x.user.id === 1)).toMatchObject({ qualified: true, twists: 1, tickets: 2 });
    expect(e.find((x) => x.user.id === 2)).toMatchObject({ qualified: false, twists: 1, tickets: 0 });
  });
  it('odds follow tickets', () => {
    const e = [{ id: 'a', tickets: 1 }, { id: 'b', tickets: 0 }, { id: 'c', tickets: 3 }];
    expect([0, 0.24, 0.25, 0.999].map((r) => C.pickWinner(e, r)!.id)).toEqual(['a', 'a', 'c', 'c']);
    expect(C.pickWinner([], 0.5)).toBeNull();
  });
});

describe('prize vault', () => {
  const w = WEEKS[1]; // 3 walkers x 7 days x 0.6 = 12.6 -> 13
  const fill = (n: number): [number, string, number][] => Array.from({ length: n }, (_, i) => [1 + (i % 3), C.addDays(w.start, Math.floor(i / 3)), 100]);
  it('opens at the entry target, not before', () => {
    expect(C.vaultFor(snap(fill(12)), w, w.start)).toMatchObject({ entries: 12, target: 13, open: false, pct: 92 });
    expect(C.vaultFor(snap(fill(13)), w, w.start)).toMatchObject({ open: true, pct: 100 });
  });
  it('gives a hint at halfway', () => {
    expect(C.vaultFor(snap(fill(6)), w, w.start).hint).toBeNull();
    expect(C.vaultFor(snap(fill(7)), w, w.start).hint).toBeTruthy();
  });
  it('cannot be opened by one person spamming entries', () => {
    expect(C.vaultFor(snap(Array.from({ length: 50 }, () => [1, w.start, 1] as [number, string, number])), w, w.start).entries).toBe(3);
  });
  it('ignores other weeks', () => expect(C.vaultFor(snap([[1, WEEKS[0].start, 100]]), w, w.start).entries).toBe(0));
});
it('levels climb at the right steps', () => {
  expect([0, 9999, 10000, 151900, 500000].map((s) => C.levelFor(s).number)).toEqual([1, 1, 2, 7, 8]);
  expect(C.levelFor(5000).pct).toBe(50);
  expect(C.levelFor(500000).next).toBeNull();
});
