#!/usr/bin/env bash
# Run a real Obsidian desktop app headless (Xvfb) with this plugin installed,
# so it can be driven and screenshotted from a Linux box or cloud sandbox.
#
#   scripts/obsidian-sandbox/sandbox.sh start     # download Obsidian, build, fresh vault, launch
#   scripts/obsidian-sandbox/sandbox.sh reload    # rebuild + hot-reload the plugin in the running app
#   scripts/obsidian-sandbox/sandbox.sh stop
#   scripts/obsidian-sandbox/sandbox.sh status
#
# Then drive it with scripts/obsidian-sandbox/drive.cjs (see README.md).
#
# Env overrides:
#   OBSIDIAN_VERSION   Obsidian version to use (default: latest stable)
#   SANDBOX_DIR        working dir for app, config, vault, logs (default: /tmp/obsidian-sandbox)
#   CDP_PORT           remote debugging port (default: 9222)
#   SCREEN             Xvfb screen geometry (default: 1600x1000x24)
#   SKIP_BUILD=1       don't run `npm run build` (use existing main.js)
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
SANDBOX_DIR="${SANDBOX_DIR:-/tmp/obsidian-sandbox}"
CDP_PORT="${CDP_PORT:-9222}"
SCREEN="${SCREEN:-1600x1000x24}"
VAULT="$SANDBOX_DIR/vault"
CONFIG="$SANDBOX_DIR/config"
PIDFILE="$SANDBOX_DIR/obsidian.pid"
LOG="$SANDBOX_DIR/obsidian.log"
RELEASES_JSON="https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/desktop-releases.json"

plugin_id() { node -p "require('$REPO/manifest.json').id"; }

ensure_obsidian() {
	local version="${OBSIDIAN_VERSION:-}"
	if [[ -z "$version" ]]; then
		version="$(curl -fsSL "$RELEASES_JSON" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).latestVersion))')"
	fi
	APP_DIR="$SANDBOX_DIR/app/obsidian-$version"
	if [[ ! -x "$APP_DIR/obsidian" ]]; then
		echo "Downloading Obsidian $version ..."
		mkdir -p "$SANDBOX_DIR/app"
		local tgz="$SANDBOX_DIR/app/obsidian-$version.tar.gz"
		curl -fsSL -o "$tgz" "https://github.com/obsidianmd/obsidian-releases/releases/download/v$version/obsidian-$version.tar.gz"
		tar -xzf "$tgz" -C "$SANDBOX_DIR/app"
		rm -f "$tgz"
	fi
	echo "$APP_DIR" > "$SANDBOX_DIR/app-dir"
}

build_plugin() {
	if [[ "${SKIP_BUILD:-}" != "1" ]]; then
		(cd "$REPO" && { [[ -d node_modules ]] || npm ci; } && npm run build)
	fi
}

install_plugin() {
	local dest="$VAULT/.obsidian/plugins/$(plugin_id)"
	mkdir -p "$dest"
	cp "$REPO/main.js" "$REPO/manifest.json" "$dest/"
	[[ -f "$REPO/styles.css" ]] && cp "$REPO/styles.css" "$dest/"
	echo "Installed plugin into $dest"
}

fresh_vault() {
	rm -rf "$VAULT" "$CONFIG"
	mkdir -p "$VAULT/.obsidian" "$CONFIG/obsidian"
	cp -R "$HERE/vault/." "$VAULT/"
	printf '["%s"]\n' "$(plugin_id)" > "$VAULT/.obsidian/community-plugins.json"
	# Register the vault and mark it open so Obsidian skips the vault picker.
	printf '{"vaults":{"sandboxvault0001":{"path":"%s","ts":%s,"open":true}},"updateDisabled":true}\n' \
		"$VAULT" "$(date +%s000)" > "$CONFIG/obsidian/obsidian.json"
}

is_running() { [[ -f "$PIDFILE" ]] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; }

cmd_start() {
	if is_running; then echo "Already running (pid $(cat "$PIDFILE")). Use stop first."; exit 1; fi
	mkdir -p "$SANDBOX_DIR"
	ensure_obsidian
	build_plugin
	fresh_vault
	install_plugin
	echo "Launching Obsidian (CDP on :$CDP_PORT) ..."
	# --no-sandbox: containers usually lack the setuid chrome-sandbox.
	XDG_CONFIG_HOME="$CONFIG" setsid xvfb-run -a -s "-screen 0 $SCREEN" \
		"$APP_DIR/obsidian" --no-sandbox --disable-gpu \
		--remote-debugging-port="$CDP_PORT" >"$LOG" 2>&1 &
	echo $! > "$PIDFILE"
	for _ in $(seq 1 60); do
		curl -fs "http://127.0.0.1:$CDP_PORT/json/list" 2>/dev/null | grep -q 'app://obsidian.md' && break
		sleep 1
	done
	# Accept the "trust this vault" prompt, enable the plugin, size the window.
	CDP_PORT="$CDP_PORT" node "$HERE/drive.cjs" init
	echo "Ready. Vault: $VAULT  Log: $LOG"
}

cmd_reload() {
	is_running || { echo "Not running. Use start."; exit 1; }
	build_plugin
	install_plugin
	CDP_PORT="$CDP_PORT" node "$HERE/drive.cjs" reload-plugin
}

cmd_stop() {
	if is_running; then
		# xvfb-run was started with setsid, so kill its whole process group.
		local pgid; pgid="$(cat "$PIDFILE")"
		kill -- "-$pgid" 2>/dev/null || kill "$pgid" || true
		for _ in $(seq 1 20); do
			pgrep -g "$pgid" >/dev/null || break
			sleep 0.5
		done
		pkill -KILL -g "$pgid" 2>/dev/null || true
		echo "Stopped."
	else
		echo "Not running."
	fi
	rm -f "$PIDFILE"
}

cmd_status() { is_running && echo "running (pid $(cat "$PIDFILE"))" || echo "stopped"; }

case "${1:-}" in
	start) cmd_start ;;
	reload) cmd_reload ;;
	stop) cmd_stop ;;
	status) cmd_status ;;
	*) sed -n '2,20p' "$0"; exit 1 ;;
esac
