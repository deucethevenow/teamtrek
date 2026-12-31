/** Builds every Slack message. No database or network here, so each one is easy to test. */
import { CHALLENGE, WEEKS } from '../challenge.config';
import * as C from '../shared/challenge';
import type { Snapshot, UserRow, Week } from '../shared/challenge';
import { Block, esc } from './slack';

export interface Message { text: string; blocks: Block[] }
export interface Winner { week: number; user: UserRow; people: number; tickets: number; totalTickets: number }

const APP_URL = () => process.env.APP_URL || 'http://localhost:3000';
const n = (x: number) => Math.round(x).toLocaleString('en-US');
const at = (u: UserRow) => (u.slack_user_id ? `<@${u.slack_user_id}>` : `*${esc(u.username)}*`);
const plural = (x: number, word: string, many = `${word}s`) => `${n(x)} ${x === 1 ? word : many}`;
const list = (xs: string[]) => xs.join(', ');
const pick = <T,>(xs: T[]): T => xs[Math.floor(Math.random() * xs.length)];
const bar = (pct: number, size: number) => {
  const f = Math.max(0, Math.min(size, Math.floor((pct / 100) * size)));
  return '▓'.repeat(f) + '░'.repeat(size - f);
};
const medal = (i: number) => ['🥇', '🥈', '🥉'][i] ?? `${i + 1}.`;
const miles = (s: number) => s / 2222;
const cals = (s: number) => s * 0.05;

const header = (text: string): Block => ({ type: 'header', text: { type: 'plain_text', text, emoji: true } });
const md = (text: string): Block => ({ type: 'section', text: { type: 'mrkdwn', text } });
const small = (text: string): Block => ({ type: 'context', elements: [{ type: 'mrkdwn', text }] });
const line: Block = { type: 'divider' };
const link = (label: string) => `<${APP_URL()}|${label}>`;

const ONE_LINERS = [
  'Your legs called. They want a medal. 🏅',
  "You didn't just hit the goal, you Usain Bolt'd it. 🏃‍♂️💨",
  'Scientists are baffled. Your step counter might need therapy.',
  'Your couch is filing a missing persons report. 🛋️😢',
  'Breaking news: local hero makes fitness look suspiciously easy.',
  'The ground beneath you is honored by your footsteps. 🌍',
  'Somewhere, a treadmill is weeping with pride. 😭',
  "Even your Fitbit is impressed, and it's seen things. 🤯",
];
const FUN_FACTS = [
  '🧠 A Stanford study found people came up with more creative ideas while walking than sitting. Take that brainstorm outside.',
  '📞 Got a call with no screen share? That is a walk with extra steps. Literally.',
  '🍕 10,000 steps burns very roughly 500 calories, or about two slices of pizza. We are not saying anything. Just math.',
  '🚶 A brisk ten-minute walk is about 1,000 steps. You have ten minutes.',
  '🪜 Stairs count. So does pacing dramatically during a tough email.',
  '🐕 Dogs believe every walk is the best walk of all time. Be the dog.',
  '🌎 10,000 steps a day for a year is over 1,600 miles.',
];

const funStat = (steps: number) => pick([
  `📏 That's *${miles(steps).toFixed(1)} miles*, enough to outrun most of your problems`,
  `🔥 *${n(cals(steps))} calories*, or ${(cals(steps) / 550).toFixed(1)} burgers. Math checks out. 🍔`,
  `⏱️ About *${n(steps / 100)} minutes* of walking. Netflix who?`,
  `🐘 You walked the length of *${n((steps * 0.75) / 6)} elephants*. They're impressed.`,
]);

const twistBlock = (day: string): Block[] => {
  const t = C.twistFor(day);
  return t ? [line, md(`*🌀 TODAY'S TWIST: ${t.icon} ${t.label}*\n${t.description}\n_Complete it for a bonus raffle ticket this week._`)] : [];
};

