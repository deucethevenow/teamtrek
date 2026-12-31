import React, { useEffect, useState } from 'react';
import { WEEKS } from '../challenge.config';
import * as C from '../shared/challenge';
import { n } from '../constants';
import { Game, raffleFor } from '../services/dataService';
import { RaffleEntry, User } from '../types';
import { Bar, Dial } from './ui';

const Prizes: React.FC<{ user: User; game: Game }> = ({ user, game }) => {
  const [week, setWeek] = useState(game.week.week);
  const [entries, setEntries] = useState<RaffleEntry[]>([]);
  useEffect(() => { let live = true; raffleFor(week).then((e) => live && setEntries(e), () => live && setEntries([])); return () => { live = false; }; }, [week, game]);
  const w = WEEKS.find((x) => x.week === week)!, prize = game.prizes.find((p) => p.week_number === week)!, v = prize.vault!;
  const grand = game.prizes.find((p) => p.prize_type === 'grand')!, locked = grand.title === 'Locked';
  const goal = C.weekThreshold(w), share = C.groupGoal(game.users) ? (C.sumSteps(C.challengeLogs(game)) / C.groupGoal(game.users)) * 100 : 0;
  const total = C.stepsFor(game, user.id), tickets = entries.reduce((a, e) => a + e.tickets, 0);
  const future = game.today < w.start;

  return (
    <div className="space-y-5">
      <section className="rounded-3xl bg-navy p-5 text-white sm:p-7">
        <h1 className="text-4xl">The prize vault</h1>
        <div className="my-5 grid grid-cols-4 gap-2">
          {WEEKS.map((x) => { const p = game.prizes.find((q) => q.week_number === x.week)!; return (
            <button key={x.week} aria-pressed={week === x.week} onClick={() => setWeek(x.week)} className={`min-h-[64px] rounded-2xl px-1 py-2 font-bold ${week === x.week ? 'bg-white text-navy' : 'bg-white/10'}`}>
              <span className="block text-2xl">{p.winner_emoji ?? (p.vault?.open ? p.emoji : '🔐')}</span><span className="text-sm">Week {x.week}</span>
            </button>); })}
        </div>
        <div className="flex flex-col items-center gap-6 sm:flex-row">
          <Dial pct={v.pct} open={v.open} emoji={prize.emoji} size={180} />
          <div className="w-full flex-1">
            <h2 className="text-4xl">{v.open ? prize.title : future ? `Opens for entries ${C.prettyDate(w.start)}` : `${v.entries} of ${v.target} entries`}</h2>
            <p className="mt-3 text-lg leading-snug text-white/90">{v.open ? prize.description : v.hint ? <>Hint: <em>{v.hint}</em></> : 'Every entry anyone logs turns the dial. Halfway there, you get a hint. All the way, it opens for everyone.'}</p>
            {!v.open && !future && <div className="mt-4"><Bar pct={v.pct} className="bg-gold" track="bg-white/15" label="Vault progress" /></div>}
            {prize.winner_name && <p className="mt-4 inline-block rounded-2xl bg-gold px-4 py-2 text-lg font-bold text-navy">🎉 {prize.winner_emoji} {prize.winner_name} won it!</p>}
          </div>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card">
          <h2 className="text-2xl">In the hat: {tickets} ticket{tickets === 1 ? '' : 's'}</h2>
          <p className="mb-3 mt-1 text-navy/70">Reach {n(goal)} steps by {C.prettyDate(w.end)} to get in. Each Daily Twist adds a ticket. Winner drawn the next morning.</p>
          {entries.length ? entries.map((e) => (
            <div key={e.user_id} className={`rounded-2xl px-3 py-2.5 ${e.user_id === user.id ? 'bg-sky-pale' : ''}`}>
              <div className="flex items-center gap-3"><span className="text-xl">{e.avatar_emoji}</span><span className="flex-1 truncate font-bold">{e.username}</span><span className="font-bold">{e.qualified ? '🎟️'.repeat(Math.min(e.tickets, 5)) + (e.tickets > 5 ? ` x${e.tickets}` : '') : `${Math.floor((e.steps / goal) * 100)}%`}</span></div>
              <div className="mt-1.5"><Bar pct={(e.steps / goal) * 100} className={e.qualified ? 'bg-gold' : 'bg-sky'} label={`${e.username}'s raffle progress`} /></div>
            </div>
          )) : <p className="rounded-2xl bg-sky-pale p-4 font-semibold">{future ? 'This week hasn\'t started.' : 'Nobody on the board yet.'}</p>}
        </section>

        <section className={`rounded-3xl p-5 ${locked ? 'bg-white shadow-[0_2px_0_#dbe8ef]' : 'bg-gold'}`}>
          <p className="font-semibold text-navy/70">Grand prize</p>
          <h2 className="mt-1 text-4xl">{locked ? '🔒 Top secret' : `${grand.emoji} ${grand.title}`}</h2>
          <p className="mt-3 text-lg leading-snug">{locked ? 'It unlocks for everyone when we hit 50% of our group step goal together.' : grand.description}</p>
          <div className="mt-4"><Bar pct={locked ? share * 2 : (total / C.GRAND_PRIZE_STEPS) * 100} className="bg-track" track={locked ? undefined : 'bg-white/60'} label={locked ? 'Unlock progress' : 'Your grand prize progress'} /></div>
          <p className="mt-2 font-semibold">{locked ? `We're at ${Math.floor(share)}%. Halfway is the magic number.` : total >= C.GRAND_PRIZE_STEPS ? "You're in the drawing!" : `${n(C.GRAND_PRIZE_STEPS - total)} more steps puts you in the drawing.`}</p>
          {grand.winner_name && <p className="mt-4 rounded-2xl bg-navy px-4 py-3 text-xl font-bold text-white">🏆 {grand.winner_emoji} {grand.winner_name} won it all!</p>}
        </section>
      </div>
    </div>
  );
};
export default Prizes;
