import { CHALLENGE } from './challenge.config';
import * as C from './shared/challenge';

/** Display helpers for the website. Dates, people, prizes and goals live in challenge.config.ts */
export const STEPS_PER_MILE = 2222;
export const STEPS_PER_MINUTE = 100;
export const STEPS_PER_CALORIE = 20;
export const n = (x: number) => Math.round(x).toLocaleString('en-US');

/** Badges are worked out from the logs, so they can never get out of step with them. */
export const badgesFor = (s: C.Snapshot, id: number, today: string) => {
  const logs = C.challengeLogs(s).filter((l) => l.user_id === id);
  const days: Record<string, number> = {};
  logs.forEach((l) => { days[l.date_logged] = (days[l.date_logged] ?? 0) + l.step_count; });
  const totals = Object.values(days);
  let twists = 0, run = 0, best = 0;
  for (let d = CHALLENGE.start; d <= C.minDate(today, CHALLENGE.end); d = C.addDays(d, 1)) {
    if (C.twistWinners(s, d).includes(id)) twists++;
    run = (days[d] ?? 0) >= C.DAILY_GOAL ? run + 1 : 0; best = Math.max(best, run);
  }
  const crowns = C.crownCount(s, id, today);
  const bonuses = new Set(logs.filter((l) => C.isBonus(l.activity_type)).map((l) => l.activity_type)).size;
  return [
    { icon: '👣', name: 'First Steps', how: 'Log anything', got: logs.length > 0 },
    { icon: '🔥', name: 'On Fire', how: '3 goal days in a row', got: best >= 3 },
    { icon: '🌋', name: 'Unstoppable', how: '7 goal days in a row', got: best >= 7 },
    { icon: '🔟', name: '10K Club', how: '10,000 in a day', got: totals.some((x) => x >= 10000) },
    { icon: '🚀', name: 'Beast Mode', how: '15,000 in a day', got: totals.some((x) => x >= 15000) },
    { icon: '👑', name: crowns > 1 ? `Champion x${crowns}` : 'Champion', how: 'Top walker of a day', got: crowns > 0 },
    { icon: '🌀', name: 'Twister', how: 'Complete 3 Daily Twists', got: twists >= 3 },
    { icon: '🧘', name: 'Well Rounded', how: '4 different bonuses', got: bonuses >= 4 },
    { icon: '🎉', name: 'Weekend Warrior', how: 'Log on a weekend', got: Object.keys(days).some((d) => [0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay())) },
    { icon: '🏆', name: 'Contender', how: `${n(C.GRAND_PRIZE_STEPS)} steps`, got: C.stepsFor(s, id) >= C.GRAND_PRIZE_STEPS },
  ];
};
export const funFact = (steps: number) => {
  const miles = steps / STEPS_PER_MILE;
  if (miles >= 900) return 'Farther than walking from San Francisco to Seattle.';
  if (miles >= 450) return 'Farther than walking from Boston to Washington, DC.';
  if (miles >= 95) return 'Farther than walking from New York to Philadelphia.';
  if (miles >= 26.2) return 'That is more than a full marathon.';
  if (miles >= 13.1) return 'That is more than a half marathon.';
  return 'Every legend starts with a lap around the kitchen.';
};
