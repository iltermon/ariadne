// Example flow: node scripts/obsidian-sandbox/drive.cjs run scripts/obsidian-sandbox/demo.cjs
// Opens Home, follows two links into sideways panes, opens the overview,
// and saves screenshots to $OUT (default /tmp/obsidian-sandbox/shots).
const path = require("path");
const fs = require("fs");

module.exports = async ({ h }) => {
	const out = process.env.OUT || "/tmp/obsidian-sandbox/shots";
	fs.mkdirSync(out, { recursive: true });
	await h.open("Home.md");
	await h.link("Alpha");
	await h.link("Gamma");
	const open = await h.eval(() =>
		app.workspace.getLeavesOfType("markdown").map((l) => l.view.file.path),
	);
	console.log("open notes:", open.join(" -> "));
	await h.shot(path.join(out, "1-panes.png"));
	await h.command(`${h.pluginId}:open-overview`);
	await h.shot(path.join(out, "2-overview.png"));
};
