import path from 'path';
import { createApp } from './server/app';
import { createClerkAuth } from './server/auth';
import { createPool, initDB } from './server/db';
import { createSlackClient } from './server/slack';

const production = process.env.NODE_ENV === 'production';
/** Local testing only: FAKE_TODAY=2027-01-12 makes the app believe it is that day (noon Mountain). */
const fake = !production && process.env.FAKE_TODAY ? new Date(`${process.env.FAKE_TODAY}T19:00:00Z`) : null;

const start = async () => {
  const pool = createPool();
  if (pool) await initDB(pool); // fail loudly: Cloud Run keeps the previous version if this throws
  const app = createApp({
    pool,
    slack: createSlackClient(),
    now: fake ? () => fake : undefined,
    signingSecret: process.env.SLACK_SIGNING_SECRET,
    adminSecret: process.env.ADMIN_SECRET,
    auth: createClerkAuth({
      publishableKey: process.env.CLERK_PUBLISHABLE_KEY?.trim(),
      secretKey: process.env.CLERK_SECRET_KEY?.trim(),
      appUrl: process.env.APP_URL,
    }),
    devUser: production ? undefined : process.env.DEV_USER,
    staticDir: path.resolve('dist'),
    appUrl: production ? process.env.APP_URL : undefined,
  });
  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => console.log(`TeamTrek running on port ${port}`));
};
start().catch((err) => { console.error('Startup failed:', err); process.exit(1); });
