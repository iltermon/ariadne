#!/usr/bin/env node
// Drive the Obsidian instance started by sandbox.sh over the Chrome DevTools
// Protocol, using Playwright. Usage:
//
//   node drive.cjs shot out.png                 screenshot the window
//   node drive.cjs open Home.md                 open a note in the active pane
//   node drive.cjs click "text=Alpha"            click a Playwright locator
//   node drive.cjs link Alpha                    click the rendered [[Alpha]] link in the active note
//   node drive.cjs command <plugin-id>:open-overview   run a command by id
//   node drive.cjs eval "app.workspace.getLeavesOfType('markdown').length"
//   node drive.cjs run my-flow.cjs               run a script: module.exports = async ({ page, h }) => {}
//   node drive.cjs init | reload-plugin          used by sandbox.sh
//
// Several steps can be chained in one call:  node drive.cjs open Home.md , link Alpha , shot a.png
// `window.app` is Obsidian's App object, so `eval` and `run` can reach the
// whole API (app.vault, app.workspace, app.plugins.plugins[id], ...).
const path = require("path");
const fs = require("fs");
const { chromium } = require("playwright");

const PORT = process.env.CDP_PORT || "9222";
const WIDTH = Number(process.env.WIDTH || 1600);
const HEIGHT = Number(process.env.HEIGHT || 1000);
const PLUGIN_ID = JSON.parse(
	fs.readFileSync(path.join(__dirname, "..", "..", "manifest.json"), "utf8"),
).id;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect() {
	const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
	for (let i = 0; i < 30; i++) {
		const page = browser
			.contexts()
			.flatMap((c) => c.pages())
			.find((p) => p.url().startsWith("app://obsidian.md"));
		if (page) return { browser, page };
		await sleep(500);
	}
	throw new Error("Obsidian window not found on CDP port " + PORT);
}

function helpers(page) {
	const h = {
		sleep,
		pluginId: PLUGIN_ID,
		eval: (fn, arg) => page.evaluate(fn, arg),
		settle: async (ms = 400) => {
			await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
			await sleep(ms);
		},
		shot: async (file) => {
			await h.settle();
			await page.screenshot({ path: file });
			console.log("screenshot:", path.resolve(file));
		},
		open: async (file) => {
			await page.evaluate((f) => app.workspace.openLinkText(f, "", false), file);
			await h.settle();
		},
		// Click an internal link with the given target in the active note
		// (works in reading view and live preview).
		link: async (target, { modifier } = {}) => {
			const sel =
				`.workspace-leaf.mod-active a.internal-link[data-href="${target}"], ` +
				`.workspace-leaf.mod-active .cm-hmd-internal-link:has-text("${target}")`;
			await page.locator(sel).first().click({ modifiers: modifier ? [modifier] : [] });
			await h.settle();
		},
		click: async (selector) => {
			await page.locator(selector).first().click();
			await h.settle();
		},
		command: async (id) => {
			const ok = await page.evaluate((i) => app.commands.executeCommandById(i), id);
			if (!ok) throw new Error("command not found or not available: " + id);
			await h.settle();
		},
		resize: async (width = WIDTH, height = HEIGHT) => {
			await page.evaluate(
				([width, height]) =>
					require("@electron/remote").getCurrentWindow().setBounds({ x: 0, y: 0, width, height }),
				[width, height],
			);
			await page.setViewportSize({ width, height }).catch(() => {});
			await h.settle();
		},
	};
	return h;
}

async function init(page, h) {
	await page.waitForFunction(() => window.app && app.workspace && app.workspace.layoutReady, null, {
		timeout: 60000,
	});
	// First open of a vault with plugins shows "Do you trust the author of this vault?".
	const trust = page.locator("button", { hasText: "Trust author and enable plugins" });
	if (await trust.isVisible().catch(() => false)) await trust.click();
	await page.evaluate(async (id) => {
		if (!app.plugins.isEnabled()) await app.plugins.setEnable(true);
		if (!app.plugins.enabledPlugins.has(id)) await app.plugins.enablePluginAndSave(id);
	}, PLUGIN_ID);
	await page.waitForFunction((id) => !!app.plugins.plugins[id], PLUGIN_ID, { timeout: 15000 });
	// Close the community plugins notice/modal if one is left open.
	await page.keyboard.press("Escape");
	await h.resize();
	console.log(`Plugin ${PLUGIN_ID} loaded: ${await page.title()}`);
}

async function step(cmd, args, page, h) {
	switch (cmd) {
		case "init":
			return init(page, h);
		case "reload-plugin":
			await page.evaluate(async (id) => {
				await app.plugins.disablePlugin(id);
				await app.plugins.enablePlugin(id);
			}, PLUGIN_ID);
			return console.log("reloaded", PLUGIN_ID);
		case "shot":
			return h.shot(args[0] || "obsidian.png");
		case "open":
			return h.open(args[0]);
		case "link":
			return h.link(args[0], { modifier: args[1] });
		case "click":
			return h.click(args.join(" "));
		case "command":
			return h.command(args[0].includes(":") ? args[0] : `${PLUGIN_ID}:${args[0]}`);
		case "resize":
			return h.resize(Number(args[0]) || WIDTH, Number(args[1]) || HEIGHT);
		case "eval": {
			const result = await page.evaluate(`(async () => (${args.join(" ")}))()`);
			return console.log(JSON.stringify(result, null, 2));
		}
		case "run":
			return require(path.resolve(args[0]))({ page, h });
		default:
			throw new Error("unknown command: " + cmd);
	}
}

(async () => {
	const argv = process.argv.slice(2);
	if (!argv.length) {
		console.log(fs.readFileSync(__filename, "utf8").split("\n").slice(1, 18).join("\n"));
		process.exit(1);
	}
	// Split "a x , b y" into steps.
	const steps = [[]];
	for (const a of argv) a === "," ? steps.push([]) : steps[steps.length - 1].push(a);
	const { browser, page } = await connect();
	const h = helpers(page);
	try {
		for (const [cmd, ...args] of steps.filter((s) => s.length)) await step(cmd, args, page, h);
	} finally {
		// Disconnect only; Obsidian keeps running.
		await browser.close().catch(() => {});
	}
})().catch((e) => {
	console.error(e.message || e);
	process.exit(1);
});
