import crypto from 'crypto';
import path from 'path';
import express, { NextFunction, Request, Response } from 'express';
import type { Pool } from 'pg';
import { BONUS_ACTIVITIES, CHALLENGE, JOINER_EMOJIS, WEEKS } from '../challenge.config';
import * as C from '../shared/challenge';
import type { UserRow } from '../shared/challenge';
import { loadSnapshot } from './db';
import { afterLog, Deps, draw, Job, JOBS, runJob } from './jobs';
import * as P from './posts';
import { SlackClient, verifySlackSignature } from './slack';

export interface AppOptions {
  pool: Pool | null;
  slack: SlackClient;
  now?: () => Date;
  signingSecret?: string;
  adminSecret?: string;
  staticDir?: string;
}
type Raw = Request & { rawBody?: string };
class BadInput extends Error {}

const n = (x: number) => x.toLocaleString('en-US');

/** "8500", "8,500", "8.5k" -> 8500. Last year "/logsteps 8,500" silently logged 8 steps. */
export const parseSteps = (raw: string): number | null => {
  const m = /^(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(k)?$/i.exec(raw.trim());
  if (!m || (m[2] && !m[3])) return null;
  return Math.round(Number(m[1].replace(/,/g, '') + (m[2] ?? '')) * (m[3] ? 1000 : 1));
};

const HELP = [
  '*👟 How to use `/logsteps`*',
  '`/logsteps 8500` log today\'s steps (adds to what you already logged today)',
  '`/logsteps 3000 Running` log steps with an activity',
  '`/logsteps stretch` log a bonus activity. Options: ' + BONUS_ACTIVITIES.map((b) => `\`${b.alias}\` (+${n(b.steps)})`).join(', '),
  '`/logsteps join` join the challenge',
].join('\n');

export const createApp = (o: AppOptions) => {
  const now = o.now ?? (() => new Date());
  const today = () => C.todayIn(now());
  const app = express();
  app.disable('x-powered-by');
  const keepRaw = (req: Request, _res: Response, buf: Buffer) => { (req as Raw).rawBody = buf.toString('utf8'); };
  app.use(express.json({ limit: '50kb', verify: keepRaw }));
  app.use(express.urlencoded({ extended: false, limit: '50kb', verify: keepRaw }));

  app.get('/api/health', async (_req, res) => {
    let database = false;
    try { if (o.pool) { await o.pool.query('SELECT 1'); database = true; } } catch { /* reported below */ }
    res.status(database ? 200 : 503).json({ database, slackCommands: !!o.signingSecret, admin: !!o.adminSecret, today: today() });
  });

  app.use('/api', (_req, res, next) => { o.pool ? next() : res.status(503).json({ error: 'Database not connected' }); });
  const pool = o.pool as Pool;
  const deps: Deps = { pool, slack: o.slack, now };

  // ---------- logging rules, shared by web and Slack ----------
  const checkOpen = () => {
    if (today() < CHALLENGE.start) throw new BadInput(`The challenge starts ${C.prettyDate(CHALLENGE.start)}. Save those legs!`);
    if (today() > C.addDays(CHALLENGE.end, 1)) throw new BadInput('The challenge is over and the books are closed. See you next time!');
  };
  const checkEntry = (steps: unknown, type: unknown, day: unknown) => {
    checkOpen();
    if (!Number.isInteger(steps) || (steps as number) < 1 || (steps as number) > CHALLENGE.maxStepsPerEntry) {
      throw new BadInput(`Steps must be a whole number from 1 to ${n(CHALLENGE.maxStepsPerEntry)}.`);
    }
    if (typeof type !== 'string' || !type.trim() || type.length > 80) throw new BadInput('Activity must be 1 to 80 characters.');
    if (!C.isRealDate(day) || !C.inChallenge(day)) throw new BadInput(`Date must be between ${C.prettyDate(CHALLENGE.start)} and ${C.prettyDate(CHALLENGE.end)}.`);
    if (day > today()) throw new BadInput("You can't log steps for a day that hasn't happened yet.");
    const bonus = C.isBonus(type) ? C.bonusByName(type) : undefined;
    if (C.isBonus(type) && !bonus) throw new BadInput('Unknown bonus activity.');
    return { steps: bonus ? bonus.steps : steps as number, type: bonus ? bonus.type : type.trim(), day };
  };
  const addLog = async (user: UserRow, e: { steps: number; type: string; day: string }) => {
    await pool.query('INSERT INTO activity_logs (user_id, step_count, activity_type, date_logged) VALUES ($1,$2,$3,$4)', [user.id, e.steps, e.type, e.day]);
    // Someone who joined late but logs earlier days counts from their first logged day.
    await pool.query('UPDATE users SET joined_on=$2 WHERE id=$1 AND joined_on > $2', [user.id, e.day]);
    // The steps are saved, so a Slack hiccup must not look like a failed log.
    // Capped because Slack gives slash commands 3 seconds to answer.
    await Promise.race([
      afterLog(deps, user, e).catch((err) => console.error('afterLog failed:', err)),
      new Promise((r) => setTimeout(r, 1800)),
    ]);
  };
  const oneUser = async (id: unknown): Promise<UserRow> => {
    const u = Number.isInteger(id) ? (await pool.query('SELECT * FROM users WHERE id=$1', [id])).rows[0] : null;
    if (!u) throw new BadInput('Walker not found.');
    return u;
  };

  // ---------- Slack slash command ----------
  app.post('/api/slack/logsteps', async (req: Raw, res) => {
    if (!o.signingSecret) { console.error('SLACK_SIGNING_SECRET is not set'); return void res.status(503).json({ error: 'Slack commands are not configured' }); }
    if (!verifySlackSignature(o.signingSecret, req.rawBody ?? '', req.get('x-slack-request-timestamp'), req.get('x-slack-signature'), now().getTime())) {
      return void res.status(401).json({ error: 'Bad signature' });
    }
    const say = (text: string) => void res.json({ response_type: 'ephemeral', text });
    try {
      const slackId = String(req.body.user_id ?? '');
      const text = String(req.body.text ?? '').trim();
      const [first = '', ...rest] = text.split(/\s+/);
      const user: UserRow | undefined = (await pool.query('SELECT * FROM users WHERE slack_user_id=$1', [slackId])).rows[0];

      if (!text || first.toLowerCase() === 'help') return say(HELP);
      if (first.toLowerCase() === 'join') {
        if (user) return say(`You're already in, ${user.username}! ${user.avatar_emoji}`);
        if (today() > CHALLENGE.end) return say('This challenge has wrapped up. Catch the next one!');
        const s = await loadSnapshot(pool);
        const size = (id: number) => s.users.filter((u) => u.team_id === id).length;
        const team = [...s.teams].sort((a, b) => size(a.id) - size(b.id) || a.id - b.id)[0];
        const raw = String(req.body.user_name || 'Walker').split(/[._\-\s]/)[0].slice(0, 20) || 'Walker';
        const name = raw[0].toUpperCase() + raw.slice(1);
        const added: UserRow | undefined = (await pool.query(
          `INSERT INTO users (username, slack_user_id, team_id, avatar_emoji, joined_on) VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (slack_user_id) DO NOTHING RETURNING *`,
          [name, slackId, team.id, JOINER_EMOJIS[s.users.length % JOINER_EMOJIS.length], C.maxDate(today(), CHALLENGE.start)])).rows[0];
        if (!added) return say("You're already in!");
        const m = P.joinPost(await loadSnapshot(pool), added);
        await Promise.race([o.slack.post(m.text, m.blocks), new Promise((r) => setTimeout(r, 1500))]);
        return say(`Welcome to ${team.icon} *${team.name}*, ${added.username}! ${added.avatar_emoji}\n${today() < CHALLENGE.start ? `We start ${C.prettyDate(CHALLENGE.start)}.` : 'Log your first steps with `/logsteps 5000`.'}`);
      }
      if (!user) return say("You're not in the challenge yet. Type `/logsteps join` to jump in!");

      const bonus = C.bonusByName(text) ?? (rest.length ? C.bonusByName(rest.join(' ')) : undefined);
      const steps = bonus ? bonus.steps : parseSteps(first);
      if (steps === null) return say(`I didn't catch that. Try \`/logsteps 8500\`.\n\n${HELP}`);
      const day = today();
      if (day > CHALLENGE.end) return say(`Walking is done! To add missing ${CHALLENGE.monthLabel} steps, use the app: ${process.env.APP_URL ?? ''}`);
      const entry = checkEntry(steps, bonus ? bonus.type : rest.join(' ') || 'Walking', day);
      const beforeTwist = C.twistWinners(await loadSnapshot(pool), day).includes(user.id);
      await addLog(user, entry);

      const s = await loadSnapshot(pool);
      const w = C.weekFor(day), week = C.stepsFor(s, user.id, w.start, w.end), need = C.weekThreshold(w) - week;
      const t = C.twistFor(day)!;
      const got = C.twistWinners(s, day).includes(user.id);
      const twist = t.kind === 'closest'
        ? (got ? `${t.icon} You're closest to ${n(t.steps!)} right now! Settled at midnight.` : `${t.icon} Today's twist: ${t.description}`)
        : got ? (beforeTwist ? `${t.icon} Twist: done ✅` : `${t.icon} *Twist complete: ${t.label}!* +1 raffle ticket 🎟️`) : `${t.icon} Today's twist: ${t.description}`;
      return say([
        `✅ Logged *${n(entry.steps)}* steps (${entry.type})`,
        `📅 Today: *${n(C.stepsFor(s, user.id, day, day))}*  |  📊 ${CHALLENGE.monthLabel}: *${n(C.stepsFor(s, user.id))}*`,
        need > 0 ? `🎁 ${n(need)} more by ${C.prettyDate(w.end)} to get in the week ${w.week} raffle` : `🎁 You're in the week ${w.week} raffle!`,
        twist,
      ].join('\n'));
    } catch (err) {
      if (err instanceof BadInput) return say(`🤔 ${err.message}`);
      console.error('Slash command failed:', err);
      return say('❌ Something broke on my end. Please try again in a minute.');
    }
  });

  // ---------- website API ----------
  app.get('/api/teams', async (_req, res) => { res.json((await loadSnapshot(pool)).teams); });
  app.get('/api/users', async (_req, res) => {
    const s = await loadSnapshot(pool);
    const inRaffle = new Set(C.raffleEntries(s, C.weekFor(today()), today()).filter((e) => e.qualified).map((e) => e.user.id));
    const grand = new Set(C.grandQualifiers(s).map((u) => u.id));
    res.json(s.users.map((u) => ({ ...u, banked_steps: C.stepsFor(s, u.id), raffle_tickets: inRaffle.has(u.id) ? 1 : 0, grand_prize_entry: grand.has(u.id) })));
  });
  app.get('/api/logs', async (_req, res) => { res.json((await loadSnapshot(pool)).logs); });
  app.post('/api/logs', async (req, res) => {
    const b = req.body ?? {};
    const user = await oneUser(b.user_id);
    await addLog(user, checkEntry(b.step_count, b.activity_type, b.date_logged));
    res.json({ success: true });
  });
  app.patch('/api/logs/:id', async (req, res) => {
    const e = checkEntry(req.body?.step_count, req.body?.activity_type, req.body?.date_logged);
    const r = await pool.query('UPDATE activity_logs SET step_count=$1, activity_type=$2, date_logged=$3 WHERE id=$4 RETURNING user_id', [e.steps, e.type, e.day, Number(req.params.id) || 0]);
    if (!r.rowCount) return void res.status(404).json({ error: 'Log entry not found' });
    await afterLog(deps, await oneUser(r.rows[0].user_id), undefined, e.day).catch((err) => console.error('afterLog failed:', err));
    res.json({ success: true });
  });
  app.delete('/api/logs/:id', async (req, res) => {
    checkOpen();
    const r = await pool.query('DELETE FROM activity_logs WHERE id=$1', [Number(req.params.id) || 0]);
    if (!r.rowCount) return void res.status(404).json({ error: 'Log entry not found' });
    res.json({ success: true });
  });
  app.get('/api/users/:id/daily-wins', async (req, res) => {
    const id = Number(req.params.id);
    res.json({ userId: id, dailyWins: C.crownCount(await loadSnapshot(pool), id, today()) });
  });
  const unlocked = async (s: C.Snapshot) =>
    C.sumSteps(C.challengeLogs(s)) >= C.groupGoal(s.users) / 2 || !!(await pool.query("SELECT 1 FROM bot_posts WHERE key='milestone:50'")).rowCount;
  app.get('/api/prizes', async (_req, res) => {
    const s = await loadSnapshot(pool);
    const open = await unlocked(s) || today() > CHALLENGE.end;
    const rows = (await pool.query('SELECT * FROM draws ORDER BY week')).rows;
    const view = (week: number, p: C.Prize) => {
      const d = rows.find((r) => r.week === week);
      const w = s.users.find((u) => u.id === d?.winner_user_id);
      return { id: week, week_number: week || null, prize_type: week ? 'weekly' : 'grand', title: p.title, description: p.description, emoji: p.emoji,
        winner_user_id: w?.id ?? null, winner_name: w?.username ?? null, winner_emoji: w?.avatar_emoji ?? null, drawn_at: d?.drawn_at ?? null };
    };
    res.json([...WEEKS.map((w) => view(w.week, C.weeklyPrize(w.week))),
      view(0, open ? C.grandPrize() : { title: 'Locked', emoji: '🔒', description: 'Unlocks when the group reaches 50% of the goal.' })]);
  });
  app.get('/api/prizes/:week/entries', async (req, res) => {
    const w = WEEKS.find((x) => x.week === Number(req.params.week));
    if (!w) return void res.status(400).json({ error: `Week must be 1-${WEEKS.length}` });
    const e = C.raffleEntries(await loadSnapshot(pool), w, today()).filter((x) => x.steps > 0);
    res.json(e.map((x) => ({ user_id: x.user.id, username: x.user.username, avatar_emoji: x.user.avatar_emoji, team_id: x.user.team_id,
      steps: x.steps, qualified: x.qualified, twists: x.twists, tickets: x.tickets })));
  });
  app.get('/api/milestones/50-percent', async (_req, res) => {
    const s = await loadSnapshot(pool);
    if (!(await unlocked(s))) return void res.json({ achieved: false });
    const by = (await pool.query("SELECT u.username, u.avatar_emoji FROM bot_posts b JOIN users u ON u.id = (b.payload->>'user_id')::int WHERE b.key='milestone:50'")).rows[0] ?? null;
    res.json({ achieved: true, totalStepsAtTrigger: C.sumSteps(C.challengeLogs(s)), goal: C.groupGoal(s.users), triggeredBy: by, grandPrize: C.grandPrize() });
  });

  // ---------- scheduler + admin (need the secret) ----------
  const admin = (req: Request, res: Response, next: NextFunction) => {
    const a = crypto.createHash('sha256').update(req.get('x-admin-secret') ?? '').digest();
    const b = crypto.createHash('sha256').update(o.adminSecret ?? '').digest();
    if (!o.adminSecret || !crypto.timingSafeEqual(a, b)) return void res.status(401).json({ error: 'Admin secret required' });
    next();
  };
  const jobOf = (v: unknown): Job => { if (!JOBS.includes(v as Job)) throw new BadInput(`Job must be one of: ${JOBS.join(', ')}`); return v as Job; };
  app.post('/api/cron/:job', admin, async (req, res) => {
    const r = await runJob(deps, jobOf(req.params.job));
    console.log('job', JSON.stringify(r));
    res.status(r.status === 'failed' ? 502 : 200).json(r); // 502 makes Cloud Scheduler retry
  });
  app.get('/api/admin/preview/:job', admin, async (req, res) => {
    const date = req.query.date;
    if (date !== undefined && !C.isRealDate(date)) throw new BadInput('date must be YYYY-MM-DD');
    res.json(await runJob(deps, jobOf(req.params.job), { preview: true, date: date as string | undefined }));
  });
  app.post('/api/admin/test-slack', admin, async (_req, res) => {
    const ok = await o.slack.post('Step challenge bot check', [{ type: 'section', text: { type: 'mrkdwn', text: '👟 _Tap tap_... is this thing on? The step challenge bot is warmed up.' } }]);
    res.status(ok ? 200 : 502).json({ ok });
  });
  /** For when a winner passes on a prize, like Courtney did last year. */
  app.post('/api/admin/redraw/:week', admin, async (req, res) => {
    const week = Number(req.params.week);
    const row = (await pool.query('SELECT * FROM draws WHERE week=$1', [week])).rows[0];
    if (!row?.winner_user_id || !WEEKS.some((w) => w.week === week)) throw new BadInput('That week has no winner to replace.');
    const s = await loadSnapshot(pool);
    await pool.query('UPDATE draws SET winner_user_id=NULL WHERE week=$1', [week]);
    const winner = await draw(pool, s, week, today(), [row.winner_user_id]);
    if (!winner) {
      await pool.query('UPDATE draws SET winner_user_id=$2 WHERE week=$1', [week, row.winner_user_id]);
      throw new BadInput('Nobody else qualified, so the original winner stands.');
    }
    const d = (await pool.query('SELECT * FROM draws WHERE week=$1', [week])).rows[0];
    const total = d.tickets.reduce((a: number, t: any) => a + t.tickets, 0);
    const m = P.winnerPost({ week, user: winner, people: d.tickets.length, totalTickets: total, tickets: d.tickets.find((t: any) => t.user_id === winner.id).tickets });
    if (await o.slack.post(m.text, m.blocks)) await pool.query('UPDATE draws SET announced=TRUE WHERE week=$1', [week]);
    res.json({ week, winner: winner.username });
  });

  app.use('/api', (_req, res) => { res.status(404).json({ error: 'Not found' }); });
  if (o.staticDir) {
    app.use(express.static(o.staticDir));
    app.use((_req, res) => { res.sendFile(path.join(o.staticDir!, 'index.html')); });
  }
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof BadInput) return void res.status(400).json({ error: err.message });
    if (err?.status >= 400 && err.status < 500) return void res.status(err.status).json({ error: 'Bad request' });
    console.error('Request failed:', err);
    res.status(500).json({ error: 'Something went wrong' });
  });
  return app;
};
