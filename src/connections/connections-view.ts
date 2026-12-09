import { debounce, ItemView, Keymap, Menu, setIcon, TFile, ViewStateResult, WorkspaceLeaf } from "obsidian";
import type FootPrintsPlugin from "../main";
import { GRAPH_DEPTH_LIMITS } from "../settings";
import { showPaths } from "./paths-view";
import { baseName, buildTree, Direction, LinkTree, linkOrder } from "./tree";

export const CONNECTIONS_VIEW_TYPE = "foot-prints-connections";

/** Per side. More than this is too long to scan. */
const MAX_NODES = 300;

export interface ConnectionsState {
	path: string;
	depth: number;
	ancestors: boolean;
}

/**
 * The notes around one note, drawn sideways like the overview. The note's own
 * links branch out to the right. With ancestors on, the notes that link to it
 * branch out to the left; with them off, the note is the origin of the tree.
 */
export class ConnectionsView extends ItemView {
	/*
	 * Member names here must not shadow Obsidian's undocumented View internals
	 * (open, close, state, …): Obsidian calls those itself.
	 */
	private connections: ConnectionsState;
	private toolbarEl: HTMLElement;
	private bodyEl: HTMLElement;
	private titleEl: HTMLElement;
	private depthEl: HTMLElement;
	private ancestorsEl: HTMLInputElement;
	private statusEl: HTMLElement;
	private requestRender = debounce(() => this.renderConnections(), 300, true);

	constructor(leaf: WorkspaceLeaf, private plugin: FootPrintsPlugin) {
		super(leaf);
		this.connections = { path: "", depth: plugin.settings.graphDepth, ancestors: plugin.settings.showAncestors };
	}

	getViewType(): string {
		return CONNECTIONS_VIEW_TYPE;
	}

	getDisplayText(): string {
		return this.connections.path ? `Connections: ${baseName(this.connections.path)}` : "Connections";
	}

	getIcon(): string {
		return "git-fork";
	}

	getState(): Record<string, unknown> {
		return { ...this.connections };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const s = (state ?? {}) as Partial<Record<keyof ConnectionsState, unknown>>;
		if (typeof s.path === "string") this.connections.path = s.path;
		if (typeof s.depth === "number") this.connections.depth = clampDepth(s.depth);
		if (typeof s.ancestors === "boolean") this.connections.ancestors = s.ancestors;
		this.renderConnections();
		await super.setState(state, result);
	}

	async onOpen(): Promise<void> {
		const root = this.contentEl;
		root.empty();
		root.addClass("fp-connections");
		this.toolbarEl = root.createDiv({ cls: "fp-connections-toolbar" });
		this.buildToolbar(this.toolbarEl);
		this.bodyEl = root.createDiv({ cls: "fp-overview fp-connections-body" });

		const { metadataCache, vault } = this.app;
		this.registerEvent(metadataCache.on("resolved", this.requestRender));
		this.registerEvent(vault.on("delete", this.requestRender));
		this.registerEvent(
			vault.on("rename", (file, oldPath) => {
				if (oldPath === this.connections.path) this.setCenter(file.path);
				else this.requestRender();
			}),
		);
		this.renderConnections();
	}

	async onClose(): Promise<void> {
		this.requestRender.cancel();
	}

	/** Show the connections of another note, keeping depth and ancestors. */
	setCenter(path: string): void {
		this.applyChange({ path });
	}

