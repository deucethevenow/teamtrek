# TeamTrek: the Recess Step Challenge

A team step challenge with a website, a Slack bot and prize drawings.
**This season: January 1-31, 2027.**

- **Launching or running it?** Read [docs/RUNBOOK.md](docs/RUNBOOK.md).
- **Adding people or changing squads?** Use the Admin tab in the app.
- **Changing dates, prizes or twists?** Edit [`challenge.config.ts`](challenge.config.ts), then redeploy. Nothing else needs to change.

## How the game works

| | |
|---|---|
| Daily goal | 7,000 steps |
| Squads | Two. Scored on average steps per walker per day, so uneven squads are fair |
| Weekly raffle | Reach 60% of the week's goal to get a ticket. Drawn Mondays in the 9 AM post |
| Prize vault | Each weekly prize stays secret until the group logs enough entries that week (up to 3 a day per person count). A hint shows at halfway. If it never opens, the prize is revealed with the winner |
| Levels | 8 levels based on your total steps, from Couch Commander to Walking Legend |
| Daily Twist | A mini-challenge every morning. Completing it adds a raffle ticket |
| Grand prize | Reach 151,900 steps (70%). Revealed when the group hits 50%. Drawn Feb 2, 2 PM MT |

Week 1 runs Jan 1-10 (Jan 1 is a Friday) and needs 42,000 steps. Weeks 2-4 run Monday-Sunday and need 29,400.

## Slack

| Command | What it does |
|---|---|
| `/logsteps 8500` | Log today's steps |
| `/logsteps 3000 Running` | Log steps with an activity |
| `/logsteps stretch` | Log a bonus activity |
| `/logsteps join` | Join the challenge (lands on the smaller squad) |
| `/logsteps help` | Show all options |

Automatic posts (Mountain Time): 9 AM recap, 5 PM push, plus posts when someone logs, qualifies, or the group hits 50% / 100%. Outside the challenge dates the bot stays silent.

## Sign-in and security

The website uses [Clerk](https://clerk.com). You need a verified work email (`emailDomain` in the config), and you can only log, edit or delete your own steps. On first sign-in, `sam@...` is linked to the walker named Sam; people who aren't on the list run `/logsteps join` in Slack first. These rules are enforced by our server, not by Clerk settings.

Slack commands are verified with Slack's signing secret, and prize drawings and scheduled posts need an admin secret. All keys live in Google Secret Manager, never in this repo.

## Development

```bash
npm install
```
```bash
npm run dev:server
```
```bash
npm run dev
```

Needs Node 20+ and Postgres; copy `.env.example` to `.env` and export its values. Without a Slack token, posts print to the console. Set `DEV_USER=Deuce` to skip sign-in locally.

```bash
TEST_DATABASE_URL=postgresql://postgres@localhost:5432/teamtrek_test npm test
```

The test database is wiped on every run. Without `TEST_DATABASE_URL` only the rules tests run.

| Path | What's there |
|---|---|
| `challenge.config.ts` | Everything you'd change between seasons |
| `shared/challenge.ts` | The rules: weeks, twists, squads, raffles |
| `server/` | API, Slack messages, scheduled jobs |
| `components/`, `App.tsx` | Website |
| `scripts/deploy.sh` | One-command deploy |

MIT License
