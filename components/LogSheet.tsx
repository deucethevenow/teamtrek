import React, { useState } from 'react';
import { BONUS_ACTIVITIES, CHALLENGE } from '../challenge.config';
import { n, STEPS_PER_CALORIE, STEPS_PER_MILE, STEPS_PER_MINUTE } from '../constants';
import { lastLogDay, logActivity } from '../services/dataService';
import { Dialog } from './ui';

const EMOJI: Record<string, string> = { lifting: '🏋️', detox: '📵', plunge: '🧊', sauna: '♨️', stretch: '🤸', sleep: '😴', hydration: '💧', gratitude: '💌' };

const LogSheet: React.FC<{ today: string; onClose: () => void; onSaved: () => void }> = ({ today, onClose, onSaved }) => {
  const [mode, setMode] = useState<'steps' | 'walk'>('steps');
  const [steps, setSteps] = useState('');
  const [miles, setMiles] = useState('');
  const [mins, setMins] = useState('');
  const [cals, setCals] = useState('');
  const [date, setDate] = useState(lastLogDay(today));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const amount = mode === 'steps' ? parseInt(steps) || 0
    : Math.round(miles ? Number(miles) * STEPS_PER_MILE : mins ? Number(mins) * STEPS_PER_MINUTE : Number(cals) * STEPS_PER_CALORIE) || 0;
  const save = async (count: number, type: string) => {
    setBusy(true); setError('');
    try { await logActivity(count, type, date); onSaved(); } catch (err: any) { setError(err.message); setBusy(false); }
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount) return;
    const parts = [miles && `${miles} mi`, mins && `${mins} min`, cals && `${cals} cal`].filter(Boolean).join(', ');
    save(amount, mode === 'steps' ? 'Walking' : `Workout (${parts})`);
  };

  return (
    <Dialog title="Log it" onClose={onClose}>
      <form onSubmit={submit}>
        <div role="tablist" className="mb-4 grid grid-cols-2 gap-1 rounded-2xl bg-[#eef5f9] p-1">
          {(['steps', 'walk'] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={`min-h-[44px] rounded-xl font-bold ${mode === m ? 'bg-white shadow' : 'text-navy/60'}`}>
              {m === 'steps' ? 'Steps' : 'Walk or workout'}
            </button>
          ))}
        </div>
        {mode === 'steps' ? (
          <>
            <label htmlFor="steps" className="sr-only">Steps</label>
            <input id="steps" type="number" inputMode="numeric" min={1} max={CHALLENGE.maxStepsPerEntry} autoFocus placeholder="0" value={steps} onChange={(e) => setSteps(e.target.value)}
              className="field num !py-4 text-center !text-6xl" />
            <div className="mt-2 grid grid-cols-4 gap-2">
              {[1000, 2500, 5000, 7000].map((x) => <button key={x} type="button" onClick={() => setSteps(String((parseInt(steps) || 0) + x))} className="min-h-[44px] rounded-xl bg-sky-pale text-sm font-bold text-sky-deep">+{n(x)}</button>)}
            </div>
          </>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {([['miles', 'Miles', miles, setMiles], ['mins', 'Minutes', mins, setMins], ['cals', 'Calories', cals, setCals]] as const).map(([id, label, v, set]) => (
              <label key={id} htmlFor={id} className="text-sm font-semibold">{label}<input id={id} type="number" inputMode="decimal" min={0} step="any" value={v} onChange={(e) => set(e.target.value)} className="field mt-1 text-center font-bold" /></label>
            ))}
            <p className="col-span-3 text-sm text-navy/60">Fill in one. We turn it into steps: <strong className="text-navy">{n(amount)}</strong></p>
          </div>
        )}
        <label htmlFor="date" className="mt-4 block text-sm font-semibold">Day
          <input id="date" type="date" required min={CHALLENGE.start} max={lastLogDay(today)} value={date} onChange={(e) => setDate(e.target.value)} className="field mt-1" />
        </label>
        {error && <p role="alert" className="mt-3 rounded-xl bg-track-pale p-3 text-sm font-semibold text-track-deep">{error}</p>}
        <button disabled={busy || !amount} className="btn mt-4 w-full bg-track !py-3.5 text-lg text-white shadow-[0_4px_0_#c93e2a]">{busy ? 'Saving...' : amount ? `Log ${n(amount)} steps` : 'Enter your steps'}</button>
      </form>
      <h3 className="mb-2 mt-6 text-xl">Bonus moves</h3>
      <div className="grid grid-cols-2 gap-2">
        {BONUS_ACTIVITIES.map((b) => (
          <button key={b.type} disabled={busy} title={b.description} onClick={() => save(b.steps, b.type)} className="flex min-h-[52px] items-center gap-2 rounded-2xl border-2 border-[#dbe8ef] px-3 text-left hover:border-sky disabled:opacity-50">
            <span className="text-2xl">{EMOJI[b.alias] ?? '✨'}</span><span className="text-sm font-bold leading-tight">{b.label}<span className="block font-semibold text-sky-deep">+{n(b.steps)}</span></span>
          </button>
        ))}
      </div>
    </Dialog>
  );
};
export default LogSheet;