const squadBlock = (s: Snapshot, day: string, dayLabel: string, today: string): Block[] => {
  const [lead, ...rest] = C.overallSquads(s, today);
  const chase = rest[0];
  if (!lead || !chase) return [];
  const [dayWin, daySecond] = C.squadScores(s, day, day);
  const dayText = dayWin.steps === 0 ? '_Nothing logged yet_'
    : daySecond && dayWin.avg === daySecond.avg ? 'Dead even!'
    : `${dayWin.team.icon} ${dayWin.team.name} (${n(dayWin.avg)} per walker)`;
  const gap = lead.avg - chase.avg;
  const overall = gap === 0 ? '🤝 All tied up. Somebody break it!'
    : `${lead.team.icon} *${lead.team.name}* leads by *${n(gap)}* steps per walker per day\n${chase.team.icon} *${chase.team.name}*, time to close the gap! 🏃`;
  return [line, md(`*⚔️ SQUAD BATTLE*\n*${dayLabel}:* ${dayText}\n*Overall:* ${overall}`),
    small([lead, chase].map((x) => `${x.team.icon} ${x.team.name}: *${n(x.avg)}* avg/day (${n(x.steps)} total)`).join('  |  '))];
};

const raffleBlock = (s: Snapshot, today: string): Block[] => {
  const w = C.weekFor(today);
  const v = C.vaultFor(s, w, today);
  const p = v.open ? C.weeklyPrize(w.week) : C.LOCKED_PRIZE;
  const goal = C.weekThreshold(w);
  const entries = C.raffleEntries(s, w, today);
  const inIt = entries.filter((e) => e.qualified);
  const close = entries.filter((e) => !e.qualified && e.steps > 0).slice(0, 5);
  const days = C.daysBetween(today, w.end) + 1;
  const out: Block[] = [line, md(
    (v.open ? `*🎁 WEEK ${w.week} PRIZE: ${p.emoji} ${p.title}*${p.benefit ? `\n_${p.benefit}_` : ''}\n`
      : `*🔐 WEEK ${w.week} PRIZE VAULT*\n\`${bar(v.pct, 15)}\` *${v.entries} of ${v.target}* entries to crack it open${v.hint ? `\n🕵️ *Hint:* _${v.hint}_` : ''}\n`) +
    `🎯 *${n(goal)}* steps by ${C.prettyDate(w.end)} to qualify  |  ⏰ *${days === 1 ? 'Last day!' : `${days} days left`}*`)];
  out.push(md(inIt.length
    ? `✅ *In the raffle:* ${list(inIt.map((e) => `${e.user.avatar_emoji} ${esc(e.user.username)} (${plural(e.tickets, 'ticket')})`))}`
    : '✅ *In the raffle:* nobody yet. First one in gets bragging rights.'));
  if (close.length) out.push(md('*🏃 Race to qualify*\n' + close.map((e) => {
    const pct = Math.floor((e.steps / goal) * 100);
    return `${e.user.avatar_emoji} ${esc(e.user.username)}: \`${bar(pct, 10)}\` ${pct}% (${n(goal - e.steps)} to go)`;
  }).join('\n')));
  if (p.tip) out.push(small(`💡 *Health tip:* ${p.tip}`));
  return out;
};

const progressBlock = (s: Snapshot): Block => {
  const total = C.sumSteps(C.challengeLogs(s)), goal = C.groupGoal(s.users);
  const pct = goal ? Math.floor((total / goal) * 100) : 0;
  return md(`*🌍 ${CHALLENGE.monthLabel} progress: ${pct}%*\n\`${bar(pct, 20)}\`\n*${n(total)}* of ${n(goal)} steps together`);
};

// ---------------------------------------------------------------- one-off posts
export const logPost = (s: Snapshot, user: UserRow, steps: number, type: string, day: string, today: string): Message => {
  const team = s.teams.find((t) => t.id === user.team_id);
  const daily = C.stepsFor(s, user.id, day, day);
  const shout = daily >= 15000 ? ' 🔥 *BEAST MODE!*' : daily >= 10000 ? ' 🎯 *10K Club!*' : daily >= C.DAILY_GOAL ? ' ✅ *Daily goal crushed!*' : '';
  const when = day === today ? 'just logged' : `logged for ${C.prettyDate(day)}`;
  const total = C.stepsFor(s, user.id), level = C.levelFor(total);
  const up = level.number > C.levelFor(total - steps).number ? `\n${level.emoji} *LEVEL UP!* Now a *${level.name}* (level ${level.number})` : '';
  const text = `${user.username} ${when} ${n(steps)} steps`;
  return {
    text,
    blocks: [
      md(`${C.isBonus(type) ? '🌟' : '👟'} *${esc(user.username)}* ${team?.icon ?? ''} ${when} *${n(steps)} steps*!${shout}${up}`),
      small(`📅 ${day === today ? 'Today' : 'That day'}: *${n(daily)}*  |  📊 ${CHALLENGE.monthLabel}: *${n(C.stepsFor(s, user.id))}*  |  ${esc(type)}`),
    ],
  };
};

