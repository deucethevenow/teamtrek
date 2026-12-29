import { Pool, PoolClient } from 'pg';
import { CHALLENGE, ROSTER, SQUADS, WEEKS } from '../challenge.config';
import type { Snapshot } from '../shared/challenge';

export const createPool = (): Pool | null => {
  if (!process.env.DATABASE_URL) {
    console.warn('DATABASE_URL is not set. The API will answer 503.');
    return null;
  }
  return new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 5,
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  });
};

/** Creates tables, syncs squads, and loads the starting roster the first time. Safe to run on every boot; never deletes. */
export const initDB = async (pool: Pool) => {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(20270101)'); // two copies starting together take turns
    await setUp(db);
    await db.query('COMMIT');
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {});
    throw err;
  } finally { db.release(); }
};

const setUp = async (pool: PoolClient) => {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS teams (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, color_hex TEXT NOT NULL, icon TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT NOT NULL,
      slack_user_id TEXT UNIQUE,
      team_id INTEGER NOT NULL REFERENCES teams(id),
      avatar_emoji TEXT NOT NULL,
      joined_on TEXT NOT NULL
    );
    ALTER TABLE users ADD COLUMN IF NOT EXISTS clerk_user_id TEXT UNIQUE;
    -- email name used to match a first sign-in; NULL = joined from Slack, not matched yet
    ALTER TABLE users ADD COLUMN IF NOT EXISTS login TEXT;
    CREATE TABLE IF NOT EXISTS activity_logs (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      step_count INTEGER NOT NULL CHECK (step_count > 0),
      date_logged TEXT NOT NULL,
      activity_type TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS activity_logs_user_date ON activity_logs (user_id, date_logged);
    -- week 0 = grand prize. tickets = who was in the hat, kept so any draw can be audited.
    CREATE TABLE IF NOT EXISTS draws (
      week INTEGER PRIMARY KEY,
      winner_user_id INTEGER REFERENCES users(id),
      tickets JSONB,
      drawn_at TIMESTAMPTZ,
      announced BOOLEAN NOT NULL DEFAULT FALSE
    );
    -- one row per one-time Slack post, so retries can never double-post.
    CREATE TABLE IF NOT EXISTS bot_posts (
      key TEXT PRIMARY KEY,
      claimed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      posted_at TIMESTAMPTZ,
      payload JSONB
    );
  `);
  for (const t of SQUADS) {
    await pool.query(
      `INSERT INTO teams (id, name, color_hex, icon) VALUES ($1,$2,$3,$4)
       ON CONFLICT (id) DO UPDATE SET name=$2, color_hex=$3, icon=$4`,
      [t.id, t.name, t.color_hex, t.icon],
    );
  }
  // Only into an empty table: otherwise every restart would undo changes made in the Admin tab.
  if (!(await pool.query('SELECT 1 FROM users LIMIT 1')).rowCount) {
    for (const u of ROSTER) {
      await pool.query(
        `INSERT INTO users (username, slack_user_id, team_id, avatar_emoji, joined_on, login) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (slack_user_id) DO NOTHING`,
        [u.username, u.slack_user_id, u.team_id, u.avatar_emoji, CHALLENGE.start, (u.login ?? u.username).toLowerCase()],
      );
    }
  }
  for (const week of [0, ...WEEKS.map((w) => w.week)]) {
    await pool.query('INSERT INTO draws (week) VALUES ($1) ON CONFLICT DO NOTHING', [week]);
  }
};

export const loadSnapshot = async (pool: Pool): Promise<Snapshot> => {
  const [teams, users, logs] = await Promise.all([
    pool.query('SELECT * FROM teams ORDER BY id'),
    pool.query('SELECT id, username, slack_user_id, team_id, avatar_emoji, joined_on FROM users ORDER BY id'),
    pool.query('SELECT id, user_id, step_count, date_logged, activity_type FROM activity_logs ORDER BY id'),
  ]);
  return { teams: teams.rows, users: users.rows, logs: logs.rows };
};

/** Returns true if the caller now owns this post. A claim that never got posted can be retaken after 5 minutes. */
export const claimPost = async (pool: Pool, key: string, payload: unknown = null) =>
  (await pool.query(
    `INSERT INTO bot_posts (key, payload) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET claimed_at = now(), payload = $2
       WHERE bot_posts.posted_at IS NULL AND bot_posts.claimed_at < now() - interval '5 minutes'
     RETURNING key`, [key, JSON.stringify(payload)])).rowCount === 1;
export const confirmPost = (pool: Pool, key: string) =>
  pool.query('UPDATE bot_posts SET posted_at = now() WHERE key = $1', [key]);
export const releasePost = (pool: Pool, key: string) =>
  pool.query('DELETE FROM bot_posts WHERE key = $1 AND posted_at IS NULL', [key]);
