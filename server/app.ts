import crypto from 'crypto';
import path from 'path';
import express, { NextFunction, Request, Response } from 'express';
import type { Pool } from 'pg';
import { ADMINS, BONUS_ACTIVITIES, CHALLENGE, JOINER_EMOJIS, SQUADS, WEEKS } from '../challenge.config';
import * as C from '../shared/challenge';
import type { UserRow } from '../shared/challenge';
import type { Auth } from './auth';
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
  auth?: Auth;
  /** Local development only: act as this walker without signing in */
  devUser?: string;
  staticDir?: string;
  /** The one address people should use. Pages opened on any other address are sent here. */
  appUrl?: string;
}
type Raw = Request & { rawBody?: string };
type Account = UserRow & { login: string | null; clerk_user_id: string | null };
type Walker = Request & { walker: UserRow };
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
    res.status(database ? 200 : 503).json({ database, slackCommands: !!o.signingSecret, admin: !!o.adminSecret, signIn: !!o.auth, today: today() });
  });

  /** The publishable key is meant to be public; the secret key never leaves the server. */
  app.get('/api/config', (_req, res) => { res.json({ publishableKey: o.auth?.publishableKey ?? null, dev: !!o.devUser }); });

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
        // An admin may have added them without a Slack ID. Same name = same person, so connect instead of duplicating.
        const handle = String(req.body.user_name ?? '').toLowerCase();
        const waiting = (await pool.query(
          `UPDATE users SET slack_user_id=$1 WHERE id = (SELECT id FROM users WHERE slack_user_id IS NULL AND (login=$2 OR lower(username) IN ($2,$3)) ORDER BY id LIMIT 1) RETURNING *`,
          [slackId, handle, handle.split(/[._\-\s]/)[0]])).rows[0];
        if (waiting) return say(`You're in, ${waiting.username}! ${waiting.avatar_emoji} An admin already set you up. Log steps with \`/logsteps 5000\`.`);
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
      const v = C.vaultFor(s, w, day), lv = C.levelFor(C.stepsFor(s, user.id));
      return say([
        `✅ Logged *${n(entry.steps)}* steps (${entry.type})`,
        `📅 Today: *${n(C.stepsFor(s, user.id, day, day))}*  |  📊 ${CHALLENGE.monthLabel}: *${n(C.stepsFor(s, user.id))}*`,
        need > 0 ? `🎁 ${n(need)} more by ${C.prettyDate(w.end)} to get in the week ${w.week} raffle` : `🎁 You're in the week ${w.week} raffle!`,
        v.open ? `🔓 The week ${w.week} vault is open: *${C.weeklyPrize(w.week).title}*` : `🔐 Vault: ${v.entries} of ${v.target} entries. Yours just turned the dial.`,
        lv.next ? `${lv.emoji} Level ${lv.number}, ${lv.name}. ${n(lv.next.steps - C.stepsFor(s, user.id))} steps to ${lv.next.name}` : `${lv.emoji} Level ${lv.number}, ${lv.name}. Top of the mountain!`,
        twist,
      ].join('\n'));
    } catch (err) {
      if (err instanceof BadInput) return say(`🤔 ${err.message}`);
      console.error('Slash command failed:', err);
      return say('❌ Something broke on my end. Please try again in a minute.');
    }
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
  /** If someone linked themselves to the wrong profile: POST {"username":"Victoria"} */
  app.post('/api/admin/unlink', admin, async (req, res) => {
    const r = await pool.query('UPDATE users SET clerk_user_id=NULL WHERE username=$1', [String(req.body?.username ?? '')]);
    res.json({ unlinked: r.rowCount });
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

  // ---------- sign-in ----------
  const bearer = (req: Request) => /^Bearer (.+)$/.exec(req.get('authorization') ?? '')?.[1];
  const isAdmin = (u: UserRow) => !!u.slack_user_id && ADMINS.includes(u.slack_user_id);
  const link = async (walkerId: number, clerkId: string): Promise<UserRow | undefined> =>
    (await pool.query('UPDATE users SET clerk_user_id=$2 WHERE id=$1 AND clerk_user_id IS NULL RETURNING *', [walkerId, clerkId])).rows[0];
  type Session = { walker?: UserRow; clerkId?: string; email?: string; status: number; error?: string };

  /** Works out which walker is calling. The first visit links their Clerk account to their walker. */
  const session = async (req: Request): Promise<Session> => {
    if (o.devUser) {
      const walker = (await pool.query('SELECT * FROM users WHERE username=$1', [o.devUser])).rows[0];
      return walker ? { walker, status: 200 } : { status: 500, error: `DEV_USER "${o.devUser}" is not a walker` };
    }
    if (!o.auth) return { status: 503, error: 'Sign-in is not set up yet.' };
    const who = await o.auth.identify(bearer(req));
    if (!who) return { status: 401, error: 'Please sign in.' };
    const known = (await pool.query('SELECT * FROM users WHERE clerk_user_id=$1', [who.clerkId])).rows[0];
    if (known) return { walker: known, clerkId: who.clerkId, status: 200 };
    const email = (await who.email())?.toLowerCase();
    if (!email?.endsWith(`@${CHALLENGE.emailDomain}`)) {
      return { status: 403, error: `Please sign in with your @${CHALLENGE.emailDomain} email.` };
    }
    const local = email.split('@')[0];
    const free: Account[] = (await pool.query('SELECT * FROM users WHERE clerk_user_id IS NULL ORDER BY id')).rows;
    const exact = free.filter((u) => (u.login ?? u.username.toLowerCase()) === local);
    const loose = free.filter((u) => !u.login && u.username.toLowerCase() === local.split(/[._-]/)[0]);
    const match = exact.length ? exact : loose;
    const walker = match.length === 1 ? await link(match[0].id, who.clerkId) : undefined;
    return walker ? { walker, clerkId: who.clerkId, status: 200 } : { clerkId: who.clerkId, email, status: 404, error: 'You are signed in, but not in the challenge yet.' };
  };
  const signedIn = async (req: Request, res: Response, next: NextFunction) => {
    const me = await session(req);
    if (!me.walker) return void res.status(me.status).json({ error: me.error });
    (req as Walker).walker = me.walker;
    next();
  };
  /** Walkers with no known email who haven't signed in. Anyone with a known email is never offered to somebody else. */
  const claimable = async (): Promise<UserRow[]> => (await pool.query('SELECT * FROM users WHERE clerk_user_id IS NULL AND login IS NULL ORDER BY id')).rows;

  app.get('/api/me', async (req, res) => {
    const me = await session(req);
    if (me.walker) return void res.json({ id: me.walker.id, admin: isAdmin(me.walker) });
    if (me.status !== 404) return void res.status(me.status).json({ error: me.error });
    res.json({ id: null, email: me.email, claimable: (await claimable()).map((u: UserRow) => ({ id: u.id, username: u.username, avatar_emoji: u.avatar_emoji })) });
  });
  app.post('/api/me/claim', async (req, res) => {
    const me = await session(req);
    if (me.walker) return void res.json({ id: me.walker.id });
    if (me.status !== 404) return void res.status(me.status).json({ error: me.error });
    const pick = (await claimable()).find((u: UserRow) => u.id === req.body?.user_id);
    const walker = pick && await link(pick.id, me.clerkId!);
    if (!walker) throw new BadInput('That profile is already taken.');
    res.json({ id: walker.id });
  });

  // ---------- website API: everything below needs a signed-in walker ----------
  app.use('/api', signedIn);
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
    await addLog((req as unknown as Walker).walker, checkEntry(b.step_count, b.activity_type, b.date_logged));
    res.json({ success: true });
  });
  // You can only change your own entries; someone else's looks like it doesn't exist.
  app.patch('/api/logs/:id', async (req, res) => {
    const { walker } = req as unknown as Walker;
    const e = checkEntry(req.body?.step_count, req.body?.activity_type, req.body?.date_logged);
    const r = await pool.query('UPDATE activity_logs SET step_count=$1, activity_type=$2, date_logged=$3 WHERE id=$4 AND user_id=$5', [e.steps, e.type, e.day, Number(req.params.id) || 0, walker.id]);
    if (!r.rowCount) return void res.status(404).json({ error: 'Log entry not found' });
    await afterLog(deps, walker, undefined, e.day).catch((err) => console.error('afterLog failed:', err));
    res.json({ success: true });
  });
  app.delete('/api/logs/:id', async (req, res) => {
    checkOpen();
    const r = await pool.query('DELETE FROM activity_logs WHERE id=$1 AND user_id=$2', [Number(req.params.id) || 0, (req as unknown as Walker).walker.id]);
    if (!r.rowCount) return void res.status(404).json({ error: 'Log entry not found' });
    res.json({ success: true });
  });
  const unlocked = async (s: C.Snapshot) =>
    C.sumSteps(C.challengeLogs(s)) >= C.groupGoal(s.users) / 2 || !!(await pool.query("SELECT 1 FROM bot_posts WHERE key='milestone:50'")).rowCount;
  app.get('/api/prizes', async (_req, res) => {
    const s = await loadSnapshot(pool);
    const open = await unlocked(s) || today() > CHALLENGE.end;
    const rows = (await pool.query('SELECT * FROM draws ORDER BY week')).rows;
    // A week's prize stays secret until its vault opens or its winner has been drawn.
    const vaults = WEEKS.map((w) => C.vaultFor(s, w, today()));
    const shown = (week: number) => vaults[week - 1].open || !!rows.find((r) => r.week === week)?.winner_user_id;
    const view = (week: number, p: C.Prize) => {
      const d = rows.find((r) => r.week === week);
      const w = s.users.find((u) => u.id === d?.winner_user_id);
      return { id: week, week_number: week || null, prize_type: week ? 'weekly' : 'grand', title: p.title, description: p.description, emoji: p.emoji,
        winner_user_id: w?.id ?? null, winner_name: w?.username ?? null, winner_emoji: w?.avatar_emoji ?? null, drawn_at: d?.drawn_at ?? null, vault: week ? { ...vaults[week - 1], open: shown(week) } : null };
    };
    res.json([...WEEKS.map((w) => view(w.week, shown(w.week) ? C.weeklyPrize(w.week) : C.LOCKED_PRIZE)),
      view(0, open ? C.grandPrize() : { title: 'Locked', emoji: '🔒', description: 'Unlocks when the group reaches 50% of the goal.' })]);
  });
  app.get('/api/prizes/:week/entries', async (req, res) => {
    const w = WEEKS.find((x) => x.week === Number(req.params.week));
    if (!w) return void res.status(400).json({ error: `Week must be 1-${WEEKS.length}` });
    const e = C.raffleEntries(await loadSnapshot(pool), w, today()).filter((x) => x.steps > 0);
    res.json(e.map((x) => ({ user_id: x.user.id, username: x.user.username, avatar_emoji: x.user.avatar_emoji, team_id: x.user.team_id,
      steps: x.steps, qualified: x.qualified, twists: x.twists, tickets: x.tickets })));
  });
  // ---------- Admin tab (people listed in ADMINS) ----------
  app.use('/api/manage', (req, res, next) => { isAdmin((req as unknown as Walker).walker) ? next() : res.status(403).json({ error: 'Admins only.' }); });
  const readWalker = async (b: any, id: number | null) => {
    const text = (v: unknown) => String(v ?? '').trim();
    const username = text(b?.username), avatar_emoji = text(b?.avatar_emoji), slack = text(b?.slack_user_id).toUpperCase() || null;
    if (!username || username.length > 30) throw new BadInput('Name must be 1 to 30 characters.');
    if (!avatar_emoji || avatar_emoji.length > 16) throw new BadInput('Pick one emoji.');
    if (!SQUADS.some((t) => t.id === b?.team_id)) throw new BadInput('Pick a squad.');
    if (slack && !/^[UW][A-Z0-9]{6,}$/.test(slack)) throw new BadInput('That Slack ID looks off. It starts with U, like U06ABC1234.');
    const [login, domain, extra] = text(b?.email).toLowerCase().split('@');
    if (extra !== undefined || (login && domain !== CHALLENGE.emailDomain)) throw new BadInput(`Email must be a full @${CHALLENGE.emailDomain} address.`);
    const clash = (await pool.query(
      `SELECT username FROM users WHERE id IS DISTINCT FROM $1 AND (lower(username)=lower($2) OR slack_user_id=$3 OR login=$4) LIMIT 1`,
      [id, username, slack, login || null])).rows[0];
    if (clash) throw new BadInput(`${clash.username} already uses that name, email or Slack ID.`);
    return [username, avatar_emoji, b.team_id, slack, login || null];
  };
  app.get('/api/manage/walkers', async (_req, res) => {
    const s = await loadSnapshot(pool);
    const rows: Account[] = (await pool.query('SELECT * FROM users ORDER BY team_id, id')).rows;
    res.json(rows.map((u) => ({ id: u.id, username: u.username, avatar_emoji: u.avatar_emoji, team_id: u.team_id, slack_user_id: u.slack_user_id,
      email: u.login ? `${u.login}@${CHALLENGE.emailDomain}` : null, signed_in: !!u.clerk_user_id, steps: C.stepsFor(s, u.id), entries: s.logs.filter((l) => l.user_id === u.id).length })));
  });
  app.post('/api/manage/walkers', async (req, res) => {
    const v = await readWalker(req.body, null);
    const r = await pool.query('INSERT INTO users (username, avatar_emoji, team_id, slack_user_id, login, joined_on) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [...v, C.maxDate(today(), CHALLENGE.start)]);
    res.json({ id: r.rows[0].id });
  });
  app.patch('/api/manage/walkers/:id', async (req, res) => {
    const id = Number(req.params.id) || 0, { walker } = req as unknown as Walker;
    const v = await readWalker(req.body, id);
    if (id === walker.id && v[3] !== walker.slack_user_id) throw new BadInput("You can't change your own Slack ID. It's what makes you an admin.");
    const r = await pool.query('UPDATE users SET username=$1, avatar_emoji=$2, team_id=$3, slack_user_id=$4, login=$5 WHERE id=$6', [...v, id]);
    if (!r.rowCount) return void res.status(404).json({ error: 'Walker not found' });
    res.json({ success: true });
  });
  app.delete('/api/manage/walkers/:id', async (req, res) => {
    const id = Number(req.params.id) || 0;
    if (id === (req as unknown as Walker).walker.id) throw new BadInput("You can't remove yourself.");
    // Never throw away steps: only someone who hasn't logged anything can be removed.
    const r = await pool.query(
      `DELETE FROM users u WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM activity_logs WHERE user_id=u.id) AND NOT EXISTS (SELECT 1 FROM draws WHERE winner_user_id=u.id)`, [id]);
    if (!r.rowCount) throw new BadInput('Only people with no logged steps can be removed.');
    res.json({ success: true });
  });

  app.use('/api', (_req, res) => { res.status(404).json({ error: 'Not found' }); });
  if (o.staticDir) {
    // Cloud Run gives every service two addresses, but Clerk sign-in is tied to one.
    const home = o.appUrl ? new URL(o.appUrl) : null;
    app.use((req, res, next) => { home && req.get('host') !== home.host ? res.redirect(302, home.origin + '/') : next(); });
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
