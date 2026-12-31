import crypto from 'crypto';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { createClerkAuth } from '../server/auth';
import { initDB } from '../server/db';
import * as C from '../shared/challenge';

const url = process.env.TEST_DATABASE_URL;
if (url && !/test/.test(url)) throw new Error('TEST_DATABASE_URL must point at a database with "test" in its name; it gets wiped.');

// Tokens are really signed and really checked by Clerk's verifier; only the email lookup is faked.
const keys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const APP = 'https://steps.example.com';
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (sub: string, over: object = {}, key = keys.privateKey) => {
  const t = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'RS256', typ: 'JWT', kid: 'k1', cat: 'cl_B7d4PD111AAA' })}.${b64({ sub, azp: APP, iss: 'https://x.clerk.accounts.dev', iat: t - 5, nbf: t - 5, exp: t + 60, sid: 's1', ...over })}`;
  return `${body}.${crypto.sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')}`;
};
const auth = createClerkAuth({
  publishableKey: 'pk_test_' + Buffer.from('x.clerk.accounts.dev$').toString('base64'), secretKey: 'sk_test_x', appUrl: APP,
  jwtKey: keys.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  lookupEmail: async (id) => (id === 'unverified' ? null : id.includes('@') ? id : `${id}@recess.is`),
});

