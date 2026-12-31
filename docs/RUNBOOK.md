# Runbook

## Launch

1. Get the **Signing Secret**: [api.slack.com/apps](https://api.slack.com/apps) > Recess Step Challenge > Basic Information > Signing Secret > Show.
2. Create the sign-in app: [dashboard.clerk.com](https://dashboard.clerk.com) > Create application > name it, turn on **Email** and **Google** > Create. Keep the **API keys** page open. The free development keys (`pk_test_`, `sk_test_`) are fine for this: they allow up to 100 people and need no DNS or custom domain (Book It is set up the same way). Make a new Clerk app; don't reuse Book It's.
3. Open [Google Cloud Shell](https://shell.cloud.google.com), signed in with the Google account that owns the project, and paste this. It asks for the signing secret, the two Clerk keys and a few yes/no questions.

```bash
rm -rf ~/teamtrek && git clone -b claude/great-turing-ckydvx https://github.com/deucethevenow/teamtrek.git ~/teamtrek && bash ~/teamtrek/scripts/deploy.sh
```

4. In the Slack app under **Slash Commands**, check that `/logsteps` uses the Request URL the script prints. If you change it, click Save and reinstall the app.
5. In Slack, type `/logsteps help`. Then open the app and sign in with your work email.

The Jan 1, 9 AM MT kickoff post then goes out by itself. Running the script again is always safe.

## Calendar

| When (MT) | What happens |
|---|---|
| Fri Jan 1, 9 AM | Kickoff post |
| Daily 9 AM / 5 PM | Recap + twist / afternoon push |
| Mon Jan 11, 18, 25, Feb 1, 9 AM | Weekly winner drawn |
| Mon Feb 1, 5 PM | Last call. Logging closes at midnight |
| Tue Feb 2, 2 PM | Grand prize and awards |

## Common jobs

**Change a prize:** edit `WEEKLY_PRIZES` or `GRAND_PRIZE` in `challenge.config.ts`, then redeploy. To hide them all as "Mystery Prize", set `PRIZES_APPROVED = false`.

**Make the prize vault easier or harder:** change `entriesPerWalkerDay` under `VAULT` in `challenge.config.ts` (lower is easier), then redeploy.

**Add someone, or change a name, emoji or squad:** use the **Admin** tab in the app. No redeploy needed. People can also add themselves with `/logsteps join`.

**Make someone else an admin:** add their Slack member ID to `ADMINS` in `challenge.config.ts`, then redeploy.

For the commands below, run this first in Cloud Shell:

```bash
URL=https://teamtrek-1024587728322.us-central1.run.app; ADMIN=$(gcloud secrets versions access latest --secret=TEAMTREK_ADMIN_SECRET --project=gen-lang-client-0271258032)
```

**Preview a post without sending it** (`morning`, `evening` or `finale`, any date):

```bash
curl -s -H "x-admin-secret: $ADMIN" "$URL/api/admin/preview/morning?date=2027-01-01"
```

**A daily post didn't show up.** Send today's now. It can't double-post:

```bash
curl -X POST -H "x-admin-secret: $ADMIN" "$URL/api/cron/morning"
```

**Someone picked the wrong profile when signing in.** This lets them choose again:

```bash
curl -X POST -H "x-admin-secret: $ADMIN" -H 'Content-Type: application/json' -d '{"username":"Sam"}' "$URL/api/admin/unlink"
```

**Replace the Clerk keys:**

```bash
RESET_CLERK=1 bash ~/teamtrek/scripts/deploy.sh
```

**A weekly winner passes on the prize.** Draw someone else (week 1 here) and announce it:

```bash
curl -X POST -H "x-admin-secret: $ADMIN" "$URL/api/admin/redraw/1"
```

## After the challenge

Posts stop on their own. To stop paying for the server and database:

```bash
gcloud run services update teamtrek --min-instances=0 --region=us-central1 --project=gen-lang-client-0271258032
```
```bash
gcloud sql instances patch teamtrek-db --activation-policy=NEVER --project=gen-lang-client-0271258032
```

## Troubleshooting

| Symptom | Fix |
|---|---|
| `/logsteps` says "dispatch_failed" | Wrong Request URL, or the signing secret is wrong |
| Bot posts nothing | `/invite @Recess Step Challenge` in the channel |
| Anything else | Open `$URL/api/health`. `database`, `slackCommands`, `admin` and `signIn` should all be `true` |
| "Please sign in" right after signing in | Clerk doesn't know the app's address. Run the deploy script again; it sets that |
