# Obsidian sandbox

Runs the real Obsidian desktop app headless on Linux (Xvfb), with this plugin
installed into a throwaway test vault, and drives it with Playwright over the
Chrome DevTools Protocol. Use it to click through a branch and take
screenshots without a desktop, e.g. in a CI box or a cloud coding sandbox.

Needs: Linux x64, `xvfb-run`, Node 18+, and Playwright (`require("playwright")`
must resolve; Obsidian ships its own Chromium, so no browser download is needed).
Network access to `github.com` and `raw.githubusercontent.com` for the first
download of Obsidian.

## Start, reload, stop

```bash
scripts/obsidian-sandbox/sandbox.sh start    # download Obsidian (cached), npm run build, fresh vault, launch
scripts/obsidian-sandbox/sandbox.sh reload   # rebuild and hot-reload the plugin in the running app
scripts/obsidian-sandbox/sandbox.sh stop
```

`start` always recreates the vault from `scripts/obsidian-sandbox/vault/`
(a few linked notes, a subfolder and an unresolved link), installs
`main.js`, `manifest.json` and `styles.css` under
`.obsidian/plugins/<id>/` (id read from `manifest.json`), accepts the
"trust this vault" prompt and enables the plugin.

Environment overrides: `OBSIDIAN_VERSION` (default latest stable),
`SANDBOX_DIR` (default `/tmp/obsidian-sandbox`), `CDP_PORT` (9222),
`SCREEN` (1600x1000x24), `SKIP_BUILD=1`.

## Drive it

```bash
D=scripts/obsidian-sandbox/drive.cjs
node $D open Home.md , link Alpha , link Gamma , shot /tmp/panes.png
node $D command open-overview , shot /tmp/overview.png     # plugin command, id prefix added
node $D command editor:toggle-source                       # any Obsidian command id
node $D click ".nav-file-title[data-path='Beta.md']"       # any Playwright locator
node $D eval "app.workspace.getLeavesOfType('markdown').map(l => l.view.file.path)"
node $D run scripts/obsidian-sandbox/demo.cjs               # a scripted flow
```

Steps separated by ` , ` run in order in one connection. `eval` and `run`
scripts see Obsidian's global `app`, so the full API is reachable
(`app.plugins.plugins["<id>"]` is the live plugin instance). A `run` script
exports `async ({ page, h }) => {}`, where `page` is the Playwright page and
`h` has `open`, `link`, `click`, `command`, `shot`, `eval`, `resize`, `settle`.

Notes:

- `link <target> [Mod]` clicks the rendered `[[target]]` link in the active
  pane; pass `Control`/`Shift` etc. as the second word to hold a modifier.
- To test another branch: `git checkout <branch> && sandbox.sh reload` (or
  `start` for a clean vault and fresh plugin data).
- Obsidian's own log is in `$SANDBOX_DIR/obsidian.log`. For the renderer
  console, attach a listener inside a `run` script (`page.on("console", ...)`).