describe.skipIf(!url)('server (needs TEST_DATABASE_URL)', () => {
  let pool: Pool, server: Server, base: string;
  let clock = '', slackUp = true;
  let sent: { text: string; blocks: any[] }[] = [];
  const now = () => new Date(clock);
  const at = (day: string, hourMT = 12) => { clock = new Date(Date.parse(`${day}T00:00:00Z`) + (hourMT + 7) * 3600000).toISOString(); };
  const all = () => JSON.stringify(sent);

  const slash = async (text: string, userId = 'U06FDAS93', over: { secret?: string; name?: string } = {}) => {
    const body = new URLSearchParams({ user_id: userId, user_name: over.name ?? 'someone', text }).toString();
    const ts = String(Math.floor(now().getTime() / 1000));
    const sig = 'v0=' + crypto.createHmac('sha256', over.secret ?? 'shh').update(`v0:${ts}:${body}`).digest('hex');
    const r = await fetch(`${base}/api/slack/logsteps`, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'x-slack-request-timestamp': ts, 'x-slack-signature': sig } });
    return { status: r.status, body: await r.json() as any };
  };
  let me: string | null = 'jack'; // who is signed in; null = nobody
  const api = async (method: string, path: string, body?: unknown, secret?: string, raw?: string) => {
    const r = await fetch(base + path, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'Content-Type': 'application/json', ...(raw ?? me ? { Authorization: `Bearer ${raw ?? token(me!)}` } : {}), ...(secret ? { 'x-admin-secret': secret } : {}) } });
    return { status: r.status, body: await r.json() as any };
  };
  const cron = (job: string) => api('POST', `/api/cron/${job}`, {}, 'admin');
  const idOf = async (name: string) => (await pool.query('SELECT id FROM users WHERE username=$1', [name])).rows[0].id;
  const put = async (name: string, day: string, steps: number, type = 'Walking') =>
    pool.query('INSERT INTO activity_logs (user_id, step_count, date_logged, activity_type) VALUES ($1,$2,$3,$4)', [await idOf(name), steps, day, type]);

  beforeAll(async () => {
    pool = new Pool({ connectionString: url });
    const app = createApp({ pool, now, auth, signingSecret: 'shh', adminSecret: 'admin', slack: { post: async (text, blocks) => { if (slackUp) sent.push({ text, blocks }); return slackUp; } } });
    await new Promise<void>((r) => { server = app.listen(0, () => r()); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  beforeEach(async () => {
    await pool.query('DROP TABLE IF EXISTS bot_posts, draws, activity_logs, users, teams CASCADE');
    await initDB(pool); sent = []; slackUp = true; me = 'jack'; at('2027-01-05');
  });
  afterAll(async () => { server.close(); await pool.end(); });

  it('survives several copies of the app starting at once on an empty database', async () => {
    await pool.query('DROP TABLE bot_posts, draws, activity_logs, users, teams CASCADE');
    await Promise.all([1, 2, 3, 4].map(() => initDB(pool)));
    expect((await pool.query('SELECT count(*)::int n FROM users')).rows[0].n).toBe(5);
  });

  describe('/logsteps', () => {
    it('logs steps, replies privately and tells the channel', async () => {
      const r = await slash('8,500');
      expect(r.body.response_type).toBe('ephemeral');
      expect(r.body.text).toContain('Logged *8,500* steps (Walking)');
      expect(sent[0].text).toBe('Deuce just logged 8,500 steps');
      expect((await pool.query('SELECT step_count, date_logged FROM activity_logs')).rows).toEqual([{ step_count: 8500, date_logged: '2027-01-05' }]);
    });
    it('supports activities and bonuses, with fixed bonus values', async () => {
      await slash('3000 Running'); await slash('stretch'); await slash('9999 Bonus: Hydration');
      expect((await pool.query('SELECT step_count, activity_type FROM activity_logs ORDER BY id')).rows).toEqual([
        { step_count: 3000, activity_type: 'Running' }, { step_count: 750, activity_type: 'Bonus: Stretch' }, { step_count: 300, activity_type: 'Bonus: Hydration' }]);
    });
    it('rejects forged, stale and nonsense requests', async () => {
      expect((await slash('5000', 'U06FDAS93', { secret: 'wrong' })).status).toBe(401);
      expect((await slash('banana')).body.text).toContain("didn't catch that");
      expect((await slash('60000')).body.text).toContain('50,000');
      expect((await pool.query('SELECT * FROM activity_logs')).rowCount).toBe(0);
    });
    it('is closed before Jan 1 and after the challenge', async () => {
      at('2026-12-31', 23); expect((await slash('5000')).body.text).toContain('starts Friday, January 1');
      at('2027-02-01'); expect((await slash('5000')).body.text).toContain('Walking is done');
      expect((await pool.query('SELECT * FROM activity_logs')).rowCount).toBe(0);
    });
    it('join adds people to the smaller squad, once', async () => {
      expect((await slash('5000', 'UNEW1')).body.text).toContain('/logsteps join');
      expect((await slash('join', 'UNEW1', { name: 'victoria.newton' })).body.text).toContain('The Mood Lifters');
      expect((await slash('join', 'UNEW1')).body.text).toContain('already in, Victoria');
      expect((await slash('5000', 'UNEW1')).body.text).toContain('Logged *5,000*');
    });
    it('does not let typed text ping the channel', async () => {
      await slash('5000 <!channel>');
      expect(all()).not.toContain('<!channel>');
    });
    it('announces the twist the moment it is completed', async () => {
      at('2027-01-01');
      expect((await slash('6000')).body.text).toContain("Today's twist");
      expect((await slash('1000')).body.text).toContain('Twist complete');
      expect((await slash('1000')).body.text).toContain('Twist: done');
    });
    it('still saves steps when Slack is down', async () => {
      slackUp = false;
      expect((await slash('5000')).body.text).toContain('Logged');
      expect((await pool.query('SELECT * FROM activity_logs')).rowCount).toBe(1);
    });
  });

  describe('sign-in', () => {
    const entry = { step_count: 100, activity_type: 'Walking', date_logged: '2027-01-04' };
    it('blocks everything on the website when signed out', async () => {
      me = null;
      for (const p of ['/api/teams', '/api/users', '/api/logs', '/api/prizes', '/api/prizes/1/entries', '/api/me']) expect((await api('GET', p)).status, p).toBe(401);
      for (const [m, p] of [['POST', '/api/logs'], ['PATCH', '/api/logs/1'], ['DELETE', '/api/logs/1']]) expect((await api(m, p, entry)).status).toBe(401);
      expect((await api('GET', '/api/config')).body.publishableKey).toMatch(/^pk_test_/);
      expect(JSON.stringify((await api('GET', '/api/config')).body)).not.toContain('sk_test');
    });
    it('rejects forged, expired, wrong-site and garbage tokens', async () => {
      const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey, old = Math.floor(Date.now() / 1000) - 3600;
      for (const t of [token('jack', {}, other), token('jack', { exp: old }), token('jack', { azp: 'https://evil.example' }), 'garbage']) {
        expect((await api('GET', '/api/me', undefined, undefined, t)).status).toBe(401);
      }
      expect((await api('GET', '/api/me')).status).toBe(200);
    });
    it('only lets verified @recess.is emails in', async () => {
      for (const who of ['jack@gmail.com', 'jack@notrecess.is', 'jack@recess.is.evil.com', 'unverified']) { me = who; expect((await api('GET', '/api/me')).status, who).toBe(403); expect((await api('GET', '/api/logs')).status).toBe(403); }
    });
    it('links each roster email to the right walker and remembers it', async () => {
      for (const name of ['Jack', 'Deuce', 'Ali', 'Courtney', 'Anderson']) {
        me = name.toLowerCase();
        for (let i = 0; i < 2; i++) expect((await api('GET', '/api/me')).body.id).toBe(await idOf(name));
      }
      await initDB(pool); // a redeploy keeps the links
      me = 'jack'; expect((await api('GET', '/api/me')).body.id).toBe(await idOf('Jack'));
    });
    it('only lets you log, edit and delete your own steps', async () => {
      await api('POST', '/api/logs', { ...entry, user_id: await idOf('Deuce') });
      const [row] = (await pool.query('SELECT * FROM activity_logs')).rows;
      expect(row.user_id).toBe(await idOf('Jack'));
      me = 'deuce';
      expect((await api('PATCH', `/api/logs/${row.id}`, { ...entry, step_count: 1 })).status).toBe(404);
      expect((await api('DELETE', `/api/logs/${row.id}`)).status).toBe(404);
      expect((await pool.query('SELECT step_count FROM activity_logs')).rows).toEqual([{ step_count: 100 }]);
    });
    it('sends newcomers to Slack, then links them', async () => {
      me = 'victoria';
      expect((await api('GET', '/api/me')).body).toEqual({ id: null, email: 'victoria@recess.is', claimable: [] });
      expect((await api('GET', '/api/logs')).status).toBe(404);
      await slash('join', 'UVIC', { name: 'victoria.newton' });
      expect((await api('GET', '/api/me')).body.id).toBe(await idOf('Victoria'));
    });
    it('lets a mismatched name claim a Slack joiner, but never a roster walker or a taken one', async () => {
      await slash('join', 'UPAM', { name: 'pamela' });
      me = 'pam';
      const r = (await api('GET', '/api/me')).body;
      expect(r.claimable.map((c: any) => c.username)).toEqual(['Pamela']);
      expect((await api('POST', '/api/me/claim', { user_id: await idOf('Deuce') })).status).toBe(400);
      expect((await api('POST', '/api/me/claim', { user_id: await idOf('Pamela') })).status).toBe(200);
      me = 'someone';
      expect((await api('POST', '/api/me/claim', { user_id: await idOf('Pamela') })).status).toBe(400);
      await api('POST', '/api/admin/unlink', { username: 'Pamela' }, 'admin');
      expect((await api('GET', '/api/me')).body.claimable).toHaveLength(1);
    });
    it('sends pages opened on the other Cloud Run address to the main one, without touching the API', async () => {
      const app = createApp({ pool, now, slack: { post: async () => true }, staticDir: process.cwd(), appUrl: APP });
      const s2: Server = await new Promise((r) => { const x = app.listen(0, () => r(x)); });
      const u = `http://127.0.0.1:${(s2.address() as AddressInfo).port}`;
      const page = await fetch(`${u}/`, { redirect: 'manual' });
      expect([page.status, page.headers.get('location')]).toEqual([302, `${APP}/`]);
      expect((await fetch(`${u}/api/health`, { redirect: 'manual' })).status).toBe(200);
      s2.close();
    });
    it('stays closed if the Clerk keys are missing, while Slack still works', async () => {
      const app = createApp({ pool, now, slack: { post: async () => true }, signingSecret: 'shh' });
      const s2: Server = await new Promise((r) => { const x = app.listen(0, () => r(x)); });
      const u = `http://127.0.0.1:${(s2.address() as AddressInfo).port}`;
      expect((await fetch(`${u}/api/logs`)).status).toBe(503);
      expect((await fetch(`${u}/api/slack/logsteps`, { method: 'POST' })).status).toBe(401); // reached the signature check
      s2.close();
    });
  });

  describe('admin tab', () => {
    const add = (o: object = {}) => api('POST', '/api/manage/walkers', { username: 'Sam', avatar_emoji: '🦊', team_id: 2, email: '', slack_user_id: '', ...o });
    const row = async (name: string) => (await pool.query('SELECT * FROM users WHERE username=$1', [name])).rows[0];
    it('is only for admins', async () => {
      for (const who of ['jack', null]) {
        me = who;
        for (const [m, p] of [['GET', ''], ['POST', ''], ['PATCH', '/1'], ['DELETE', '/1']]) expect((await api(m, `/api/manage/walkers${p}`, m === 'GET' ? undefined : {})).status).toBe(who ? 403 : 401);
      }
      expect((await api('GET', '/api/me')).status).toBe(401);
      me = 'jack'; expect((await api('GET', '/api/me')).body.admin).toBe(false);
      me = 'deuce'; expect((await api('GET', '/api/me')).body.admin).toBe(true);
    });
    it('adds someone who can then sign in by email and join from Slack without a duplicate', async () => {
      me = 'deuce';
      expect((await add({ email: 'Samantha@recess.is' })).status).toBe(200);
      me = 'samantha';
      expect((await api('GET', '/api/me')).body.id).toBe((await row('Sam')).id);
      expect((await slash('join', 'USAMSLACK', { name: 'samantha' })).body.text).toContain("You're in, Sam");
      expect((await slash('5000', 'USAMSLACK')).body.text).toContain('Logged');
      expect((await pool.query('SELECT count(*)::int n FROM users')).rows[0].n).toBe(6);
    });
    it('checks what you type', async () => {
      me = 'deuce';
      for (const bad of [{ username: '' }, { username: 'jack' }, { team_id: 9 }, { avatar_emoji: '' }, { email: 'sam@gmail.com' }, { email: 'sam' }, { slack_user_id: '@sam' }, { slack_user_id: 'U06FBCJUU' }, { email: 'jack@recess.is' }]) {
        expect((await add(bad)).status, JSON.stringify(bad)).toBe(400);
      }
    });
    it('moves people between squads, and restarts do not undo it', async () => {
      me = 'deuce';
      const j = await row('Jack');
      await put('Jack', '2027-01-02', 9000);
      expect((await api('PATCH', `/api/manage/walkers/${j.id}`, { username: 'Jackie', avatar_emoji: '🐢', team_id: 2, email: 'jack@recess.is', slack_user_id: j.slack_user_id })).status).toBe(200);
      await initDB(pool);
      expect(await row('Jackie')).toMatchObject({ id: j.id, team_id: 2, avatar_emoji: '🐢' });
      expect(await row('Jack')).toBeUndefined();
    });
    it('removes only people with no steps, and never yourself', async () => {
      me = 'deuce';
      await put('Jack', '2027-01-02', 9000);
      const del = async (n: string) => (await api('DELETE', `/api/manage/walkers/${await idOf(n)}`)).status;
      expect(await del('Jack')).toBe(400); expect(await del('Deuce')).toBe(400); expect(await del('Ali')).toBe(200);
      await initDB(pool); expect(await row('Ali')).toBeUndefined();
    });
  });

  describe('website API', () => {
    const log = (o: object) => api('POST', '/api/logs', o);
    it('validates entries', async () => {
      const user_id = await idOf('Jack'), ok = { user_id, step_count: 100, activity_type: 'Walking', date_logged: '2027-01-04' };
      expect((await log(ok)).status).toBe(200);
      for (const bad of [{ step_count: -5 }, { step_count: 60000 }, { step_count: 1.5 }, { step_count: '100' }, { date_logged: '2027-01-06' }, { date_logged: '2026-12-31' }, { date_logged: 'x' }, { activity_type: '' }]) {
        expect((await log({ ...ok, ...bad })).status, JSON.stringify(bad)).toBe(400);
      }
    });
    it('edits and deletes, and qualification follows', async () => {
      const user_id = await idOf('Jack');
      await log({ user_id, step_count: 45000, activity_type: 'Walking', date_logged: '2027-01-04' });
      const jack = async () => (await api('GET', '/api/users')).body.find((u: any) => u.id === user_id);
      expect((await jack()).raffle_tickets).toBe(1);
      const id = (await api('GET', '/api/logs')).body[0].id;
      await api('PATCH', `/api/logs/${id}`, { step_count: 4500, activity_type: 'Walking', date_logged: '2027-01-04' });
      expect(await jack()).toMatchObject({ raffle_tickets: 0, banked_steps: 4500 });
      expect((await api('DELETE', `/api/logs/${id}`)).status).toBe(200);
      expect((await api('DELETE', `/api/logs/${id}`)).status).toBe(404);
    });
    it('announces a raffle qualifier for the week the steps belong to, once', async () => {
      at('2027-01-12');
      const user_id = await idOf('Jack');
      await pool.query('SELECT 1');
      for (const step_count of [42000, 500]) await log({ user_id, step_count, activity_type: 'Walking', date_logged: '2027-01-08' });
      expect(sent.filter((m) => m.text.includes('qualified for the week 1 raffle'))).toHaveLength(1);
    });
    it('keeps the grand prize locked until 50%, then reveals it once', async () => {
      const grand = async () => (await api('GET', '/api/prizes')).body.at(-1);
      expect((await grand()).title).toBe('Locked');
      const user_id = await idOf('Jack');
      for (let i = 0; i < 12; i++) await put('Courtney', '2027-01-02', 45000);
      await log({ user_id, step_count: 5000, activity_type: 'Walking', date_logged: '2027-01-03' });
      await log({ user_id, step_count: 5000, activity_type: 'Walking', date_logged: '2027-01-03' });
      expect(sent.filter((m) => m.text.startsWith('Halfway'))).toHaveLength(1);
      expect((await grand()).title).not.toBe('Locked');
    });
    it('keeps the weekly prize secret until the group cracks the vault, then announces it once', async () => {
      const wk1 = async () => (await api('GET', '/api/prizes')).body[0];
      const names = ['Jack', 'Deuce', 'Ali', 'Courtney', 'Anderson'];
      for (let i = 0; i < 29; i++) await put(names[i % 5], C.addDays('2027-01-01', Math.floor(i / 5) % 5), 100, i > 24 ? 'Running' : 'Walking');
      expect(await wk1()).toMatchObject({ title: 'Locked in the vault', vault: { entries: 29, target: 30, open: false } });
      expect(JSON.stringify((await api('GET', '/api/prizes')).body)).not.toContain('Better Sleep Kit');
      const post = { step_count: 100, activity_type: 'Walking', date_logged: '2027-01-05' };
      await api('POST', '/api/logs', post); await api('POST', '/api/logs', post);
      expect(sent.filter((m) => m.text.includes('vault is OPEN'))).toHaveLength(1);
      expect((await wk1()).title).toBe('Better Sleep Kit');
    });
    it('reveals the prize with the winner even if the vault never opened', async () => {
      await put('Jack', '2027-01-02', 45000);
      at('2027-01-11', 9); await cron('morning');
      expect(all()).toContain('Better Sleep Kit');
      expect((await api('GET', '/api/prizes')).body[0]).toMatchObject({ title: 'Better Sleep Kit', winner_name: 'Jack' });
    });
    it('celebrates level ups', async () => {
      await slash('9000'); expect(all()).not.toContain('LEVEL UP');
      await slash('2000'); expect(all()).toContain('LEVEL UP');
    });
    it('protects scheduler and admin routes', async () => {
      for (const p of ['/api/cron/morning', '/api/admin/redraw/1', '/api/admin/test-slack']) {
        expect((await api('POST', p, {})).status).toBe(401);
        expect((await api('POST', p, {}, 'nope')).status).toBe(401);
      }
      expect((await cron('nonsense')).status).toBe(400);
    });
  });

  describe('scheduled posts', () => {
    it('is silent before and after the challenge', async () => {
      for (const d of ['2026-12-31', '2027-02-03', '2027-03-31']) { at(d, 9); await cron('morning'); await cron('evening'); }
      at('2027-01-15', 14); await cron('finale');
      expect(sent).toHaveLength(0);
    });
    it('kicks off on Jan 1 and never double-posts', async () => {
      at('2027-01-01', 9);
      expect((await cron('morning')).body.status).toBe('posted');
      expect((await cron('morning')).body.status).toBe('already-posted');
      expect(sent).toHaveLength(1);
      expect(all()).toContain('STARTS NOW');
      ['U06FBCJUU', 'U06FDAS93', 'U0APEDK5BC2', 'U09NCCX1KMZ', 'U023CK0NK63'].forEach((id) => expect(all()).toContain(`<@${id}>`));
    });
    it('retries after a Slack failure without drawing a second winner', async () => {
      await put('Jack', '2027-01-02', 45000); await put('Ali', '2027-01-02', 45000);
      at('2027-01-11', 9); slackUp = false;
      expect((await cron('morning')).status).toBe(502);
      const w = (await pool.query('SELECT winner_user_id, announced FROM draws WHERE week=1')).rows[0];
      expect(w.announced).toBe(false);
      slackUp = true;
      expect((await cron('morning')).body.status).toBe('posted');
      expect(all()).toContain('WEEK 1 PRIZE WINNER');
      expect((await pool.query('SELECT winner_user_id FROM draws WHERE week=1')).rows[0].winner_user_id).toBe(w.winner_user_id);
    });
    it('previews without posting or drawing', async () => {
      await put('Jack', '2027-01-02', 45000);
      const r = await api('GET', '/api/admin/preview/morning?date=2027-01-11', undefined, 'admin');
      expect(r.body.status).toBe('preview');
      expect(sent).toHaveLength(0);
      expect((await pool.query('SELECT * FROM draws WHERE winner_user_id IS NOT NULL')).rowCount).toBe(0);
    });
    it('can redraw when a winner passes', async () => {
      await put('Jack', '2027-01-02', 45000); await put('Ali', '2027-01-02', 45000);
      at('2027-01-11', 9); await cron('morning');
      const first = (await pool.query('SELECT winner_user_id FROM draws WHERE week=1')).rows[0].winner_user_id;
      expect((await api('POST', '/api/admin/redraw/1', {}, 'admin')).status).toBe(200);
      expect((await pool.query('SELECT winner_user_id FROM draws WHERE week=1')).rows[0].winner_user_id).not.toBe(first);
    });

    it('runs the entire month', async () => {
      const names = ['Jack', 'Deuce', 'Ali', 'Courtney', 'Anderson'];
      for (let d = '2027-01-01', i = 0; d <= '2027-01-31'; d = C.addDays(d, 1), i++) {
        at(d, 9); expect((await cron('morning')).body.status, d).toBe('posted');
        for (const [k, name] of names.entries()) if ((i + k) % 6) await put(name, d, 5200 + ((i * 1373 + k * 2711) % 7000));
        at(d, 17); expect((await cron('evening')).body.status, d).toBe('posted');
      }
      at('2027-02-01', 9); await cron('morning');
      expect(sent.at(-1)!.text).toContain('Week 4 winner');
      at('2027-02-01', 17); await cron('evening');
      expect(sent.at(-1)!.text).toContain('Final hours');
      at('2027-02-01', 23);
      expect((await api('POST', '/api/logs', { user_id: await idOf('Jack'), step_count: 10, activity_type: 'Walking', date_logged: '2027-01-31' })).status).toBe(200);
      at('2027-02-02', 14); await cron('finale'); await cron('finale');
      expect(sent.filter((m) => /grand prize winner is/.test(m.text))).toHaveLength(1);
      expect((await api('POST', '/api/logs', { user_id: await idOf('Jack'), step_count: 10, activity_type: 'Walking', date_logged: '2027-01-31' })).status).toBe(400);
      for (const w of [1, 2, 3, 4]) expect(sent.filter((m) => all() && JSON.stringify(m).includes(`WEEK ${w} PRIZE WINNER`))).toHaveLength(1);
      // Slack's own limits
      for (const m of sent) {
        expect(m.blocks.length).toBeLessThanOrEqual(50);
        for (const b of m.blocks) {
          const t = b.text?.text ?? b.elements?.[0]?.text ?? '-';
          expect(t.length).toBeGreaterThan(0);
          expect(t.length).toBeLessThanOrEqual(b.type === 'header' ? 150 : 3000);
          expect(t).not.toMatch(/undefined|NaN|Infinity|December/);
        }
      }
    });
  });
});
