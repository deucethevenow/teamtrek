import React, { useCallback, useEffect, useState } from 'react';
import { ClerkProvider, SignIn, useAuth, useClerk } from '@clerk/react';
import { Loader2 } from 'lucide-react';
import App from '../App';
import { CHALLENGE } from '../challenge.config';
import { prettyDate } from '../shared/challenge';
import { db, request, setTokenSource } from '../services/dataService';
import { User } from '../types';

const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="min-h-screen bg-gray-50 flex flex-col items-center p-4 pt-10 md:pt-16">
    <div className="w-full max-w-md rounded-3xl bg-gradient-to-r from-cyan-400 to-blue-500 p-8 text-center mb-6 shadow-lg">
      <h1 className="text-5xl font-bold text-white tracking-tight lowercase mb-2">{CHALLENGE.appName}</h1>
      <p className="text-cyan-50 font-medium">{CHALLENGE.monthLabel} Step Challenge</p>
      <p className="text-cyan-50/90 text-sm mt-1">{prettyDate(CHALLENGE.start)} to {prettyDate(CHALLENGE.end)}</p>
    </div>
    {children}
  </div>
);
const Card: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="w-full max-w-md bg-white rounded-2xl border border-gray-100 shadow-sm p-6 text-center text-gray-700">{children}</div>
);
const Spinner = () => <Loader2 className="animate-spin text-cyan-500 mt-8" size={32} />;
const button = 'mt-4 w-full rounded-xl py-3 font-bold transition-colors';

type Me = { id: number | null; admin?: boolean; email?: string; claimable?: { id: number; username: string; avatar_emoji: string }[] };

/** Signed in: find out which walker this is, then open the app. */
const FindWalker: React.FC<{ onSignOut: () => void }> = ({ onSignOut }) => {
  const [user, setUser] = useState<User | null>(null);
  const [admin, setAdmin] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState('');

  const open = useCallback(async (load: () => Promise<Me>) => {
    setError('');
    try {
      const found = await load();
      const walker = found.id ? (await db.getAllUsers()).find((u) => u.id === found.id) : undefined;
      if (found.id && !walker) throw new Error('Could not load your profile. Please try again.');
      setAdmin(!!found.admin);
      if (walker) setUser(walker); else setMe(found);
    } catch (err: any) { setError(err.message); }
  }, []);
  useEffect(() => { open(() => request('/me')); }, [open]);

  if (user) return <App user={user} admin={admin} onSignOut={onSignOut} />;
  if (error) return (
    <Shell><Card>
      <p className="font-bold text-gray-900">{error}</p>
      <button className={`${button} bg-gray-900 text-white`} onClick={() => open(() => request('/me'))}>Try again</button>
      <button className={`${button} bg-gray-100 text-gray-600`} onClick={onSignOut}>Use a different account</button>
    </Card></Shell>
  );
  if (!me) return <Shell><Spinner /></Shell>;
  return (
    <Shell><Card>
      <div className="text-4xl mb-2">👟</div>
      <h2 className="text-xl font-bold text-gray-900">You're signed in, now join!</h2>
      <p className="mt-2 text-sm">Type <code className="bg-gray-100 px-1.5 py-0.5 rounded font-bold">/logsteps join</code> in Slack, then come back here.</p>
      <button className={`${button} bg-gray-900 text-white`} onClick={() => open(() => request('/me'))}>I joined, let me in</button>
      {!!me.claimable?.length && (
        <div className="mt-6 pt-4 border-t border-gray-100">
          <p className="text-sm font-bold text-gray-900">Already joined in Slack? Pick yourself:</p>
          {me.claimable.map((c) => (
            <button key={c.id} className={`${button} mt-2 bg-cyan-50 text-cyan-700 hover:bg-cyan-100`}
              onClick={() => open(() => request('/me/claim', { method: 'POST', body: JSON.stringify({ user_id: c.id }) }))}>
              {c.avatar_emoji} {c.username}
            </button>
          ))}
        </div>
      )}
      <p className="mt-6 text-xs text-gray-400">{me.email} · <button className="underline" onClick={onSignOut}>sign out</button></p>
    </Card></Shell>
  );
};

const ClerkGate: React.FC = () => {
  const { isLoaded, isSignedIn, userId, getToken, signOut } = useAuth();
  const { status } = useClerk();
  const [slow, setSlow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(true), 10000); return () => clearTimeout(t); }, []);
  // Set during render so the very first request already has a token.
  setTokenSource(async () => (isSignedIn ? getToken() : null));
  if (!isLoaded) return (
    <Shell>
      {status === 'error' || slow ? <Card>Sign-in couldn't load. Check your connection or ad blocker, then refresh.</Card> : <Spinner />}
    </Shell>
  );
  if (!isSignedIn) return (
    <Shell>
      <p className="text-sm text-gray-500 mb-4">Use your <strong>@{CHALLENGE.emailDomain}</strong> email</p>
      <SignIn routing="hash" withSignUp />
    </Shell>
  );
  return <FindWalker key={userId} onSignOut={() => { signOut(); }} />;
};

const AuthGate: React.FC = () => {
  const [config, setConfig] = useState<{ publishableKey: string | null; dev: boolean } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { request('/config').then(setConfig, (err) => setError(err.message)); }, []);
  if (error) return <Shell><Card>{error}</Card></Shell>;
  if (!config) return <Shell><Spinner /></Shell>;
  if (config.dev) return <FindWalker onSignOut={() => location.reload()} />;
  if (!config.publishableKey) return <Shell><Card>Sign-in isn't set up yet. You can still use <strong>/logsteps</strong> in Slack.</Card></Shell>;
  return <ClerkProvider publishableKey={config.publishableKey} afterSignOutUrl="/" telemetry={false}><ClerkGate /></ClerkProvider>;
};
export default AuthGate;
