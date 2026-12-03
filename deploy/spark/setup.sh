#!/usr/bin/env bash
# Prepares the DGX Spark for intentable: copies the bridge and these files, installs Bun and
# the fabro command, starts Fabro's server and serves its web UI to the tailnet only. It turns
# on no Funnel route and leaves the bridge stopped; cutover.sh does both. Run it from the Mac,
# in the repository. It never takes or prints a secret.
set -euo pipefail

SPARK="${SPARK:?set SPARK to the Spark as user@host, such as natea@spark.example.ts.net}"
BUN_VERSION="1.3.13"
FABRO_VERSION="0.400.0-nightly.0"
FABRO_WEB_PORT=8444
root="$(cd "$(dirname "$0")/../.." && pwd)"

echo "Copying the bridge and deploy/spark to $SPARK:intentable/"
ssh "$SPARK" 'mkdir -p ~/intentable'
rsync -a --delete --exclude node_modules --exclude '*.db*' --exclude '.clearance-rendered-preview-*' "$root/bridge" "$root/deploy" "$SPARK:intentable/"

ssh "$SPARK" BUN_VERSION="$BUN_VERSION" FABRO_VERSION="$FABRO_VERSION" FABRO_WEB_PORT="$FABRO_WEB_PORT" bash -s <<'REMOTE'
set -euo pipefail
umask 077
mkdir -p ~/.intentable ~/.local/bin ~/.config/systemd/user

if ! tailscale debug prefs 2>/dev/null | grep -q "\"OperatorUser\": \"$USER\""; then
  echo "natea can't change Tailscale's serve settings. Nate: run 'sudo tailscale set --operator=natea' on the Spark, then run setup.sh again." >&2
  exit 1
fi

if ! loginctl show-user "$USER" -p Linger | grep -q 'Linger=yes'; then
  loginctl enable-linger "$USER" 2>/dev/null || {
    echo "Lingering is off. Nate: run 'sudo loginctl enable-linger natea' on the Spark, then run setup.sh again." >&2
    exit 1
  }
fi

if [ "$(~/.bun/bin/bun --version 2>/dev/null || true)" != "$BUN_VERSION" ]; then
  curl -fsSL https://bun.sh/install | bash -s "bun-v$BUN_VERSION" >/dev/null
fi

if [ "$(~/.local/bin/fabro --version 2>/dev/null | awk '{print $2}')" != "$FABRO_VERSION" ]; then
  tmp="$(mktemp -d)"
  base="https://github.com/fabro-sh/fabro/releases/download/v$FABRO_VERSION/fabro-aarch64-unknown-linux-gnu.tar.gz"
  curl -fsSL -o "$tmp/fabro.tar.gz" "$base"
  curl -fsSL -o "$tmp/fabro.tar.gz.sha256" "$base.sha256"
  (cd "$tmp" && echo "$(awk '{print $1}' fabro.tar.gz.sha256)  fabro.tar.gz" | sha256sum -c --quiet)
  tar -xzf "$tmp/fabro.tar.gz" -C "$tmp"
  install -m 755 "$(find "$tmp" -type f -name fabro | head -1)" ~/.local/bin/fabro
  rm -rf "$tmp"
fi

# Point the fabro command at the server in the container, not a local one.
mkdir -p ~/.fabro
if ! grep -q '^\[cli.target\]' ~/.fabro/settings.toml 2>/dev/null; then
  printf '[cli.target]\ntype = "http"\nurl = "http://127.0.0.1:32276/api/v1"\n' >> ~/.fabro/settings.toml
fi

# Fabro's startup secrets, made once and kept private; the bridge reads the token from here too.
if [ ! -f ~/.intentable/fabro.env ]; then
  printf 'FABRO_DEV_TOKEN=fabro_dev_%s\nSESSION_SECRET=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > ~/.intentable/fabro.env
fi
chmod 600 ~/.intentable/fabro.env

# The address Fabro puts in its links: this machine's tailnet name, on the web UI's port.
FABRO_WEB_URL="https://$(tailscale status --json | sed -n 's/.*"DNSName": *"\([^"]*\)\.".*/\1/p' | head -1):$FABRO_WEB_PORT"
export FABRO_WEB_URL
docker compose -f ~/intentable/deploy/spark/compose.yaml up -d
tailscale serve --bg --https="$FABRO_WEB_PORT" http://127.0.0.1:32276 >/dev/null

# Installed but not enabled: the bridge starts only at cutover.
install -m 644 ~/intentable/deploy/spark/bridge.service ~/.config/systemd/user/bridge.service
systemctl --user daemon-reload

echo "Fabro is running; its web UI is at $FABRO_WEB_URL (tailnet only)."
echo "The bridge is installed and stopped. No Funnel route was turned on."
REMOTE
