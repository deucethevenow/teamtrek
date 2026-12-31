#!/usr/bin/env bash
# Deploys the step challenge to Google Cloud. Safe to run again at any time:
# it only creates what is missing, and it never touches last year's data
# (this season gets its own database on the same server).
#
# Run it from Google Cloud Shell: https://shell.cloud.google.com
set -euo pipefail
cd "$(dirname "$0")/.."

PROJECT="${PROJECT:-gen-lang-client-0271258032}"
REGION="${REGION:-us-central1}"
SERVICE="${SERVICE:-teamtrek}"
INSTANCE="${INSTANCE:-teamtrek-db}"
DB_NAME="${DB_NAME:-teamtrek_2027}"
DB_USER="${DB_USER:-teamtrek_app}"
CHANNEL="${CHANNEL:-C0D22JQ6M8Q}"   # recess-step-challenge

say()  { printf '\n\033[1;36m== %s\033[0m\n' "$*"; }
fail() { printf '\n\033[1;31mSTOPPED: %s\033[0m\n' "$*" >&2; exit 1; }
ask()  { local a; read -r -p "$1 [y/N] " a; [[ "$a" =~ ^[Yy] ]]; }
g()    { gcloud --project="$PROJECT" --quiet "$@"; }
has_secret() { g secrets describe "$1" >/dev/null 2>&1; }
put_secret() { # name, value on stdin
  if has_secret "$1"; then g secrets versions add "$1" --data-file=- >/dev/null
  else g secrets create "$1" --replication-policy=automatic --data-file=- >/dev/null; fi
}

say "Checking access to project $PROJECT"
NUMBER=$(g projects describe "$PROJECT" --format='value(projectNumber)') || fail "Can't open the project. Is Cloud Shell signed in with the right Google account?"
URL="https://${SERVICE}-${NUMBER}.${REGION}.run.app"
RUN_SA="${NUMBER}-compute@developer.gserviceaccount.com"
g services enable run.googleapis.com sqladmin.googleapis.com secretmanager.googleapis.com cloudscheduler.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

say "Database server"
STATE=$(g sql instances describe "$INSTANCE" --format='value(settings.activationPolicy)' 2>/dev/null) || fail "Database server '$INSTANCE' no longer exists. Tell Claude, and it can add a step to create a new one."
if [[ "$STATE" != "ALWAYS" ]]; then echo "It's paused. Starting it (takes a few minutes)..."; g sql instances patch "$INSTANCE" --activation-policy=ALWAYS; fi
CONNECTION=$(g sql instances describe "$INSTANCE" --format='value(connectionName)')
g sql databases describe "$DB_NAME" --instance="$INSTANCE" >/dev/null 2>&1 || g sql databases create "$DB_NAME" --instance="$INSTANCE"
if ! has_secret TEAMTREK_DATABASE_URL; then
  PW=$(openssl rand -hex 24)
  if g sql users list --instance="$INSTANCE" --format='value(name)' | grep -qx "$DB_USER"; then
    g sql users set-password "$DB_USER" --instance="$INSTANCE" --password="$PW"
  else g sql users create "$DB_USER" --instance="$INSTANCE" --password="$PW"; fi
  printf 'postgresql://%s:%s@/%s?host=/cloudsql/%s' "$DB_USER" "$PW" "$DB_NAME" "$CONNECTION" | put_secret TEAMTREK_DATABASE_URL
fi

say "Slack keys"
# Asked for once. Run with RESET_SLACK=1 to switch to a different Slack app.
keep() { [[ -z "${RESET_SLACK:-}" ]] && has_secret "$1"; }
keep SLACK_BOT_TOKEN || { read -r -s -p "Slack Bot Token (Slack app > OAuth & Permissions, starts with xoxb-): " V; echo; [[ "$V" == xoxb-* ]] || fail "The bot token should start with xoxb-. Run the script again."; printf '%s' "$V" | put_secret SLACK_BOT_TOKEN; }
keep TEAMTREK_SIGNING_SECRET || { read -r -s -p "Slack Signing Secret (Slack app > Basic Information > Signing Secret > Show): " V; echo; [[ "$V" =~ ^[0-9a-f]{32}$ ]] || fail "That doesn't look like a signing secret (32 letters/numbers). Run the script again."; printf '%s' "$V" | put_secret TEAMTREK_SIGNING_SECRET; }
if ! has_secret SLACK_CHANNEL_ID || [[ "$(g secrets versions access latest --secret=SLACK_CHANNEL_ID)" != "$CHANNEL" ]]; then printf '%s' "$CHANNEL" | put_secret SLACK_CHANNEL_ID; fi
has_secret TEAMTREK_ADMIN_SECRET || openssl rand -hex 32 | tr -d '\n' | put_secret TEAMTREK_ADMIN_SECRET
ADMIN=$(g secrets versions access latest --secret=TEAMTREK_ADMIN_SECRET)