export const joinPost = (s: Snapshot, user: UserRow): Message => {
  const team = s.teams.find((t) => t.id === user.team_id)!;
  return {
    text: `${user.username} joined the step challenge!`,
    blocks: [md(`🎉 *New challenger!* ${user.avatar_emoji} ${at(user)} just joined ${team.icon} *${team.name}*`),
      small('Want in? Type `/logsteps join`')],
  };
};

export const weeklyQualifiedPost = (s: Snapshot, user: UserRow, w: Week): Message => {
  const p = C.weeklyPrize(w.week), steps = C.stepsFor(s, user.id, w.start, w.end);
  const known = C.vaultFor(s, w, '').open;
  return {
    text: `${user.username} qualified for the week ${w.week} raffle!`,
    blocks: [
      md(`🎉 *RAFFLE ALERT!* ${user.avatar_emoji} *${esc(user.username)}* just qualified for the *Week ${w.week}* drawing!\n> _${pick(ONE_LINERS)}_`),
      small(`🎯 *${n(steps)} steps* this week  |  ${funStat(steps)}`),
      small(known ? `${p.emoji} In the running for: *${p.title}*` : '🔐 In the running for: *whatever is in that vault*'),
    ],
  };
};

export const vaultPost = (s: Snapshot, w: Week, by: UserRow): Message => {
  const p = C.weeklyPrize(w.week), v = C.vaultFor(s, w, '');
  return {
    text: `The week ${w.week} vault is OPEN: ${p.title}!`,
    blocks: [header(`🔓 THE WEEK ${w.week} VAULT IS OPEN! 🔓`),
      md(`*Click. Click. CLUNK.* ${v.entries} entries did it, and ${at(by)} turned the final dial!\n\nInside: *${p.emoji} ${p.title}*\n_${p.description}_`),
      small(`🎯 Reach *${n(C.weekThreshold(w))}* steps by ${C.prettyDate(w.end)} to be in the drawing. Daily Twists add tickets.`)],
  };
};

export const grandQualifiedPost = (s: Snapshot, user: UserRow): Message => {
  const steps = C.stepsFor(s, user.id);
  return {
    text: `${user.username} qualified for the grand prize!`,
    blocks: [
      md(`🏆✨ *GRAND PRIZE QUALIFIER!* ✨🏆\n${user.avatar_emoji} *${esc(user.username)}* is officially in the *GRAND PRIZE* drawing!\n> _${pick(ONE_LINERS)}_`),
      small(`🚶 *${n(steps)} steps* in ${CHALLENGE.monthLabel}  |  ${funStat(steps)}`),
    ],
  };
};

export const milestonePost = (s: Snapshot, pct: 50 | 100, by: UserRow, today: string): Message => {
  const total = C.sumSteps(C.challengeLogs(s)), goal = C.groupGoal(s.users);
  const legends = C.ranking(s).slice(0, 5).map((r, i) => `${medal(i)} ${at(r.user)} ${r.team?.icon ?? ''} *${n(r.steps)}*`).join('\n');
  if (pct === 100) return {
    text: `We hit 100% of our group goal!`,
    blocks: [header('🎆 100%! WE DID THE WHOLE THING! 🎆'),
      md(`*${n(total)} steps.* The full ${CHALLENGE.monthLabel} goal. ${at(by)} pushed us over the line!\n\nEverything from here is a victory lap. 🏁`),
      line, md(`*👑 WALKING LEGENDS*\n${legends}`)],
  };
  const elapsed = Math.max(1, C.dayNumber(C.minDate(today, CHALLENGE.end)));
  const ahead = Math.round((total - (goal / C.TOTAL_DAYS) * elapsed) / (goal / C.TOTAL_DAYS));
  const pace = ahead > 0 ? `🚀 *${plural(ahead, 'day')} ahead of schedule!*` : ahead < 0 ? `⚡ *${plural(-ahead, 'day')} behind schedule.* Pick up those feet!` : '📍 *Right on track!*';
  const g = C.grandPrize();
  return {
    text: `Halfway there! The grand prize is unlocked.`,
    blocks: [header('🎉 HALFWAY THERE! GRAND PRIZE UNLOCKED 🎉'),
      md(`We've walked *${n(total)} steps* together, *half* of our ${CHALLENGE.monthLabel} goal! ${at(by)} pushed us over the line.`),
      line, md(`🥁 *DRUMROLL PLEASE...*\n\n*${g.emoji} ${g.title}*\n${g.description}`),
      md(`*🎟️ How to enter:* reach *${n(C.GRAND_PRIZE_STEPS)}* steps in ${CHALLENGE.monthLabel} and you're in automatically.`),
      line, md(`*📊 Pace check:* ${pace}`), md(`*👑 WALKING LEGENDS (SO FAR)*\n${legends}`),
      small(`Only ${n(goal - total)} steps to go. LET'S GOOOOO! 🚀`)],
  };
};

