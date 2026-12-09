import { requireApiVersion, TFile } from "obsidian";
import type FootPrintsPlugin from "../main";
import { CONNECTIONS_VIEW_TYPE, ConnectionsView } from "./connections-view";
import { pickNote } from "./note-suggest";
import { PATHS_VIEW_TYPE, PathsView, showPaths } from "./paths-view";

/** The connections view: the view, a command and a note context-menu item. */
export function registerConnections(plugin: FootPrintsPlugin): void {
	const { workspace } = plugin.app;
	plugin.registerView(CONNECTIONS_VIEW_TYPE, (leaf) => new ConnectionsView(leaf, plugin));
	plugin.registerHoverLinkSource(CONNECTIONS_VIEW_TYPE, { display: "Foot Prints connections", defaultMod: false });

	plugin.registerView(PATHS_VIEW_TYPE, (leaf) => new PathsView(leaf, plugin));
	plugin.registerHoverLinkSource(PATHS_VIEW_TYPE, { display: "Foot Prints paths", defaultMod: false });

	plugin.addCommand({
		id: "find-paths",
		name: "Find paths between notes",
		callback: async () => {
			const active = workspace.getActiveFile();
			const from = active?.extension === "md" ? active : await pickNote(plugin.app, "Find paths from…");
			if (!from) return;
			const to = await pickNote(plugin.app, `Find paths from ${from.basename} to…`, from.path);
			if (to) await showPaths(plugin, from.path, to.path);
		},
	});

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
			menu.addItem((item) =>
				item
					.setTitle("Find paths to another note")
					.setIcon("route")
					.onClick(async () => {
						const to = await pickNote(plugin.app, `Find paths from ${file.basename} to…`, file.path);
						if (to) await showPaths(plugin, file.path, to.path);
					}),
			);
		}),
	);

	// Two notes selected in the file explorer.
	if (requireApiVersion("1.4.10")) plugin.registerEvent(
		workspace.on("files-menu", (menu, files) => {
			const notes = files.filter((f): f is TFile => f instanceof TFile && f.extension === "md");
			if (notes.length !== 2 || files.length !== 2) return;
			const [a, b] = notes as [TFile, TFile];
			menu.addItem((item) =>
				item
					.setTitle("Find paths between these notes")
					.setIcon("route")
					.onClick(() => void showPaths(plugin, a.path, b.path)),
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