say "Clerk keys (website sign-in)"
# Asked for once. Run with RESET_CLERK=1 to replace them later.
check_clerk() { # prints what's wrong, or nothing if the keys work
  [[ "$PK" =~ ^pk_(test|live)_[A-Za-z0-9+/=_-]+$ ]] || { echo "The publishable key should start with pk_test_ and have no dots or spaces in it."; return; }
  [[ "$SK" == sk_* ]] || { echo "The secret key should start with sk_test_. What you pasted starts with \"${SK:0:3}\"."; return; }
  [[ "$SK" =~ ^sk_(test|live)_[A-Za-z0-9]+$ ]] || { echo "The secret key has characters that don't belong. If it was showing as dots, use Clerk's copy button instead of selecting it."; return; }
  # Live keys load sign-in from clerk.<app address>, which needs DNS we can't add on a run.app address.
  if [[ "$PK$SK" == *_live_* && "$URL" == *.run.app ]]; then echo "Those are live keys (pk_live_ / sk_live_). This app needs the test ones. In Clerk, switch Production to Development at the top of the page, then copy the keys that start with pk_test_ and sk_test_."; return; fi
  [[ "${PK:3:4}" == "${SK:3:4}" ]] || { echo "One key is 'test' and the other is 'live'. Both should be test keys, from Development."; return; }
  local code; code=$(curl -sS -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $SK" https://api.clerk.com/v1/jwks || true)
  case "$code" in
    200) ;;
    401|403) echo "Clerk doesn't recognize that secret key (error $code; it was ${#SK} characters long). It was probably cut off or pasted twice.";;
    *) echo "Couldn't check the key with Clerk (error $code). Try again in a minute.";;
  esac
}
PK=""; SK=""
if [[ -z "${RESET_CLERK:-}" ]] && has_secret CLERK_PUBLISHABLE_KEY && has_secret CLERK_SECRET_KEY; then
  PK=$(g secrets versions access latest --secret=CLERK_PUBLISHABLE_KEY | tr -d '[:space:]'); SK=$(g secrets versions access latest --secret=CLERK_SECRET_KEY | tr -d '[:space:]')
  PROBLEM=$(check_clerk); [[ -z "$PROBLEM" ]] || echo "The saved keys don't work: $PROBLEM"