const winnerBlocks = (w: Winner): Block[] => {
  const p = C.weeklyPrize(w.week);
  return [header(`🎉 WEEK ${w.week} PRIZE WINNER! 🎉`),
    md(`*Congratulations ${at(w.user)}!* ${w.user.avatar_emoji}\nYou've won the *${p.emoji} ${p.title}*!\n_${p.description}_`),
    small(`🎲 Drawn at random: ${plural(w.people, 'person', 'people')} qualified with ${plural(w.totalTickets, 'ticket')} in the hat (${w.user.username} had ${w.tickets}).`),
    line];
};
export const winnerPost = (w: Winner): Message => ({ text: `Week ${w.week} winner: ${w.user.username}!`, blocks: winnerBlocks(w) });

// ---------------------------------------------------------------- daily posts
export const kickoffPost = (s: Snapshot, today: string): Message => {
  const w = WEEKS[0];
  return {
    text: `The ${CHALLENGE.monthLabel} Step Challenge starts NOW!`,
    blocks: [header(`🏁 THE ${CHALLENGE.monthLabel.toUpperCase()} STEP CHALLENGE STARTS NOW! 🏁`),
      md(`Happy New Year! Same rules as last time: walk, log it, talk trash (nicely). *${n(C.DAILY_GOAL)} steps a day*, ${C.prettyDate(CHALLENGE.start)} to ${C.prettyDate(CHALLENGE.end)}.`),
      line, md('*⚔️ THE SQUADS*\n' + s.teams.map((t) => `${t.icon} *${t.name}*: ${list(s.users.filter((u) => u.team_id === t.id).map(at)) || '_open spots!_'}`).join('\n')),
      small('Squads are scored on *average steps per walker per day*, so uneven squads are fair.'),
      line, md(`*📲 HOW TO LOG*\n\`/logsteps 8500\` log today's steps\n\`/logsteps 3000 Running\` log a run\n\`/logsteps stretch\` log a bonus activity\n\`/logsteps help\` see everything\nForgot a day? ${link('Use the app')} to log past dates.`),
      line, md(`*🎁 PRIZES*\n• *🔐 NEW, the Prize Vault:* each week's prize is locked away. Every entry anyone logs turns the dial. Crack week 1 with *${C.vaultFor(s, w, today).target} entries*.\n• *Weekly raffle:* reach the weekly number (${n(C.weekThreshold(w))} for week 1, through ${C.prettyDate(w.end)}) and you're in.\n• *Grand prize:* reach ${n(C.GRAND_PRIZE_STEPS)} for the month. It stays secret until we hit 50% of our group goal.\n• *🌀 NEW, the Daily Twist:* a mini-challenge every morning. Complete it for a bonus raffle ticket.`),
      ...twistBlock(today), line,
      md('*👋 Not in yet?* Type `/logsteps join` and you\'ll land on the squad that needs you.')],
  };
};

