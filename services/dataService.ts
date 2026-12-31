import { useCallback, useEffect, useState } from 'react';
import { User, ActivityLog, Prize, RaffleEntry } from '../types';
import * as C from '../shared/challenge';
import { CHALLENGE } from '../challenge.config';

/** Set by AuthGate. Clerk refreshes these every minute, so ask for one per request. */
let getToken: () => Promise<string | null> = async () => null;
export const setTokenSource = (fn: typeof getToken) => { getToken = fn; };

export const request = async (path: string, init: RequestInit = {}) => {
  const token = await getToken();
  const res = await fetch(`/api${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  const body = await res.json().catch(() => null);
  if (!res.ok || body === null) throw new Error(body?.error ?? 'Could not reach the server. Please try again.');
  return body;
};

// Every action throws a readable message on failure; we never pretend steps were saved.
export const logActivity = (steps: number, type: string, date: string) =>
  request('/logs', { method: 'POST', body: JSON.stringify({ step_count: steps, activity_type: type, date_logged: date }) });
export const updateLog = (id: number, steps: number, type: string, date: string) =>
  request(`/logs/${id}`, { method: 'PATCH', body: JSON.stringify({ step_count: steps, activity_type: type, date_logged: date }) });
export const deleteLog = (id: number) => request(`/logs/${id}`, { method: 'DELETE' });

export interface Game extends C.Snapshot { users: User[]; logs: ActivityLog[]; prizes: Prize[]; today: string; week: C.Week }
/** One download feeds every screen. The maths comes from shared/challenge.ts, the same code the Slack bot uses. */
export const useGame = () => {
  const [game, setGame] = useState<Game | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    try {
      const [teams, users, logs, prizes] = await Promise.all([request('/teams'), request('/users'), request('/logs'), request('/prizes')]);
      const today = C.todayIn();
      setGame({ teams, users, logs, prizes, today, week: C.weekFor(today) });
      setError('');
    } catch (err: any) { setError(err.message); }
  }, []);
  useEffect(() => {
    refresh();
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, 60000);
    return () => clearInterval(timer);
  }, [refresh]);
  return { game, error, refresh };
};
export const raffleFor = (week: number): Promise<RaffleEntry[]> => request(`/prizes/${week}/entries`);
export const lastLogDay = (today: string) => C.minDate(today, CHALLENGE.end);