	private buildToolbar(bar: HTMLElement): void {
		this.titleEl = bar.createDiv({ cls: "fp-connections-title" });

		const depth = bar.createDiv({ cls: "fp-connections-depth" });
		depth.createSpan({ text: "Depth" });
		const less = depth.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Fewer links away" } });
		setIcon(less, "minus");
		this.depthEl = depth.createSpan({ cls: "fp-connections-depth-value" });
		const more = depth.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "More links away" } });
		setIcon(more, "plus");
		less.addEventListener("click", () => this.applyChange({ depth: this.connections.depth - 1 }));
		more.addEventListener("click", () => this.applyChange({ depth: this.connections.depth + 1 }));

		const ancestors = bar.createEl("label", {
			cls: "fp-connections-ancestors",
			attr: { "aria-label": "Also show the notes that link to this note, branching out to the left" },
		});
		this.ancestorsEl = ancestors.createEl("input", { type: "checkbox" });
		ancestors.appendText("Ancestors");
		this.ancestorsEl.addEventListener("change", () => this.applyChange({ ancestors: this.ancestorsEl.checked }));

		this.statusEl = bar.createDiv({ cls: "fp-connections-status" });
	}

	private applyChange(patch: Partial<ConnectionsState>): void {
		this.connections = { ...this.connections, ...patch, depth: clampDepth(patch.depth ?? this.connections.depth) };
		this.renderConnections();
		this.app.workspace.requestSaveLayout();
	}

	private renderConnections(): void {
		if (!this.bodyEl) return;
		const { path, depth, ancestors } = this.connections;
		this.titleEl.setText(path ? baseName(path) : "");
		this.depthEl.setText(String(depth));
		this.ancestorsEl.checked = ancestors;
		(this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();

		const body = this.bodyEl;
		const scroll = { top: body.scrollTop, left: body.scrollLeft };
		body.empty();

		const file = path ? this.app.vault.getAbstractFileByPath(path) : null;
		if (!(file instanceof TFile)) {
			this.statusEl.setText("");
			body.createDiv({
				cls: "fp-overview-empty",
				text: path
					? "This note no longer exists."
					: "Open a note and run \"Show connections\", or select \"Show connections\" in a note's menu.",
			});
			return;
		}

		const out = buildTree(this.app, file.path, "out", depth, MAX_NODES);
		const inc = ancestors ? buildTree(this.app, file.path, "in", depth, MAX_NODES) : null;
		const parts = [`${out.size} linked`];
		if (inc) parts.push(`${inc.size} linking here`);
		if (out.truncated || inc?.truncated) parts.push("some left out");
		this.statusEl.setText(parts.join(" · "));

		const row = body.createDiv({ cls: "fp-connections-row" });
		if (inc) {
			const left = row.createDiv({ cls: "fp-connections-side is-ancestors" });
			if (inc.tree.children.length > 0) {
				this.renderChildren(left.createDiv({ cls: "fp-tree is-mirrored" }), inc.tree, [file.path], "in");
			} else left.createDiv({ cls: "fp-connections-none", text: "No notes link here" });
		}
		const centre = this.renderChip(row, file.path, [file.path], "out");
		centre.addClass("is-center");
		const right = row.createDiv({ cls: "fp-connections-side is-links" });
		if (out.tree.children.length > 0) {
			this.renderChildren(right.createDiv({ cls: "fp-tree" }), out.tree, [file.path], "out");
		} else right.createDiv({ cls: "fp-connections-none", text: "No links" });

		// Keep the reader's place on updates; centre the note on a fresh view.
		if (scroll.top || scroll.left) {
			body.scrollTop = scroll.top;
			body.scrollLeft = scroll.left;
		} else {
			centre.scrollIntoView({ block: "center", inline: "center" });
		}
	}

	/** The children of `tree`, with the bracket lines that join them to it. */
	private renderChildren(parentEl: HTMLElement, tree: LinkTree, chain: string[], dir: Direction): void {
		const childrenEl = parentEl.createDiv({ cls: "fp-tree-children" });
		childrenEl.toggleClass("is-single", tree.children.length === 1);
		for (const child of tree.children) {
			const childEl = childrenEl.createDiv({ cls: "fp-tree-child" });
			const nodeEl = childEl.createDiv({ cls: "fp-tree-node" });
			const childChain = [...chain, child.path];
			this.renderChip(nodeEl, child.path, childChain, dir);
			if (child.children.length > 0) this.renderChildren(nodeEl, child, childChain, dir);
		}
	}

	/** `chain` runs from the centre note to this one. */
	private renderChip(parentEl: HTMLElement, path: string, chain: string[], dir: Direction): HTMLElement {
		const chip = parentEl.createDiv({ cls: "fp-chip" });
		chip.setAttr("aria-label", path);
		setIcon(chip.createSpan({ cls: "fp-chip-icon" }), "file-text");
		chip.createSpan({ cls: "fp-chip-title", text: baseName(path) });

		chip.addEventListener("click", (evt) => this.openThread(path, linkOrder(chain, dir), evt));
		chip.addEventListener("contextmenu", (evt) => {
			evt.preventDefault();
			this.showMenu(path, linkOrder(chain, dir), evt);
		});
		chip.addEventListener("mouseover", (evt) => {
			this.app.workspace.trigger("hover-link", {
				event: evt, source: CONNECTIONS_VIEW_TYPE, hoverParent: this, targetEl: chip, linktext: path,
			});
		});
		return chip;
	}

	/** Open the links from the centre to `path` as a thread of sideways panes. */
	private openThread(path: string, thread: string[], evt: MouseEvent): void {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return;
		if (Keymap.isModEvent(evt)) {
			void this.app.workspace.getLeaf(Keymap.isModEvent(evt)).openFile(file);
			return;
		}
		void this.plugin.openPaths(thread, this.leaf);
	}

	private showMenu(path: string, thread: string[], evt: MouseEvent): void {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return;
		const menu = new Menu();
		menu.addItem((item) =>
			item.setTitle("Open as panes").setIcon("footprints").onClick(() => void this.plugin.openPaths(thread, this.leaf)),
		);
		menu.addItem((item) =>
			item.setTitle("Open in new tab").setIcon("file-plus").onClick(() => void this.app.workspace.getLeaf("tab").openFile(file)),
		);
		if (path !== this.connections.path) {
			menu.addItem((item) =>
				item.setTitle("Show connections of this note").setIcon("git-fork").onClick(() => this.setCenter(path)),
			);
			menu.addItem((item) =>
				item
					.setTitle(`Find all paths from ${baseName(this.connections.path)}`)
					.setIcon("route")
					.onClick(() => void showPaths(this.plugin, this.connections.path, path)),
			);
		}
		menu.showAtMouseEvent(evt);
	}
}

function clampDepth(n: number): number {
	const { min, max } = GRAPH_DEPTH_LIMITS;
	return Math.min(max, Math.max(min, Math.round(n)));
}