export const morningPost = (s: Snapshot, today: string, winners: Winner[]): Message => {
  const y = C.addDays(today, -1);
  const board = C.ranking(s, y, y);
  const over = today > CHALLENGE.end;
  const blocks: Block[] = winners.flatMap(winnerBlocks);
  let text = winners.length ? `Week ${winners.map((w) => w.week).join(' & ')} winner: ${winners.map((w) => w.user.username).join(' & ')}! ` : '';

  if (!board.length) {
    const already = C.sumSteps(s.logs.filter((l) => l.date_logged === today));
    blocks.push(header('☀️ Good Morning, Recess Walkers!'),
      md(`Nobody logged steps for ${C.prettyDate(y)}. ${already ? `But we already have *${n(already)}* today! 🚀` : over ? '' : 'Fresh start today! 💪'}\nForgot to log? ${link('Add it now')}, it still counts.`));
    text += 'Good morning! Nobody logged steps yesterday.';
  } else {
    const crowns = C.crownsFor(s, y);
    const names = crowns.map((c) => c.user.username).join(' & ');
    const crownText = crowns.map((c) => {
      const wins = C.crownCount(s, c.user.id, today);
      const prev = C.crownsFor(s, C.addDays(y, -1)).some((p) => p.user.id === c.user.id);
      const note = wins === 1 ? '🎉 First crown earned!' : prev ? `🔥 Back-to-back! That's ${wins} crowns.` : `👑 ${wins}-time champion!`;
      return `👑 ${at(c.user)} ${c.team?.icon ?? ''} *${n(c.steps)} steps*\n${note}`;
    }).join('\n');
    const hit = board.filter((r) => r.steps >= C.DAILY_GOAL).length;
    blocks.push(header("🌅 Yesterday's Champion!"), small(`Results from *${C.prettyDate(y)}*`),
      md(crownText), line,
      md('*📊 LEADERBOARD*\n' + board.slice(0, 10).map((r, i) => `${medal(i)} ${esc(r.user.username)} ${r.team?.icon ?? ''} *${n(r.steps)}*`).join('\n')),
      small(`📈 *${n(C.sumSteps(s.logs.filter((l) => l.date_logged === y)))}* steps together  |  🎯 *${hit} of ${s.users.length}* hit ${n(C.DAILY_GOAL)}`));
    const t = C.twistFor(y);
    if (t) {
      const done = C.twistWinners(s, y).map((id) => s.users.find((u) => u.id === id)!.username);
      blocks.push(md(`*🌀 Yesterday's twist (${t.icon} ${t.label}):* ${done.length ? `${esc(list(done))} earned a bonus ticket! 🎟️` : 'nobody got it. The twist wins this round. 😈'}`));
    }
    text += `Yesterday's champion: ${names} with ${n(crowns[0].steps)} steps`;
  }

  blocks.push(...squadBlock(s, y, 'Yesterday', y));
  if (over) {
    blocks.push(line, md(`*🏁 That's a wrap on walking!* You have until midnight tonight to log any missing ${CHALLENGE.monthLabel} steps. The grand prize is drawn *tomorrow at 2 PM MT*.\n${link('Log missing steps')}`));
  } else {
    blocks.push(...twistBlock(today), ...raffleBlock(s, today), line,
      md(`🎯 *Who's taking today's crown?*  \`/logsteps 8500\` or ${link('open the app')}`));
  }
  return { text, blocks };
};

export const eveningPost = (s: Snapshot, today: string): Message => {
  const board = C.ranking(s, today, today);
  const total = board.reduce((x, r) => x + r.steps, 0);
  const missing = s.users.filter((u) => !board.some((r) => r.user.id === u.id));
  const hit = board.filter((r) => r.steps >= C.DAILY_GOAL).length;
  const t = C.twistFor(today);
  const done = C.twistWinners(s, today).map((id) => s.users.find((u) => u.id === id)!.username);
  const blocks: Block[] = [header('⚡ Afternoon Push! Still Time to Win!'),
    small("_It's 5 PM. You've got until midnight to claim today's crown._"),
    md(board.length
      ? '*🏃 TODAY\'S LEADERBOARD*\n' + board.slice(0, 5).map((r, i) => `${medal(i)} ${esc(r.user.username)} ${r.team?.icon ?? ''} *${n(r.steps)}*`).join('\n')
      : "*🏃 TODAY'S LEADERBOARD*\n_Wide open! Nobody has logged yet, so any number takes the lead._")];
  if (board.length) {
    blocks.push(small(`*${n(total)}* steps  |  🚶 ${miles(total).toFixed(1)} miles  |  🔥 ${n(cals(total))} cal  |  🎯 ${plural(hit, 'person', 'people')} hit ${n(C.DAILY_GOAL)}`),
      md(`👑 *Holding the crown:* ${at(board[0].user)}. _Still time to steal it!_`));
  }
  if (missing.length) blocks.push(md('*🚨 YOUR SQUAD NEEDS YOU!*\n' + s.teams
    .map((team) => ({ team, who: missing.filter((u) => u.team_id === team.id) })).filter((x) => x.who.length)
    .map((x) => `${x.team.icon} ${list(x.who.map(at))}`).join('\n')));
  if (t) blocks.push(line, md(`*🌀 TWIST CHECK: ${t.icon} ${t.label}*\n${t.description}\n${
    t.kind === 'closest' ? (done.length ? `Closest so far: *${esc(list(done))}*. Can you beat it?` : 'Nobody is on the board yet!')
      : done.length ? `✅ Done: *${esc(list(done))}*` : 'Nobody has it yet. Be first!'}`));
  blocks.push(...squadBlock(s, today, 'Today', today), ...raffleBlock(s, today), line, progressBlock(s),
    small(pick(FUN_FACTS)), md(`🎯 *Haven't logged yet?*  \`/logsteps 8500\` or ${link('open the app')}`));
  return { text: board.length ? `Afternoon push! ${board[0].user.username} leads today with ${n(board[0].steps)}` : "Afternoon push! Today's crown is wide open", blocks };
};

