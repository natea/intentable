#!/usr/bin/env bash
# Moves the bridge from the Mac to the Spark (tasks 8.1). Run it from the Mac, in the
# repository, with Nate's go-ahead. It stops at the first problem, and pauses for Nate's
# go-ahead again before it changes the GitHub webhook.
set -euo pipefail

SPARK="${SPARK:?set SPARK to the Spark as user@host, such as natea@spark.example.ts.net}"
WEBHOOK_ID="${WEBHOOK_ID:?set WEBHOOK_ID to the repository webhook id}"
REPO=natea/newenglandmusic
BRIDGE_PORT=8790
FUNNEL_PORT=8443
NEW_URL="https://${SPARK#*@}:$FUNNEL_PORT/webhook"
db="$HOME/.intentable/bridge.db"
backup="$HOME/.intentable/bridge-cutover.db"

old_url="$(gh api "repos/$REPO/hooks/$WEBHOOK_ID" --jq .config.url)"
echo "The webhook now points at: $old_url  (the rollback address)"

if pgrep -f 'bun src/main.ts' >/dev/null; then
  echo "Stop the Mac's bridge first (Ctrl-C in its terminal), then run this again." >&2
  exit 1
fi

unfinished="$(sqlite3 "$db" 'SELECT count(*) FROM runs WHERE finished = 0')"
waiting="$(sqlite3 "$db" 'SELECT count(*) FROM questions WHERE answered = 0')"
if [ "$unfinished" != 0 ] || [ "$waiting" != 0 ]; then
  echo "The Mac's bridge still has $unfinished unfinished runs and $waiting unanswered questions; finish them first." >&2
  exit 1
fi

rm -f "$backup"
sqlite3 "$db" ".backup '$backup'"
chmod 600 "$backup"
scp -p "$backup" "$SPARK:.intentable/bridge.db"
echo "Copied the bridge's database; $backup stays on the Mac as the rollback copy."

ssh "$SPARK" BRIDGE_PORT="$BRIDGE_PORT" FUNNEL_PORT="$FUNNEL_PORT" bash -s <<'REMOTE'
set -euo pipefail
systemctl --user enable --now bridge.service
sleep 3
curl -fsS "http://127.0.0.1:$BRIDGE_PORT/health" >/dev/null
tailscale funnel --bg --https="$FUNNEL_PORT" "http://127.0.0.1:$BRIDGE_PORT"
REMOTE
echo "The Spark's bridge is running, and Funnel sends port $FUNNEL_PORT to it."

read -r -p "Point webhook $WEBHOOK_ID at $NEW_URL now? Type yes to go ahead: " answer
[ "$answer" = yes ] || { echo "Left the webhook as it was."; exit 1; }
gh api -X PATCH "repos/$REPO/hooks/$WEBHOOK_ID/config" -f url="$NEW_URL" >/dev/null
gh api -X POST "repos/$REPO/hooks/$WEBHOOK_ID/pings" >/dev/null
sleep 5
status="$(gh api "repos/$REPO/hooks/$WEBHOOK_ID/deliveries?per_page=1" --jq '.[0].status_code')"
echo "GitHub's ping got $status from the Spark (202 expected)."
