import { Notice, TAbstractFile, TFile, TFolder, WorkspaceLeaf } from "obsidian";
import { showFolder } from "../folders/show-folder";
import type FootPrintsPlugin from "../main";
import { enforcePaneLimit, isRootLeaf } from "../workspace/panes";

interface Step {
	file: TFile | TFolder;
	/** History node the pane stands for; null when history is off. */
	nodeId: string | null;
}

/**
 * Replace the main area with the thread leading to `nodeId`: its root on the
 * left, the node itself on the right. Pinned tabs are left alone.
 */
export async function openTrail(plugin: FootPrintsPlugin, nodeId: string, from: WorkspaceLeaf): Promise<void> {
	const steps = plugin.history.trail(nodeId).flatMap((node) => {
		const file = asStep(plugin.app.vault.getAbstractFileByPath(node.path));
		return file ? [{ file, nodeId: node.id }] : [];
	});
	await openSteps(plugin, steps, from);
}

/**
 * Open `paths` (notes, in link order) as a new thread of sideways panes. The
 * thread is recorded in history as if each link had been followed.
 */
export async function openPaths(plugin: FootPrintsPlugin, paths: string[], from: WorkspaceLeaf): Promise<void> {
	const steps: Step[] = [];
	let parentId: string | null = null;
	for (const path of paths) {
		const file = asStep(plugin.app.vault.getAbstractFileByPath(path));
		if (!file) continue;
		const nodeId: string | null = plugin.settings.recordHistory
			? plugin.history.add(file.path, parentId, file instanceof TFolder).id
			: null;
		steps.push({ file, nodeId });
		parentId = nodeId;
	}
	await openSteps(plugin, steps, from);
}

async function openSteps(plugin: FootPrintsPlugin, steps: Step[], from: WorkspaceLeaf): Promise<void> {
	const { workspace } = plugin.app;
	if (steps.length === 0) {
		new Notice("That note or folder no longer exists.");
		return;
	}
	const anchor = isRootLeaf(workspace, from) ? from : workspace.getLeaf("tab");
	const others: WorkspaceLeaf[] = [];
	workspace.iterateRootLeaves((leaf) => {
		if (leaf !== anchor && !leaf.getViewState().pinned) others.push(leaf);
	});
	others.forEach((leaf) => leaf.detach());

	// Only the end of a long trail fits within the pane limit.
	const max = plugin.isActive() ? plugin.settings.maxPanes : 0;
	const shown = max > 0 ? steps.slice(-max) : steps;

	let leaf = anchor;
	for (const [i, { file, nodeId }] of shown.entries()) {
		if (i > 0) leaf = workspace.createLeafBySplit(leaf, "vertical");
		// Register before opening so this isn't recorded as a new visit.
		plugin.recorder.assign(leaf, nodeId, file.path);
		if (file instanceof TFile) await leaf.openFile(file);
		else await showFolder(plugin, leaf, file.path, null);
	}
	workspace.setActiveLeaf(leaf, { focus: true });
	if (plugin.isActive()) enforcePaneLimit(workspace, max);
}

function asStep(file: TAbstractFile | null): TFile | TFolder | null {
	return file instanceof TFile || file instanceof TFolder ? file : null;
}