export const countdownPost = (s: Snapshot): Message => {
  const total = C.sumSteps(C.challengeLogs(s)), goal = C.groupGoal(s.users), g = C.grandPrize();
  const q = C.grandQualifiers(s);
  return {
    text: 'Final hours! Grand prize drawing is tomorrow at 2 PM MT',
    blocks: [header('⏰ FINAL HOURS: Grand Prize Drawing TOMORROW! ⏰'),
      md(`*The ${CHALLENGE.monthLabel} Step Challenge is almost over!*\n📅 *Drawing:* tomorrow at 2:00 PM MT\n⏳ *Deadline to log:* tonight at 11:59 PM MT`),
      line, md(`*${g.emoji} ${g.title}*\n_${g.description}_`),
      md(`*🎟️ IN THE DRAWING (${q.length})*\n${q.map((u) => `${u.avatar_emoji} ${at(u)}`).join('  ') || '_Nobody yet!_'}\n_Reach ${n(C.GRAND_PRIZE_STEPS)} steps to qualify._`),
      line, md('*📊 LEADERBOARD*\n' + (C.ranking(s).slice(0, 5).map((r, i) => `${medal(i)} ${esc(r.user.username)} *${n(r.steps)}*`).join('\n') || '_No steps yet_')),
      md(`*🌍 TOGETHER:* ${n(total)} steps, ${n(miles(total))} miles, *${goal ? Math.floor((total / goal) * 100) : 0}%* of our goal`),
      line, md(`*⚠️ Missing any ${CHALLENGE.monthLabel} steps?* Add them in ${link('the app')} before midnight.`)],
  };
};