else PROBLEM="none saved"; fi
TRIES=0
while [[ -n "$PROBLEM" ]]; do
  TRIES=$((TRIES + 1)); [[ $TRIES -le 4 ]] || fail "Still not working. Copy the messages above to Claude (not the keys)."
  echo; echo "Copy both from https://dashboard.clerk.com > your app > Development > API keys"
  read -r -p "Publishable key (starts with pk_test_): " PK || fail "No key entered."
  read -r -s -p "Secret key (starts with sk_test_, stays hidden as you paste): " SK || fail "No key entered."; echo
  PK=$(printf '%s' "$PK" | tr -d '[:space:]"'); SK=$(printf '%s' "$SK" | tr -d '[:space:]"')
  [[ "$PK" == *KEY=pk_* ]] && PK="pk_${PK#*KEY=pk_}"; SK=${SK#CLERK_SECRET_KEY=}
  PROBLEM=$(check_clerk)
  if [[ -n "$PROBLEM" ]]; then printf '\n\033[1;31mNot quite: %s\033[0m\nTry again:\n' "$PROBLEM"
  else printf '%s' "$PK" | put_secret CLERK_PUBLISHABLE_KEY; printf '%s' "$SK" | put_secret CLERK_SECRET_KEY; fi
done
echo "Clerk accepted the keys."

for S in TEAMTREK_DATABASE_URL SLACK_BOT_TOKEN TEAMTREK_SIGNING_SECRET SLACK_CHANNEL_ID TEAMTREK_ADMIN_SECRET CLERK_PUBLISHABLE_KEY CLERK_SECRET_KEY; do
  g secrets add-iam-policy-binding "$S" --member="serviceAccount:$RUN_SA" --role=roles/secretmanager.secretAccessor >/dev/null
done
g projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$RUN_SA" --role=roles/cloudsql.client --condition=None >/dev/null

say "Building and deploying (3-5 minutes)"
# One warm copy stays running: Slack gives /logsteps only 3 seconds to answer.
g run deploy "$SERVICE" --source=. --region="$REGION" --allow-unauthenticated \
  --min-instances=1 --max-instances=2 --add-cloudsql-instances="$CONNECTION" \
  --set-env-vars="NODE_ENV=production,APP_URL=$URL" \
  --set-secrets="DATABASE_URL=TEAMTREK_DATABASE_URL:latest,SLACK_BOT_TOKEN=SLACK_BOT_TOKEN:latest,SLACK_SIGNING_SECRET=TEAMTREK_SIGNING_SECRET:latest,SLACK_CHANNEL_ID=SLACK_CHANNEL_ID:latest,ADMIN_SECRET=TEAMTREK_ADMIN_SECRET:latest,CLERK_PUBLISHABLE_KEY=CLERK_PUBLISHABLE_KEY:latest,CLERK_SECRET_KEY=CLERK_SECRET_KEY:latest"

say "Telling Clerk about the app's web address"
# Without this the browser blocks sign-in. Adds to the list; never removes addresses already there.
clerk() { curl -fsS -H "Authorization: Bearer $SK" -H 'Content-Type: application/json' "$@"; }
CURRENT=$(clerk https://api.clerk.com/v1/instance) || fail "Couldn't read the Clerk settings. Run the script again."
MERGED=$(printf '%s' "$CURRENT" | python3 -c 'import json,sys; o=json.load(sys.stdin).get("allowed_origins") or []; u=sys.argv[1]; print("" if u in o else json.dumps({"allowed_origins": o+[u]}))' "$URL") || fail "Clerk sent back something unexpected. Copy this message to Claude."
if [[ -n "$MERGED" ]]; then clerk -X PATCH https://api.clerk.com/v1/instance -d "$MERGED" >/dev/null || fail "Clerk wouldn't save the web address. Copy this message to Claude."; echo "Added $URL"; else echo "Already set."; fi

say "Scheduling the daily posts (Mountain Time)"
job() { # name, cron, path
  local verb=create flag=--headers
  if g scheduler jobs describe "$1" --location="$REGION" >/dev/null 2>&1; then verb=update; flag=--update-headers; fi
  g scheduler jobs "$verb" http "$1" --location="$REGION" --schedule="$2" --time-zone=America/Denver \
    --uri="$URL/api/cron/$3" --http-method=POST "$flag=x-admin-secret=$ADMIN" \
    --attempt-deadline=60s --max-retry-attempts=3 --min-backoff=60s >/dev/null
  echo "  $1: $2"
}
job teamtrek-morning '0 9 * * *'  morning
job teamtrek-evening '0 17 * * *' evening
job teamtrek-finale  '0 14 2 2 *' finale

OLD=$(g scheduler jobs list --location="$REGION" --filter='state=ENABLED' --format='value(name.basename(),httpTarget.uri)' | grep -E '/api/(morning-recap|test-daily-digest)' | awk '{print $1}' || true)
if [[ -n "$OLD" ]]; then
  echo; echo "These schedules from past challenges are still on:"; echo "$OLD" | sed 's/^/  /'
  if ask "Pause them?"; then for J in $OLD; do g scheduler jobs pause "$J" --location="$REGION" >/dev/null; done; fi
fi

say "Checking the live app"
curl -fsS --retry 5 --retry-all-errors "$URL/api/health"; echo
curl -fsS -H "x-admin-secret: $ADMIN" "$URL/api/admin/preview/morning?date=2027-01-01" | grep -q 'STARTS NOW' && echo "Kickoff post is ready for Jan 1 at 9 AM MT."
if ask "Send a short test message to the Slack channel now?"; then
  curl -fsS -X POST -H "x-admin-secret: $ADMIN" "$URL/api/admin/test-slack" || echo "Slack refused it. Check that the bot is in the channel: /invite @Recess Step Challenge"; echo
fi

say "Old database password"
echo "The main database password was visible in this public GitHub repo, so it should be changed."
echo "This app doesn't use it. The old sleep challenge app does, and will stop working."
if ask "Change it to a new random one now?"; then
  g sql users set-password postgres --instance="$INSTANCE" --password="$(openssl rand -hex 24)"
  echo "Changed. (Reset it any time from the Cloud SQL page if you ever need it.)"
fi

say "Done! Your app: $URL"
echo "Last step, in Slack (https://api.slack.com/apps > Recess Step Challenge > Slash Commands):"
echo "  /logsteps should have this Request URL:  $URL/api/slack/logsteps"
echo "Then type  /logsteps help  in Slack, and open the app and sign in with your work email."
