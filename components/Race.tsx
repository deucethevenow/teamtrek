import React, { useState } from 'react';
import { CHALLENGE, JOURNEY } from '../challenge.config';
import * as C from '../shared/challenge';
import { n, STEPS_PER_MILE } from '../constants';
import { Game } from '../services/dataService';
import { User } from '../types';
import { Bar } from './ui';

const TINT = ['bg-sky', 'bg-gold', 'bg-track'];
const Race: React.FC<{ user: User; game: Game }> = ({ user, game }) => {
  const [range, setRange] = useState<'today' | 'week' | 'month'>('month');
  const { today, week } = game;
  const squads = C.overallSquads(game, today), top = Math.max(C.DAILY_GOAL, ...squads.map((s) => s.avg));
  const gap = squads.length > 1 ? squads[0].avg - squads[1].avg : 0;
  const total = C.sumSteps(C.challengeLogs(game)), goal = C.groupGoal(game.users), share = goal ? total / goal : 0;
  const board = range === 'today' ? C.ranking(game, today, today) : range === 'week' ? C.ranking(game, week.start, week.end) : C.ranking(game);
  const next = JOURNEY.find((j) => j.at > share);
  const last = C.minDate(today, CHALLENGE.end), days: string[] = [];
  for (let d = C.maxDate(CHALLENGE.start, C.addDays(last, -6)); d <= last; d = C.addDays(d, 1)) days.push(d);

  return (
    <div className="space-y-5">
      <section className="overflow-hidden rounded-3xl bg-track text-white">
        <div className="p-5 sm:p-7"><h1 className="text-4xl">Squad race</h1><p className="mt-2 font-medium text-white/90">{total === 0 ? 'On your marks.' : gap === 0 ? 'Dead even. Somebody break it!' : `${squads[0].team.name} lead by ${n(gap)} steps a day per walker.`} Scored on average, so squad size doesn't matter.</p></div>
        {squads.map((s, i) => (
          <div key={s.team.id} className="relative border-t-4 border-white px-5 py-4 sm:px-7">
            <div className="flex flex-wrap items-end justify-between gap-2"><h2 className="text-2xl">{i + 1}. {s.team.name}</h2><p><span className="num text-4xl">{n(s.avg)}</span> <span className="text-sm font-semibold">avg a day</span></p></div>
            <div className="relative mt-3 h-11 rounded-full bg-black/20"><div className="absolute inset-y-0 left-0 flex min-w-[52px] items-center justify-end rounded-full bg-white/25 transition-[width] duration-1000" style={{ width: `${(s.avg / top) * 100}%` }}><span className="grid h-11 w-11 place-items-center rounded-full bg-white text-2xl">{s.team.icon}</span></div></div>
            <p className="mt-2 text-sm font-semibold">{s.members.map((m) => `${m.avatar_emoji} ${m.username}`).join('   ') || 'Nobody yet'}</p>
          </div>
        ))}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl">Leaderboard</h2>
            <div className="flex rounded-xl bg-[#eef5f9] p-1">{(['today', 'week', 'month'] as const).map((r) => <button key={r} aria-pressed={range === r} onClick={() => setRange(r)} className={`min-h-[40px] rounded-lg px-3 text-sm font-bold capitalize ${range === r ? 'bg-white shadow' : 'text-navy/60'}`}>{r}</button>)}</div>
          </div>
          {board.length ? board.map((r, i) => (
            <div key={r.user.id} className={`rounded-2xl px-3 py-2.5 ${r.user.id === user.id ? 'bg-sky-pale' : ''}`}>
              <div className="flex items-center gap-3"><span className="num w-7 text-center text-xl">{['🥇', '🥈', '🥉'][i] ?? i + 1}</span><span className="text-xl">{r.user.avatar_emoji}</span><span className="flex-1 truncate font-bold">{r.user.username} <span className="font-normal">{r.team?.icon}</span></span><span className="num text-2xl">{n(r.steps)}</span></div>
              <div className="ml-10 mt-1.5"><Bar pct={(r.steps / board[0].steps) * 100} className={i === 0 ? 'bg-gold' : 'bg-sky'} label={`${r.user.username} compared with the leader`} /></div>
            </div>
          )) : <p className="rounded-2xl bg-sky-pale p-4 font-semibold">Nothing logged yet. First place is free right now.</p>}
        </section>

        <div className="space-y-5">
          <section className="card">
            <h2 className="text-2xl">Our journey: {Math.floor(share * 100)}%</h2>
            <p className="mb-4 mt-1 text-navy/70">{n(total)} of {n(goal)} steps together, {n(total / STEPS_PER_MILE)} miles.{next ? ` Next stop: ${next.label}.` : ' We made it to the moon!'}</p>
            <ol className="space-y-0">
              {[...JOURNEY].reverse().map((j) => { const done = share >= j.at, here = done && !JOURNEY.some((k) => k.at > j.at && share >= k.at); return (
                <li key={j.label} className="relative flex items-center gap-3 pb-4 last:pb-0">
                  {j.at > 0 && <span className={`absolute left-[13px] top-7 h-full w-1 ${done ? 'bg-sky' : 'bg-[#e4eef3]'}`} />}
                  <span className={`relative grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm ${here ? 'bg-track text-white' : done ? 'bg-sky text-white' : 'bg-[#e4eef3]'}`}>{here ? '📍' : done ? '✓' : ''}</span>
                  <span className={`flex-1 font-bold ${done ? '' : 'text-navy/60'}`}>{j.label}{j.at === 1 && ' 🌙'}</span><span className="text-sm font-semibold text-navy/60">{Math.round(j.at * 100)}%</span>
                </li>); })}
            </ol>
          </section>
          <section className="card">
            <h2 className="mb-1 text-2xl">Last 7 days</h2><p className="mb-4 text-sm text-navy/70">Average per walker, each day</p>
            <div className="flex h-36 items-end gap-2">
              {days.map((d) => { const day = C.squadScores(game, d, d).sort((a, b) => a.team.id - b.team.id), max = Math.max(1, ...days.flatMap((x) => C.squadScores(game, x, x).map((q) => q.avg))); return (
                <div key={d} className="flex h-full flex-1 flex-col justify-end"><div className="flex flex-1 items-end justify-center gap-1">{day.map((q, i) => <div key={q.team.id} title={`${q.team.name}: ${n(q.avg)}`} className={`w-full max-w-[18px] rounded-t-md ${TINT[i % 3]}`} style={{ height: `${Math.max(2, (q.avg / max) * 100)}%` }} />)}</div><span className="mt-1 text-center text-xs font-semibold">{Number(d.slice(8))}</span></div>); })}
            </div>
            <p className="mt-3 flex flex-wrap gap-4 text-sm font-semibold">{game.teams.map((t, i) => <span key={t.id} className="flex items-center gap-1.5"><i className={`h-3 w-3 rounded ${TINT[i % 3]}`} />{t.name}</span>)}</p>
          </section>
        </div>
      </div>
    </div>
  );
};
export default Race;