export const finalePost = (s: Snapshot, winner: UserRow | null, weekly: Winner[]): Message => {
  const total = C.sumSteps(C.challengeLogs(s)), goal = C.groupGoal(s.users), g = C.grandPrize();
  const board = C.ranking(s), logs = C.challengeLogs(s), after = C.addDays(CHALLENGE.end, 1);
  const q = C.grandQualifiers(s);
  const best = <T,>(score: (u: UserRow) => number, show: (u: UserRow, x: number) => T) => {
    const r = s.users.map((u) => ({ u, x: score(u) })).sort((a, b) => b.x - a.x)[0];
    return r && r.x > 0 ? show(r.u, r.x) : null;
  };
  const days = Array.from({ length: C.TOTAL_DAYS }, (_, i) => C.addDays(CHALLENGE.start, i));
  const bestDay = (u: UserRow) => Math.max(...days.map((d) => C.stepsFor(s, u.id, d, d)));
  const twistCount: Record<number, number> = {};
  days.forEach((d) => C.twistWinners(s, d).forEach((id) => { twistCount[id] = (twistCount[id] ?? 0) + 1; }));
  const awards = [
    best((u) => C.stepsFor(s, u.id), (u, x) => `👑 *Step Champion:* ${at(u)} with *${n(x)}* steps. Basically carried this challenge on their back. And their legs. Mostly their legs.`),
    best((u) => C.crownCount(s, u.id, after), (u, x) => `🏆 *Crown Collector:* ${at(u)} with *${plural(x, 'daily win')}*. We considered renaming the app after them. Legal said no.`),
    best(bestDay, (u, x) => `⚡ *Single Day Legend:* ${at(u)} with *${n(x)}* steps in one day. Running from something? Running TO something? We need answers.`),
    best((u) => C.longestLogStreak(s, u.id), (u, x) => `🔥 *Mx. Consistency:* ${at(u)}, *${plural(x, 'day')}* in a row.`),
    best((u) => twistCount[u.id] ?? 0, (u, x) => `🌀 *Twist Master:* ${at(u)} completed *${plural(x, 'daily twist')}*.`),
    best((u) => C.sumSteps(logs.filter((l) => l.user_id === u.id && C.isBonus(l.activity_type))), (u, x) => `🧘 *Wellness Warrior:* ${at(u)} with *${n(x)}* bonus steps.`),
  ].filter((x): x is string => !!x);
  const [champ, second] = C.overallSquads(s, after);
  return {
    text: winner ? `The grand prize winner is ${winner.username}!` : `The ${CHALLENGE.monthLabel} Step Challenge finale`,
    blocks: [header(`🏆 THE ${CHALLENGE.monthLabel.toUpperCase()} STEP CHALLENGE: THE FINALE 🏆`),
      md("_*[Dramatic orchestral music plays]*_\nLadies, gentlemen and everyone else: we didn't just walk. We *STRUTTED*. We *POWER-WALKED*. Some of us even _jazz-walked_ (you know who you are)."),
      line, md(`*📊 BY THE NUMBERS* _(please read in Morgan Freeman's voice)_\n👣 *${n(total)}* total steps, *${goal ? Math.floor((total / goal) * 100) : 0}%* of our goal\n🌍 *${n(miles(total))}* miles\n🔥 *${n(cals(total))}* calories, or *${n(cals(total) / 285)}* slices of pizza. Not that anyone's tracking. 👀\n📝 *${n(logs.length)}* entries logged`),
      line, md('🎰 *AND NOW... THE MOMENT YOU\'VE BEEN WAITING FOR...*\n_*[Drumroll that lasts uncomfortably long]*_\n_*[Someone in the back yells "JUST TELL US ALREADY"]*_'),
      winner
        ? md(`🎊 *THE GRAND PRIZE WINNER IS... ${at(winner)}!* ${winner.avatar_emoji} 🎊\n\nYou've won: *${g.emoji} ${g.title}*\n_${g.description}_`)
        : q.length ? md('_(Preview: the winner is drawn live at 2 PM MT)_')
        : md(`Nobody reached ${n(C.GRAND_PRIZE_STEPS)} steps, so the grand prize lives to fight another day.`),
      ...(winner ? [small(`🎲 Drawn at random from *${q.length}* legends who each walked ${n(C.GRAND_PRIZE_STEPS)}+ steps.`)] : []),
      ...(awards.length ? [line, md(`*🏅 THE AWARDS CEREMONY*\n${awards.join('\n')}`)] : []),
      ...(champ && champ.steps > 0 ? [line, md(second && second.avg === champ.avg ? '🤝 *SQUAD CHAMPION:* an actual tie. Rematch!' :
        `🥇 *SQUAD CHAMPION: ${champ.team.icon} ${champ.team.name}* with *${n(champ.avg)}* steps per walker per day!${second ? `\n${second.team.icon} ${second.team.name} put up a valiant fight with ${n(second.avg)}.` : ''}`)] : []),
      ...(weekly.length ? [line, md('*🎁 WEEKLY WINNERS*\n' + weekly.map((w) => { const p = C.weeklyPrize(w.week); return `• Week ${w.week}: ${at(w.user)} → ${p.emoji} ${p.title}`; }).join('\n'))] : []),
      ...(board.length ? [line, md('*🏆 FINAL LEADERBOARD*\n' + board.slice(0, 15).map((r, i) => `${medal(i)} ${at(r.user)} *${n(r.steps)}*`).join('\n'))] : []),
      line, md("*🎁 THANK YOU.* Whether you walked 5,000 steps or 400,000, *you showed up*. That's what this was really about.\n\nWell, that and the prizes. Let's be honest."),
      small('_The Recess Step Challenge Team (powered by questionable step counting and pure vibes)_')],
  };
};
