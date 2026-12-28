# Runbook

## Launch

1. Get the **Signing Secret**: [api.slack.com/apps](https://api.slack.com/apps) > Recess Team Trek > Basic Information > Signing Secret > Show.
2. Open [Google Cloud Shell](https://shell.cloud.google.com), signed in with the Google account that owns the project, and paste this. It asks for the signing secret and a few yes/no questions.

```bash
rm -rf ~/teamtrek && git clone -b claude/great-turing-ckydvx https://github.com/deucethevenow/teamtrek.git ~/teamtrek && bash ~/teamtrek/scripts/deploy.sh
```

3. In the Slack app under **Slash Commands**, check that `/logsteps` uses the Request URL the script prints. If you change it, click Save and reinstall the app.
4. In Slack, type `/logsteps help`.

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

**Approve the prizes:** in `challenge.config.ts` set `PRIZES_APPROVED = true` (edit the prizes first if you like), then redeploy. Until then everything says "Mystery Prize".

**Add someone:** they type `/logsteps join`. To pick their squad or emoji, add them to `ROSTER` and redeploy.

For the next three, run this first in Cloud Shell:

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
| Bot posts nothing | `/invite @Recess Team Trek` in the channel |
| Anything else | Open `$URL/api/health`. All three values should be `true` |
