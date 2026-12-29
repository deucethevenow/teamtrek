import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Trash2, UserCog } from 'lucide-react';
import { CHALLENGE, JOINER_EMOJIS, SQUADS } from '../challenge.config';
import { db, request } from '../services/dataService';

interface Walker {
  id: number; username: string; avatar_emoji: string; team_id: number; slack_user_id: string | null;
  email: string | null; signed_in: boolean; steps: number; entries: number;
}
type Form = { id: number | null; username: string; avatar_emoji: string; team_id: number; email: string; slack_user_id: string };

const input = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-900 bg-white focus:ring-2 focus:ring-cyan-500 outline-none';
const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <label className="block">
    <span className="block text-xs font-bold text-gray-500 mb-1">{label}</span>
    {children}
    {hint && <span className="block text-[11px] text-gray-400 mt-1">{hint}</span>}
  </label>
);

const AdminPanel: React.FC = () => {
  const [walkers, setWalkers] = useState<Walker[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => setWalkers(await request('/manage/walkers')), []);
  useEffect(() => { load().catch((err) => setError(err.message)); }, [load]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await action(); db.changed(); await load(); setForm(null); setRemoving(null); }
    catch (err: any) { setError(err.message); }
    finally { setBusy(false); }
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (form) run(() => request(form.id ? `/manage/walkers/${form.id}` : '/manage/walkers', { method: form.id ? 'PATCH' : 'POST', body: JSON.stringify(form) }));
  };
  const count = (id: number) => walkers.filter((w) => w.team_id === id).length;
  const startAdd = () => {
    setError('');
    setForm({ id: null, username: '', avatar_emoji: JOINER_EMOJIS[walkers.length % JOINER_EMOJIS.length], email: '', slack_user_id: '',
      team_id: [...SQUADS].sort((a, b) => count(a.id) - count(b.id))[0].id });
  };

  const editor = form && (
    <form onSubmit={save} className="bg-cyan-50 border border-cyan-100 rounded-2xl p-4 space-y-3">
      <h3 className="font-bold text-gray-900">{form.id ? `Edit ${form.username}` : 'Add a walker'}</h3>
      <div className="grid grid-cols-[1fr_5rem] gap-3">
        <Field label="Name"><input className={input} value={form.username} maxLength={30} required autoFocus onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field>
        <Field label="Emoji"><input className={`${input} text-center`} value={form.avatar_emoji} required onChange={(e) => setForm({ ...form, avatar_emoji: e.target.value })} /></Field>
      </div>
      <div>
        <span className="block text-xs font-bold text-gray-500 mb-1">Squad</span>
        <div className="grid grid-cols-2 gap-2">
          {SQUADS.map((t) => (
            <button type="button" key={t.id} aria-pressed={form.team_id === t.id} onClick={() => setForm({ ...form, team_id: t.id })}
              className={`rounded-lg border px-2 py-2 text-sm font-bold ${form.team_id === t.id ? 'bg-cyan-500 border-cyan-500 text-white' : 'bg-white border-gray-200 text-gray-600'}`}>
              {t.icon} {t.name}
            </button>
          ))}
        </div>
        {!!form.id && <span className="block text-[11px] text-gray-400 mt-1">Their steps move with them to the new squad.</span>}
      </div>
      <Field label="Work email" hint="Connects them automatically when they sign in.">
        <input className={input} type="email" placeholder={`name@${CHALLENGE.emailDomain}`} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
      </Field>
      <Field label="Slack member ID (optional)" hint='In Slack: their profile > ⋮ > "Copy member ID". Or leave blank and have them type /logsteps join.'>
        <input className={input} placeholder="U06ABC1234" value={form.slack_user_id} onChange={(e) => setForm({ ...form, slack_user_id: e.target.value })} />
      </Field>
      {error && <p role="alert" className="text-sm font-medium text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button disabled={busy} className="flex-1 bg-gray-900 text-white rounded-lg py-2.5 font-bold text-sm disabled:opacity-50">{busy ? 'Saving...' : form.id ? 'Save' : 'Add walker'}</button>
        <button type="button" onClick={() => { setForm(null); setError(''); }} className="px-4 rounded-lg border border-gray-200 bg-white text-gray-600 text-sm">Cancel</button>
      </div>
    </form>
  );

  return (
    <div className="space-y-4 pb-20">
      <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-gray-900 flex items-center"><UserCog className="mr-2 text-cyan-500" size={24} /> Admin</h2>
          <p className="text-sm text-gray-500 mt-1">{walkers.length} walkers</p>
        </div>
        <button onClick={startAdd} className="bg-gray-900 text-white rounded-xl px-4 py-2.5 text-sm font-bold flex items-center"><Plus size={16} className="mr-1" /> Add</button>
      </div>
      {form && !form.id && editor}
      {error && !form && <p role="alert" className="bg-red-50 border border-red-100 text-red-700 rounded-xl p-3 text-sm font-medium">{error}</p>}
      {SQUADS.map((team) => (
        <div key={team.id} className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
          <h3 className="p-4 font-bold text-gray-900 border-b border-gray-100">{team.icon} {team.name} <span className="text-gray-400 font-medium">({count(team.id)})</span></h3>
          {walkers.filter((w) => w.team_id === team.id).map((w) => (
            <div key={w.id} className="border-b border-gray-50 last:border-b-0 p-4">
              {form?.id === w.id ? editor : (
                <div className="flex items-center">
                  <div className="w-10 h-10 shrink-0 bg-cyan-50 rounded-full flex items-center justify-center text-lg mr-3">{w.avatar_emoji}</div>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-gray-900">{w.username}</p>
                    <p className="text-xs text-gray-500">{w.steps.toLocaleString()} steps · {w.signed_in ? 'signed in' : 'not signed in yet'}{!w.slack_user_id && ' · no Slack yet'}</p>
                  </div>
                  <button title={`Edit ${w.username}`} aria-label={`Edit ${w.username}`} className="p-2 text-gray-400 hover:text-cyan-600"
                    onClick={() => { setError(''); setForm({ id: w.id, username: w.username, avatar_emoji: w.avatar_emoji, team_id: w.team_id, email: w.email ?? '', slack_user_id: w.slack_user_id ?? '' }); }}><Pencil size={16} /></button>
                  {w.entries === 0 && <button title={`Remove ${w.username}`} aria-label={`Remove ${w.username}`} className="p-2 text-gray-400 hover:text-red-500" onClick={() => { setError(''); setRemoving(w.id); }}><Trash2 size={16} /></button>}
                </div>
              )}
              {removing === w.id && (
                <div className="mt-3 bg-red-50 rounded-xl p-3 flex items-center gap-2 text-sm">
                  <span className="flex-1 text-red-800 font-medium">Remove {w.username}?</span>
                  <button disabled={busy} className="bg-red-500 text-white rounded-lg px-3 py-1.5 font-bold" onClick={() => run(() => request(`/manage/walkers/${w.id}`, { method: 'DELETE' }))}>Remove</button>
                  <button className="text-gray-600 px-2" onClick={() => setRemoving(null)}>Cancel</button>
                </div>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};
export default AdminPanel;
