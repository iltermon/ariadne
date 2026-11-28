import { TFile } from "obsidian";
import type FootPrintsPlugin from "../main";
import { CONNECTIONS_VIEW_TYPE, ConnectionsView } from "./connections-view";

/** The connections view: the view, a command and a note context-menu item. */
export function registerConnections(plugin: FootPrintsPlugin): void {
	const { workspace } = plugin.app;
	plugin.registerView(CONNECTIONS_VIEW_TYPE, (leaf) => new ConnectionsView(leaf, plugin));
	plugin.registerHoverLinkSource(CONNECTIONS_VIEW_TYPE, { display: "Foot Prints connections", defaultMod: false });

	plugin.addCommand({
		id: "show-connections",
		name: "Show connections of current note",
		checkCallback: (checking) => {
			const file = workspace.getActiveFile();
			if (!file || file.extension !== "md") return false;
			if (!checking) void showConnections(plugin, file.path);
			return true;
		},
	});

	plugin.registerEvent(
		workspace.on("file-menu", (menu, file) => {
			if (!(file instanceof TFile) || file.extension !== "md") return;
			menu.addItem((item) =>
				item
					.setTitle("Show connections")
					.setIcon("git-fork")
					.onClick(() => void showConnections(plugin, file.path)),
			);
		}),
	);
}

/** Show the connections of `path`, reusing an open connections tab if there is one. */
export async function showConnections(plugin: FootPrintsPlugin, path: string): Promise<void> {
	const { workspace } = plugin.app;
	const existing = workspace.getLeavesOfType(CONNECTIONS_VIEW_TYPE)[0];
	if (existing) {
		// Older Obsidian versions have no deferred views.
		await (existing as { loadIfDeferred?: () => Promise<void> }).loadIfDeferred?.();
		if (existing.view instanceof ConnectionsView) existing.view.setCenter(path);
		await workspace.revealLeaf(existing);
		workspace.setActiveLeaf(existing, { focus: true });
		return;
	}
	const leaf = workspace.getLeaf("tab");
	const { graphDepth: depth, showAncestors: ancestors } = plugin.settings;
	await leaf.setViewState({ type: CONNECTIONS_VIEW_TYPE, state: { path, depth, ancestors }, active: true });
	await workspace.revealLeaf(leaf);
	workspace.setActiveLeaf(leaf, { focus: true });
}
