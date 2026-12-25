#!/usr/bin/env bash
# Builds the China edition from a clean checkout of origin/main on the encrypted
# disk and ships only the files the service runs (no source) to DEPLOY_HOST (an ssh
# alias, default ibm-rs240-lan202) into ~/DEPLOY_DIR (default VISIONGO/visiongo.app).
#
# - The build runs in a git worktree under /srv/secure/build/website-cn-<time>
#   (never /tmp, which is not encrypted) and is removed afterwards.
# - It refuses to run unless this checkout is clean and at origin/main.
# - One ssh connection: back up the database, prune old backups (keeps
#   KEEP_BACKUPS, default 10), then unpack dist/, server-build/, deploy/,
#   migrations/ and package.json. Nothing else on the host is changed or deleted;
#   .env, data/ and runtime/ stay as they are.
# - The restart needs sudo on the host: the command is printed for you to run.
set -euo pipefail

HOST="${DEPLOY_HOST:-ibm-rs240-lan202}"
REMOTE_DIR="${DEPLOY_DIR:-VISIONGO/visiongo.app}"
KEEP_BACKUPS="${KEEP_BACKUPS:-10}"
ORIGIN="https://visiongo.com.cn"
# MIIT filing number, required in the footer of the China edition.
ICP_RECORD="沪ICP备16001251号-3"
SOURCE="$(cd "$(dirname "$0")/.." && pwd)"
BUILD_ROOT="${BUILD_ROOT:-/srv/secure/build}"
BUILD="$BUILD_ROOT/website-cn-$(date +%Y%m%d-%H%M%S)"
# Files the service needs: the server bundle has no runtime dependencies and
# package.json only marks the bundle as an ES module.
SHIP=(dist server-build deploy migrations package.json)

case "$BUILD_ROOT" in
  /srv/secure/*) ;;
  *) echo "BUILD_ROOT must be on the encrypted volume /srv/secure (got $BUILD_ROOT)" >&2; exit 1 ;;
esac
[[ "$KEEP_BACKUPS" =~ ^[1-9][0-9]*$ ]] || { echo "KEEP_BACKUPS must be a positive number" >&2; exit 1; }
[[ "$REMOTE_DIR" =~ ^[A-Za-z0-9._/-]+$ ]] || { echo "DEPLOY_DIR may only contain letters, digits, . _ / -" >&2; exit 1; }

echo "==> Checking that $SOURCE is clean and at origin/main"
git -C "$SOURCE" fetch --quiet origin main
if [ -n "$(git -C "$SOURCE" status --porcelain)" ]; then
  echo "Refusing to deploy: the working tree has uncommitted or untracked changes." >&2; exit 1
fi
COMMIT="$(git -C "$SOURCE" rev-parse origin/main)"
if [ "$(git -C "$SOURCE" rev-parse HEAD)" != "$COMMIT" ]; then
  echo "Refusing to deploy: HEAD is not origin/main ($COMMIT)." >&2; exit 1
fi
[ -d "$SOURCE/node_modules" ] || { echo "Install dependencies first (node_modules is missing)." >&2; exit 1; }

cleanup() {
  git -C "$SOURCE" worktree remove --force "$BUILD" 2>/dev/null || rm -rf "$BUILD"
  git -C "$SOURCE" worktree prune 2>/dev/null || true
}
trap cleanup EXIT

echo "==> Building $ORIGIN from origin/main $COMMIT in $BUILD"
mkdir -p "$BUILD_ROOT"
git -C "$SOURCE" worktree add --quiet --detach "$BUILD" "$COMMIT"
ln -s "$SOURCE/node_modules" "$BUILD/node_modules"
mkdir -p "$BUILD/.tmp"
# Tests and tools write their temporary files inside the build, on the encrypted disk.
(cd "$BUILD" && export TMPDIR="$BUILD/.tmp" && PUBLIC_ORIGIN="$ORIGIN" VITE_ICP_RECORD="$ICP_RECORD" npm test && npm run build:server)

# Runs on the host with the archive on stdin. $1: site directory, $2: backups to keep.
REMOTE_SCRIPT=$(cat <<'REMOTE'
set -euo pipefail
mkdir -p -m 700 "$HOME/$1"
cd "$HOME/$1"
mkdir -p -m 700 data
[ -x runtime/bin/node ] || echo "warning: runtime/bin/node is missing; install Node 24 there before starting the service" >&2
mkdir -p -m 700 ../visiongo.app-backups
if [ -f data/website.sqlite ]; then
  runtime/bin/node -e '
const { DatabaseSync, backup } = require("node:sqlite");
const target = "../visiongo.app-backups/website-" + new Date().toISOString().replace(/[:.]/g, "-") + ".sqlite";
const db = new DatabaseSync("data/website.sqlite", { readOnly: true });
backup(db, target).then(() => { db.close(); console.log("backup:", target); });'
fi
# Older backups beyond the newest $2 are the only files this script deletes.
{ ls -1t ../visiongo.app-backups/website-*.sqlite 2>/dev/null || true; } | tail -n "+$(( $2 + 1 ))" | while IFS= read -r old; do
  rm -f -- "$old" && echo "pruned: $old"
done
tar -xzf - --no-same-owner --no-overwrite-dir dist server-build deploy migrations package.json
sed -i -e "s#@SERVICE_USER@#$(id -un)#g" -e "s#@APP_DIR@#$PWD#g" deploy/visiongo-website.service
echo "unpacked into $PWD"
REMOTE
)

echo "==> Backing up the database and unpacking on $HOST (one ssh connection)"
# Base64 keeps the script intact whatever the login shell on the host is.
SCRIPT_B64="$(printf '%s' "$REMOTE_SCRIPT" | base64 -w0)"
tar -C "$BUILD" -czf - "${SHIP[@]}" | ssh "$HOST" "bash -c \"\$(echo $SCRIPT_B64 | base64 -d)\" deploy-cn '$REMOTE_DIR' $KEEP_BACKUPS"

cat <<EOF

==> Deployed origin/main $COMMIT to $HOST:~/$REMOTE_DIR (not yet active).
Run this on $HOST to activate (sudo asks for your password):

  cd ~/$REMOTE_DIR && { cmp -s deploy/visiongo-website.service /etc/systemd/system/visiongo-website.service || { sudo install -m 644 deploy/visiongo-website.service /etc/systemd/system/visiongo-website.service && sudo systemctl daemon-reload; }; } && sudo systemctl restart visiongo-website && sleep 2 && curl -fsS http://127.0.0.1:8600/api/health && echo

Then check the log: sudo journalctl -u visiongo-website -n 20 --no-pager
EOF
