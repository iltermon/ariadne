import { debounce, ItemView, Keymap, Menu, setIcon, TFile, ViewStateResult, WorkspaceLeaf } from "obsidian";
import type FootPrintsPlugin from "../main";
import { GRAPH_DEPTH_LIMITS } from "../settings";
import { buildGraph, LinkGraph, pathTo } from "./graph";
import { GraphRenderer, noteName } from "./graph-renderer";

export const CONNECTIONS_VIEW_TYPE = "foot-prints-connections";

/** More than this and the layout gets slow and unreadable. */
const MAX_NODES = 400;

export interface ConnectionsState {
	path: string;
	depth: number;
	backlinks: boolean;
}

/** A graph of the notes within a few links of one note. */
export class ConnectionsView extends ItemView {
	private state: ConnectionsState;
	private renderer: GraphRenderer | null = null;
	private lastGraph: LinkGraph | null = null;
	private titleEl: HTMLElement;
	private depthEl: HTMLElement;
	private backlinksEl: HTMLInputElement;
	private statusEl: HTMLElement;
	private emptyEl: HTMLElement;
	private requestRender = debounce(() => this.render(), 300, true);

	constructor(leaf: WorkspaceLeaf, private plugin: FootPrintsPlugin) {
		super(leaf);
		this.state = { path: "", depth: plugin.settings.graphDepth, backlinks: plugin.settings.graphBacklinks };
	}

	getViewType(): string {
		return CONNECTIONS_VIEW_TYPE;
	}

	getDisplayText(): string {
		return this.state.path ? `Connections: ${noteName(this.state.path)}` : "Connections";
	}

	getIcon(): string {
		return "git-fork";
	}

	getState(): Record<string, unknown> {
		return { ...this.state };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const s = (state ?? {}) as Partial<Record<keyof ConnectionsState, unknown>>;
		if (typeof s.path === "string") this.state.path = s.path;
		if (typeof s.depth === "number") this.state.depth = clampDepth(s.depth);
		if (typeof s.backlinks === "boolean") this.state.backlinks = s.backlinks;
		this.render();
		await super.setState(state, result);
	}

	async onOpen(): Promise<void> {
		const root = this.contentEl;
		root.empty();
		root.addClass("fp-graph");
		this.buildToolbar(root.createDiv({ cls: "fp-graph-toolbar" }));
		const canvas = root.createDiv({ cls: "fp-graph-canvas" });
		this.emptyEl = canvas.createDiv({ cls: "fp-graph-empty" });
		this.renderer = new GraphRenderer(canvas, {
			select: (path, evt) => this.openNote(path, evt),
			hover: (path, evt, el) => this.app.workspace.trigger("hover-link", {
				event: evt, source: CONNECTIONS_VIEW_TYPE, hoverParent: this, targetEl: el, linktext: path,
			}),
			menu: (path, evt) => this.showMenu(path, evt),
		});

		const { metadataCache, vault } = this.app;
		this.registerEvent(metadataCache.on("resolved", this.requestRender));
		this.registerEvent(vault.on("delete", this.requestRender));
		this.registerEvent(
			vault.on("rename", (file, oldPath) => {
				if (oldPath === this.state.path) this.setCenter(file.path);
				else this.requestRender();
			}),
		);
		this.render();
	}

	async onClose(): Promise<void> {
		this.requestRender.cancel();
		this.renderer?.destroy();
		this.renderer = null;
	}

	private buildToolbar(bar: HTMLElement): void {
		this.titleEl = bar.createDiv({ cls: "fp-graph-title" });

		const depth = bar.createDiv({ cls: "fp-graph-depth" });
		depth.createSpan({ text: "Depth" });
		const less = depth.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Fewer links away" } });
		setIcon(less, "minus");
		this.depthEl = depth.createSpan({ cls: "fp-graph-depth-value" });
		const more = depth.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "More links away" } });
		setIcon(more, "plus");
		less.addEventListener("click", () => this.update({ depth: this.state.depth - 1 }));
		more.addEventListener("click", () => this.update({ depth: this.state.depth + 1 }));

		const backlinks = bar.createEl("label", { cls: "fp-graph-backlinks" });
		this.backlinksEl = backlinks.createEl("input", { type: "checkbox" });
		backlinks.appendText("Backlinks");
		this.backlinksEl.addEventListener("change", () => this.update({ backlinks: this.backlinksEl.checked }));

		const center = bar.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Recenter" } });
		setIcon(center, "locate-fixed");
		center.addEventListener("click", () => this.renderer?.recenter());

		this.statusEl = bar.createDiv({ cls: "fp-graph-status" });
	}

	/** Show the connections of another note, keeping depth and backlinks. */
	setCenter(path: string): void {
		this.update({ path });
	}

	private update(patch: Partial<ConnectionsState>): void {
		this.state = { ...this.state, ...patch, depth: clampDepth(patch.depth ?? this.state.depth) };
		this.render();
		// Persist the new state with the workspace layout.
		this.app.workspace.requestSaveLayout();
	}

	private render(): void {
		if (!this.renderer) return;
		const { path, depth, backlinks } = this.state;
		this.titleEl.setText(path ? noteName(path) : "");
		this.depthEl.setText(String(depth));
		this.backlinksEl.checked = backlinks;
		(this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();

		const file = path ? this.app.vault.getAbstractFileByPath(path) : null;
		if (!(file instanceof TFile)) {
			this.emptyEl.setText(path
				? "This note no longer exists."
				: "Open a note and run \"Show connections\", or select \"Show connections\" in a note's menu.");
			this.emptyEl.show();
			this.statusEl.setText("");
			this.lastGraph = null;
			this.renderer.setGraph({ nodes: new Map(), edges: [], truncated: false }, "");
			return;
		}
		this.emptyEl.hide();

		const graph = buildGraph(this.app, file.path, { depth, backlinks, maxNodes: MAX_NODES });
		const others = graph.nodes.size - 1;
		this.statusEl.setText(
			graph.truncated
				? `First ${others} linked notes shown`
				: `${others} linked ${others === 1 ? "note" : "notes"}`,
		);
		this.renderer.setGraph(graph, file.path);
		this.lastGraph = graph;
	}

	/** Open the note at the end of its shortest path from the centre, as a thread of panes. */
	private openNote(path: string, evt: MouseEvent): void {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return;
		if (Keymap.isModEvent(evt)) {
			void this.app.workspace.getLeaf(Keymap.isModEvent(evt)).openFile(file);
			return;
		}
		const chain = this.lastGraph ? pathTo(this.lastGraph, path) : [path];
		void this.plugin.openPaths(chain, this.leaf);
	}

	private showMenu(path: string, evt: MouseEvent): void {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return;
		const menu = new Menu();
		menu.addItem((item) =>
			item.setTitle("Open path as panes").setIcon("footprints").onClick(() => {
				const chain = this.lastGraph ? pathTo(this.lastGraph, path) : [path];
				void this.plugin.openPaths(chain, this.leaf);
			}),
		);
		menu.addItem((item) =>
			item.setTitle("Open in new tab").setIcon("file-plus").onClick(() => {
				void this.app.workspace.getLeaf("tab").openFile(file);
			}),
		);
		if (path !== this.state.path) {
			menu.addItem((item) =>
				item.setTitle("Show connections of this note").setIcon("git-fork").onClick(() => this.setCenter(path)),
			);
		}
		menu.showAtMouseEvent(evt);
	}
}

function clampDepth(n: number): number {
	const { min, max } = GRAPH_DEPTH_LIMITS;
	return Math.min(max, Math.max(min, Math.round(n)));
}
