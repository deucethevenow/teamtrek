import React, { useEffect, useRef, useState } from 'react';
import { Flag, Footprints, Gift, Home as HomeIcon, Settings } from 'lucide-react';
import { CHALLENGE } from './challenge.config';
import * as C from './shared/challenge';
import { useGame } from './services/dataService';
import { User } from './types';
import AdminPanel from './components/AdminPanel';
import Home from './components/Home';
import LogSheet from './components/LogSheet';
import MyEntries from './components/MyEntries';
import Prizes from './components/Prizes';
import Race from './components/Race';
import { Confetti, Dialog, Mascot } from './components/ui';

type View = 'home' | 'race' | 'prizes' | 'entries' | 'admin';
type Party = { title: string; big: string; text: string };

const App: React.FC<{ user: User; admin: boolean; onSignOut: () => void }> = ({ user, admin, onSignOut }) => {
  const [view, setView] = useState<View>('home');
  const [logging, setLogging] = useState(false);
  const [party, setParty] = useState<Party | null>(null);
  const [confetti, setConfetti] = useState(0);
  const { game, error, refresh } = useGame();
  const before = useRef<{ goal: boolean; level: number; vault: boolean; twist: boolean; raffle: boolean } | null>(null);
  const me = game?.users.find((u) => u.id === user.id) ?? user;

  // After each update, compare with the last one and celebrate whatever just happened.
  useEffect(() => {
    if (!game) return;
    const { today, week } = game;
    const prize = game.prizes.find((p) => p.week_number === week.week), total = C.stepsFor(game, user.id), level = C.levelFor(total);
    const now = {
      goal: C.stepsFor(game, user.id, today, today) >= C.DAILY_GOAL, level: level.number, vault: !!prize?.vault?.open,
      twist: C.twistFor(today)?.kind !== 'closest' && C.twistWinners(game, today).includes(user.id),
      raffle: C.stepsFor(game, user.id, week.start, week.end) >= C.weekThreshold(week),
    };
    const was = before.current;
    before.current = now;
    if (!was) return;
    const news: Party | null = !was.vault && now.vault ? { title: 'The vault is open!', big: prize!.emoji, text: `${prize!.title}. ${prize!.description}` }
      : !was.raffle && now.raffle ? { title: "You're in the raffle!", big: '🎟️', text: `Week ${week.week} qualified. Keep doing twists for extra tickets.` }
      : now.level > was.level ? { title: 'Level up!', big: level.emoji, text: `You're now a ${level.name}.` }
      : !was.twist && now.twist ? { title: 'Twist complete!', big: C.twistFor(today)!.icon, text: 'One bonus raffle ticket for this week.' }
      : !was.goal && now.goal ? { title: 'Daily goal crushed!', big: '✅', text: `${C.DAILY_GOAL.toLocaleString()} steps, done. Your couch is worried.` } : null;
    if (news) { setParty(news); setConfetti((c) => c + 1); }
  }, [game, user.id]);
  useEffect(() => { if (!confetti) return; const t = setTimeout(() => setConfetti(0), 4200); return () => clearTimeout(t); }, [confetti]);

  const tabs: [View, string, typeof Flag][] = [['home', 'Home', HomeIcon], ['race', 'Race', Flag], ['prizes', 'Prizes', Gift], ['entries', 'My steps', Footprints], ...(admin ? [['admin', 'Admin', Settings] as [View, string, typeof Flag]] : [])];
  const go = (v: View) => { setView(v); scrollTo(0, 0); };

  return (
    <div className="min-h-screen pb-28 md:pb-12">
      <header className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-4 sm:px-6">
        <img src="/icon.png" alt="" className="h-11 w-11 rounded-xl" />
        <p className="font-display text-2xl font-bold leading-none">{CHALLENGE.appName} <span className="block text-base font-semibold text-navy/60">Step Challenge</span></p>
        <nav aria-label="Main" className="ml-auto hidden gap-1 md:flex">
          {tabs.map(([v, label, Icon]) => <button key={v} aria-current={view === v ? 'page' : undefined} onClick={() => go(v)} className={`flex min-h-[44px] items-center gap-2 rounded-2xl px-4 font-bold ${view === v ? 'bg-navy text-white' : 'hover:bg-white'}`}><Icon size={18} />{label}</button>)}
        </nav>
        <button onClick={onSignOut} className="ml-auto min-h-[44px] px-2 text-sm font-semibold text-navy/60 underline underline-offset-4 md:ml-2">Sign out</button>
      </header>

      <main className="mx-auto max-w-6xl px-4 sm:px-6">
        {error && <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-track-pale p-4 font-semibold text-track-deep"><span>{error}</span><button onClick={refresh} className="btn bg-track text-white">Retry</button></div>}
        {!game ? !error && <div className="grid place-items-center py-24"><Mascot className="h-32" /><p className="mt-4 font-semibold text-navy/60">Lacing up...</p></div> : (
          <>
            {view === 'home' && <Home user={me} game={game} onLog={() => setLogging(true)} go={go} />}
            {view === 'race' && <Race user={me} game={game} />}
            {view === 'prizes' && <Prizes user={me} game={game} />}
            {view === 'entries' && <MyEntries user={me} game={game} onChanged={refresh} />}
            {view === 'admin' && admin && <AdminPanel onChanged={refresh} />}
          </>
        )}
      </main>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 flex border-t-2 border-[#dbe8ef] bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        {tabs.map(([v, label, Icon]) => <button key={v} aria-current={view === v ? 'page' : undefined} onClick={() => go(v)} className={`flex min-h-[60px] flex-1 flex-col items-center justify-center gap-1 text-[13px] font-bold ${view === v ? 'text-track-deep' : 'text-navy/60'}`}><Icon size={22} />{label}</button>)}
      </nav>

      {logging && game && <LogSheet today={game.today} onClose={() => setLogging(false)} onSaved={() => { setLogging(false); setConfetti((c) => c + 1); refresh(); }} />}
      {party && (
        <Dialog title={party.title} onClose={() => setParty(null)}>
          <div className="text-center"><div className="py-4 text-8xl">{party.big}</div><p className="text-lg font-medium">{party.text}</p><button onClick={() => setParty(null)} className="btn mt-6 w-full bg-track !py-3.5 text-lg text-white">Keep moving</button></div>
        </Dialog>
      )}
      {confetti > 0 && <Confetti key={confetti} />}
    </div>
  );
};
export default App;
