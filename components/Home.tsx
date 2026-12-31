import React from 'react';
import { CHALLENGE } from '../challenge.config';
import * as C from '../shared/challenge';
import { badgesFor, funFact, n, STEPS_PER_MILE } from '../constants';
import { Game } from '../services/dataService';
import { User } from '../types';
import { Bar, CountUp, Dial, Mascot } from './ui';

const Home: React.FC<{ user: User; game: Game; onLog: () => void; go: (view: 'race' | 'prizes') => void }> = ({ user, game, onLog, go }) => {
  const { today, week } = game;
  const notStarted = today < CHALLENGE.start, over = today > CHALLENGE.end;
  const canLog = !notStarted && today <= C.addDays(CHALLENGE.end, 1);
  const todaySteps = C.stepsFor(game, user.id, today, today), total = C.stepsFor(game, user.id);
  const level = C.levelFor(total), streak = C.goalStreak(game, user.id, today);
  const twist = C.twistFor(today), twistDone = C.twistWinners(game, today);
  const me = C.raffleEntries(game, week, today).find((e) => e.user.id === user.id)!;
  const goal = C.weekThreshold(week), prize = game.prizes.find((p) => p.week_number === week.week);
  const grand = game.prizes.find((p) => p.prize_type === 'grand')!;
  const share = C.groupGoal(game.users) ? (C.sumSteps(C.challengeLogs(game)) / C.groupGoal(game.users)) * 100 : 0;
  const board = C.ranking(game, today, today), badges = badgesFor(game, user.id, today);
  const names = twistDone.map((id) => game.users.find((u) => u.id === id)?.username).join(', ');
  const pct = (todaySteps / C.DAILY_GOAL) * 100;

  return (
    <div className="space-y-5">
      {/* Track hero */}
      <section className="relative overflow-hidden rounded-3xl bg-sky text-white">
        <div className="px-5 pb-44 pt-5 sm:px-8 sm:pb-36 sm:pt-7 lg:pb-28">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="text-3xl sm:text-4xl">Hi, {user.username}</h1>
              <p className="mt-1 font-semibold text-white/90">{notStarted ? `We start ${C.prettyDate(CHALLENGE.start)}` : over ? `${CHALLENGE.monthLabel} is in the books` : `Day ${C.dayNumber(today)} of ${C.TOTAL_DAYS}`}</p>
            </div>
            {streak > 0 && <span className="shrink-0 rounded-full bg-gold px-3 py-1.5 text-sm font-bold text-navy">🔥 {streak}-day streak</span>}
          </div>
          <div className="mt-5 flex flex-wrap items-end gap-x-4 gap-y-1">
            <span className="num text-[88px] sm:text-[120px]"><CountUp to={todaySteps} /></span>
            <span className="pb-3 text-lg font-semibold text-white/90">of {n(C.DAILY_GOAL)} today{pct >= 100 && ' ✅'}</span>
          </div>
          <button onClick={onLog} disabled={!canLog} className="btn mt-3 w-full bg-track !py-4 text-xl text-white shadow-[0_5px_0_#a93220] sm:w-auto sm:!px-12">{notStarted ? 'Opens January 1' : canLog ? 'Log my steps' : 'Challenge complete'}</button>
        </div>
        <div className="absolute inset-x-0 bottom-0 h-20 border-t-4 border-white bg-track"><div className="mt-7 border-t-2 border-white/60" /></div>
        <div className="runner absolute bottom-4 h-36 transition-[left] sm:h-40 lg:h-64 duration-1000" style={{ ['--p' as any]: Math.min(100, pct) / 100 }}><Mascot className="h-full" /></div>
        <span className="absolute bottom-1.5 right-3 text-sm font-bold">🏁 {n(C.DAILY_GOAL)}</span>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Level */}
        <section className="card">
          <div className="flex items-center gap-4">
            <span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-gold-pale text-4xl">{level.emoji}</span>
            <div className="flex-1"><p className="font-semibold text-navy/60">Level {level.number}</p><h2 className="text-3xl">{level.name}</h2></div>
          </div>
          <div className="mt-4"><Bar pct={level.pct} className="bg-gold" label="Level progress" /></div>
          <p className="mt-2 font-medium">{level.next ? <>{n(level.next.steps - total)} steps to <strong>{level.next.name}</strong> {level.next.emoji}</> : 'You reached the top. Take a bow.'}</p>
          <p className="mt-3 border-t border-[#e4eef3] pt-3 text-sm text-navy/70"><strong className="text-navy">{n(total)}</strong> steps, {(total / STEPS_PER_MILE).toFixed(1)} miles. {funFact(total)}</p>
        </section>

        {/* Twist */}
        {twist ? (
          <section className={`rounded-3xl p-5 ${twistDone.includes(user.id) ? 'bg-gold text-navy' : 'bg-navy text-white'}`}>
            <p className="font-semibold opacity-80">Today's twist</p>
            <h2 className="mt-1 text-3xl">{twist.icon} {twist.label}</h2>
            <p className="mt-2 text-lg leading-snug">{twist.description.replace(/`/g, '')}</p>
            <p className="mt-4 rounded-2xl bg-white/15 p-3 font-semibold">{twistDone.includes(user.id) ? (twist.kind === 'closest' ? "You're the closest so far!" : 'Done! +1 raffle ticket 🎟️') : names ? `${twist.kind === 'closest' ? 'Closest so far' : 'Done'}: ${names}` : 'Nobody has it yet. Worth a bonus raffle ticket.'}</p>
          </section>
        ) : (
          <section className="rounded-3xl bg-navy p-5 text-white"><p className="font-semibold opacity-80">Daily twist</p><h2 className="mt-1 text-3xl">{over ? 'No more twists' : 'First one drops January 1'}</h2><p className="mt-2 text-lg">{over ? 'Thanks for playing.' : 'A new mini-challenge every morning. Finish it for a bonus raffle ticket.'}</p></section>
        )}

        {/* Vault */}
        {prize?.vault && (
          <section className="card flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="mx-auto shrink-0 sm:mx-0"><Dial pct={prize.vault.pct} open={prize.vault.open} emoji={prize.emoji} /></div>
            <div className="flex-1">
              <p className="font-semibold text-navy/60">Week {week.week} vault</p>
              <h2 className="text-3xl">{prize.vault.open ? prize.title : `${prize.vault.entries} of ${prize.vault.target} entries`}</h2>
              <p className="mt-2">{prize.vault.open ? prize.description : prize.vault.hint ? <>Hint: <em>{prize.vault.hint}</em></> : 'Every entry anyone logs turns the dial. Crack it together. Hint at halfway.'}</p>
              <button onClick={() => go('prizes')} className="mt-2 min-h-[44px] font-bold text-sky-deep underline underline-offset-4">See all prizes</button>
            </div>
          </section>
        )}

        {/* Raffle */}
        <section className="card">
          <div className="flex items-start justify-between gap-3">
            <div><p className="font-semibold text-navy/60">Week {week.week} raffle</p><h2 className="text-3xl">{me.qualified ? "You're in!" : `${n(goal - me.steps)} to go`}</h2></div>
            <span className={`shrink-0 rounded-2xl px-3 py-2 text-center ${me.tickets ? 'bg-gold text-navy' : 'bg-[#eef5f9] text-navy/60'}`}><span className="num block text-3xl">{me.tickets}</span><span className="text-xs font-bold">ticket{me.tickets === 1 ? '' : 's'}</span></span>
          </div>
          <div className="mt-4"><Bar pct={(me.steps / goal) * 100} className={me.qualified ? 'bg-gold' : 'bg-sky'} label="Raffle progress" /></div>
          <p className="mt-2 text-sm text-navy/70">{n(me.steps)} of {n(goal)} by {C.prettyDate(week.end)}. {me.twists ? `${me.twists} twist${me.twists > 1 ? 's' : ''} done${me.qualified ? '' : ', tickets waiting for you'}.` : 'Twists add extra tickets.'}</p>
          <div className="mt-4 border-t border-[#e4eef3] pt-4">
            <p className="font-semibold">{grand.title === 'Locked' ? `🔒 Grand prize unlocks at 50% (we're at ${Math.floor(share)}%)` : `🏆 ${grand.title}`}</p>
            <div className="mt-2"><Bar pct={grand.title === 'Locked' ? share * 2 : (total / C.GRAND_PRIZE_STEPS) * 100} className="bg-track" label="Grand prize progress" /></div>
            {grand.title !== 'Locked' && <p className="mt-2 text-sm text-navy/70">{total >= C.GRAND_PRIZE_STEPS ? "You're in the drawing!" : `${n(C.GRAND_PRIZE_STEPS - total)} steps to get in the drawing.`}</p>}
          </div>
        </section>

        {/* Today's race */}
        <section className="card">
          <div className="mb-3 flex items-center justify-between"><h2 className="text-2xl">Today's crown</h2><button onClick={() => go('race')} className="min-h-[44px] font-bold text-sky-deep underline underline-offset-4">Full race</button></div>
          {board.length ? board.slice(0, 5).map((r, i) => (
            <div key={r.user.id} className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 ${r.user.id === user.id ? 'bg-sky-pale' : ''}`}>
              <span className="num w-7 text-center text-xl">{i === 0 ? '👑' : i + 1}</span><span className="text-xl">{r.user.avatar_emoji}</span><span className="flex-1 truncate font-bold">{r.user.username}</span><span className="num text-2xl">{n(r.steps)}</span>
            </div>
          )) : <p className="rounded-2xl bg-sky-pale p-4 font-semibold">Wide open. Any number takes the lead.</p>}
        </section>

        {/* Badges */}
        <section className="card">
          <h2 className="mb-3 text-2xl">Badges <span className="text-navy/50">{badges.filter((b) => b.got).length} of {badges.length}</span></h2>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
            {badges.map((b) => (
              <li key={b.how} className={`flex items-center gap-2 rounded-2xl p-2.5 ${b.got ? 'bg-gold-pale' : 'bg-[#f3f8fb] text-navy/60'}`}>
                <span className={`text-2xl ${b.got ? '' : 'opacity-40 grayscale'}`}>{b.icon}</span><span className="text-sm font-bold leading-tight">{b.name}<span className="block text-[13px] font-medium">{b.how}</span></span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
};
export default Home;
