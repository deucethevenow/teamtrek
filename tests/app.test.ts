import crypto from 'crypto';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { initDB } from '../server/db';
import * as C from '../shared/challenge';

const url = process.env.TEST_DATABASE_URL;
if (url && !/test/.test(url)) throw new Error('TEST_DATABASE_URL must point at a database with "test" in its name; it gets wiped.');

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
  const api = async (method: string, path: string, body?: unknown, secret?: string) => {
    const r = await fetch(base + path, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'Content-Type': 'application/json', ...(secret ? { 'x-admin-secret': secret } : {}) } });
    return { status: r.status, body: await r.json() as any };
  };
  const cron = (job: string) => api('POST', `/api/cron/${job}`, {}, 'admin');
  const idOf = async (name: string) => (await pool.query('SELECT id FROM users WHERE username=$1', [name])).rows[0].id;
  const put = async (name: string, day: string, steps: number, type = 'Walking') =>
    pool.query('INSERT INTO activity_logs (user_id, step_count, date_logged, activity_type) VALUES ($1,$2,$3,$4)', [await idOf(name), steps, day, type]);

  beforeAll(async () => {
    pool = new Pool({ connectionString: url });
    const app = createApp({ pool, now, signingSecret: 'shh', adminSecret: 'admin', slack: { post: async (text, blocks) => { if (slackUp) sent.push({ text, blocks }); return slackUp; } } });
    await new Promise<void>((r) => { server = app.listen(0, () => r()); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  beforeEach(async () => {
    await pool.query('DROP TABLE IF EXISTS bot_posts, draws, activity_logs, users, teams CASCADE');
    await initDB(pool); sent = []; slackUp = true; at('2027-01-05');
  });
  afterAll(async () => { server.close(); await pool.end(); });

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

  describe('website API', () => {
    const log = (o: object) => api('POST', '/api/logs', o);
    it('validates entries', async () => {
      const user_id = await idOf('Jack'), ok = { user_id, step_count: 100, activity_type: 'Walking', date_logged: '2027-01-04' };
      expect((await log(ok)).status).toBe(200);
      for (const bad of [{ step_count: -5 }, { step_count: 60000 }, { step_count: 1.5 }, { step_count: '100' }, { date_logged: '2027-01-06' }, { date_logged: '2026-12-31' }, { date_logged: 'x' }, { user_id: 999 }, { activity_type: '' }]) {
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
      expect((await api('GET', '/api/milestones/50-percent')).body).toMatchObject({ achieved: true, triggeredBy: { username: 'Jack' } });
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
