import React, { useCallback, useEffect, useState } from 'react';
import { ClerkProvider, SignIn, useAuth, useClerk } from '@clerk/react';
import App from '../App';
import { CHALLENGE } from '../challenge.config';
import { prettyDate } from '../shared/challenge';
import { request, setTokenSource } from '../services/dataService';
import { User } from '../types';
import { Mascot } from './ui';

const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex min-h-screen flex-col items-center pb-10">
    <div className="relative mb-8 w-full overflow-hidden bg-sky text-center text-white">
      <div className="px-4 pb-40 pt-10"><h1 className="text-5xl sm:text-6xl">{CHALLENGE.appName} step challenge</h1><p className="mt-3 text-lg font-semibold">{prettyDate(CHALLENGE.start)} to {prettyDate(CHALLENGE.end)}</p></div>
      <div className="absolute inset-x-0 bottom-0 h-16 border-t-4 border-white bg-track"><div className="mt-6 border-t-2 border-white/60" /></div>
      <Mascot className="absolute bottom-4 left-1/2 -ml-16 h-36" />
    </div>
    <div className="flex w-full flex-col items-center px-4">{children}</div>
  </div>
);
const Card: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="w-full max-w-md bg-white rounded-2xl border border-gray-100 shadow-sm p-6 text-center text-gray-700">{children}</div>
);
const Spinner = () => <p className="font-semibold text-navy/60">Lacing up...</p>;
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
      const walker = found.id ? ((await request('/users')) as User[]).find((u) => u.id === found.id) : undefined;
      if (found.id && !walker) throw new Error('Could not load your profile. Please try again.');
      setAdmin(!!found.admin);
      if (walker) setUser(walker); else setMe(found);
    } catch (err: any) { setError(err.message); }
  }, []);
  useEffect(() => { open(() => request('/me')); }, [open]);

  if (user) return <App user={user} admin={admin} onSignOut={onSignOut} />;
  if (error) return (
    <Shell><Card>
      <p className="font-bold text-navy">{error}</p>
      <button className={`${button} bg-track text-white`} onClick={() => open(() => request('/me'))}>Try again</button>
      <button className={`${button} bg-gray-100 text-gray-600`} onClick={onSignOut}>Use a different account</button>
    </Card></Shell>
  );
  if (!me) return <Shell><Spinner /></Shell>;
  return (
    <Shell><Card>
      <div className="text-4xl mb-2">👟</div>
      <h2 className="text-xl font-bold text-navy">You're signed in, now join!</h2>
      <p className="mt-2 text-sm">Type <code className="bg-gray-100 px-1.5 py-0.5 rounded font-bold">/logsteps join</code> in Slack, then come back here.</p>
      <button className={`${button} bg-track text-white`} onClick={() => open(() => request('/me'))}>I joined, let me in</button>
      {!!me.claimable?.length && (
        <div className="mt-6 pt-4 border-t border-gray-100">
          <p className="text-sm font-bold text-navy">Already joined in Slack? Pick yourself:</p>
          {me.claimable.map((c) => (
            <button key={c.id} className={`${button} mt-2 bg-sky-pale text-sky-deep hover:bg-sky-pale`}
              onClick={() => open(() => request('/me/claim', { method: 'POST', body: JSON.stringify({ user_id: c.id }) }))}>
              {c.avatar_emoji} {c.username}
            </button>
          ))}
        </div>
      )}
      <p className="mt-6 text-xs text-navy/60">{me.email} · <button className="underline" onClick={onSignOut}>sign out</button></p>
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
      <p className="text-sm text-navy/60 mb-4">Use your <strong>@{CHALLENGE.emailDomain}</strong> email</p>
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
