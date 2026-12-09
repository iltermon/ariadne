import { debounce, ItemView, Keymap, Menu, setIcon, TFile, ViewStateResult, WorkspaceLeaf } from "obsidian";
import type AriadnePlugin from "../main";
import { ExclusionModal } from "./exclusion-settings";
import { exclusionTest, ruleFor } from "./exclusions";
import { pickNote } from "./note-suggest";
import { findNotePaths, NotePath, StepKind } from "./paths";
import { baseName } from "./tree";

export const PATHS_VIEW_TYPE = "ariadne-paths";

/** More than this is too many to read. */
const MAX_PATHS = 100;
export const EXTRA_STEPS_MAX = 3;

export interface PathsState {
	from: string;
	to: string;
	/** Only follow links the way they run. */
	directed: boolean;
	/** Also show paths up to this many steps longer than the shortest. */
	extra: number;
	/** Walk around the notes excluded in settings. */
	useExclusions: boolean;
}

const STEP_ICON: Record<StepKind, string> = { out: "arrow-right", in: "arrow-left", both: "arrow-left-right" };
const STEP_LABEL: Record<StepKind, string> = {
	out: "Links to the next note",
	in: "The next note links back here",
	both: "Each links to the other",
};

/**
 * The paths between two notes, one per row, drawn sideways like the overview.
 * Arrows show which way each link runs.
 */
export class PathsView extends ItemView {
	// Member names must not shadow Obsidian's View internals (open, close, state, …).
	private paths: PathsState = { from: "", to: "", directed: false, extra: 0, useExclusions: true };
	private bodyEl: HTMLElement;
	private fromEl: HTMLElement;
	private toEl: HTMLElement;
	private directedEl: HTMLInputElement;
	private exclusionsEl: HTMLInputElement;
	private extraEl: HTMLElement;
	private statusEl: HTMLElement;
	private requestRender = debounce(() => this.renderPaths(), 300, true);

	constructor(leaf: WorkspaceLeaf, private plugin: AriadnePlugin) {
		super(leaf);
	}

	getViewType(): string {
		return PATHS_VIEW_TYPE;
	}

	getDisplayText(): string {
		const { from, to } = this.paths;
		return from && to ? `Paths: ${baseName(from)} → ${baseName(to)}` : "Paths";
	}

	getIcon(): string {
		return "route";
	}

	getState(): Record<string, unknown> {
		return { ...this.paths };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const s = (state ?? {}) as Partial<Record<keyof PathsState, unknown>>;
		if (typeof s.from === "string") this.paths.from = s.from;
		if (typeof s.to === "string") this.paths.to = s.to;
		if (typeof s.directed === "boolean") this.paths.directed = s.directed;
		if (typeof s.extra === "number") this.paths.extra = clampExtra(s.extra);
		if (typeof s.useExclusions === "boolean") this.paths.useExclusions = s.useExclusions;
		this.renderPaths();
		await super.setState(state, result);
	}

	async onOpen(): Promise<void> {
		const root = this.contentEl;
		root.empty();
		root.addClass("fp-connections", "fp-paths");
		this.buildToolbar(root.createDiv({ cls: "fp-connections-toolbar" }));
		this.bodyEl = root.createDiv({ cls: "fp-overview fp-paths-body" });

		const { metadataCache, vault } = this.app;
		this.registerEvent(metadataCache.on("resolved", this.requestRender));
		this.registerEvent(vault.on("delete", this.requestRender));
		this.registerEvent(
			vault.on("rename", (file, oldPath) => {
				if (oldPath === this.paths.from) this.applyChange({ from: file.path });
				else if (oldPath === this.paths.to) this.applyChange({ to: file.path });
				else this.requestRender();
			}),
		);
		this.renderPaths();
	}

	async onClose(): Promise<void> {
		this.requestRender.cancel();
	}

	/** Search again, e.g. after the exclusions changed. */
	refresh(): void {
		this.renderPaths();
	}

	/** Show the paths between two other notes, keeping the options. */
	setEnds(from: string, to: string): void {
		this.applyChange({ from, to });
	}

	private buildToolbar(bar: HTMLElement): void {
		const ends = bar.createDiv({ cls: "fp-paths-ends" });
		this.fromEl = ends.createEl("button", { cls: "fp-paths-end", attr: { "aria-label": "Choose the start note" } });
		this.fromEl.addEventListener("click", () => void this.chooseEnd("from"));
		const swap = ends.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Swap start and end" } });
		setIcon(swap, "arrow-right-left");
		swap.addEventListener("click", () => this.applyChange({ from: this.paths.to, to: this.paths.from }));
		this.toEl = ends.createEl("button", { cls: "fp-paths-end", attr: { "aria-label": "Choose the end note" } });
		this.toEl.addEventListener("click", () => void this.chooseEnd("to"));

		const extra = bar.createDiv({
			cls: "fp-connections-depth",
			attr: { "aria-label": "Also show paths this many steps longer than the shortest" },
		});
		extra.createSpan({ text: "Extra steps" });
		const less = extra.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Fewer extra steps" } });
		setIcon(less, "minus");
		this.extraEl = extra.createSpan({ cls: "fp-connections-depth-value" });
		const more = extra.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "More extra steps" } });
		setIcon(more, "plus");
		less.addEventListener("click", () => this.applyChange({ extra: this.paths.extra - 1 }));
		more.addEventListener("click", () => this.applyChange({ extra: this.paths.extra + 1 }));

		const directed = bar.createEl("label", {
			cls: "fp-connections-ancestors",
			attr: { "aria-label": "Only follow links the way they run. Off: backlinks count as steps too." },
		});
		this.directedEl = directed.createEl("input", { type: "checkbox" });
		directed.appendText("Follow link direction");
		this.directedEl.addEventListener("change", () => this.applyChange({ directed: this.directedEl.checked }));

		const exclusions = bar.createDiv({ cls: "fp-connections-ancestors" });
		const label = exclusions.createEl("label", {
			cls: "fp-connections-ancestors",
			attr: { "aria-label": "Don't pass through the notes excluded in settings" },
		});
		this.exclusionsEl = label.createEl("input", { type: "checkbox" });
		label.appendText("Skip excluded");
		this.exclusionsEl.addEventListener("change", () => this.applyChange({ useExclusions: this.exclusionsEl.checked }));
		const edit = exclusions.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Choose excluded notes" } });
		setIcon(edit, "settings-2");
		edit.addEventListener("click", () => new ExclusionModal(this.app, this.plugin).open());

		this.statusEl = bar.createDiv({ cls: "fp-connections-status" });
	}

	private async chooseEnd(end: "from" | "to"): Promise<void> {
		const other = end === "from" ? this.paths.to : this.paths.from;
		const file = await pickNote(this.app, end === "from" ? "Find paths from…" : "Find paths to…", other);
		if (file) this.applyChange({ [end]: file.path });
	}

	private applyChange(patch: Partial<PathsState>): void {
		this.paths = { ...this.paths, ...patch, extra: clampExtra(patch.extra ?? this.paths.extra) };
		this.renderPaths();
		this.app.workspace.requestSaveLayout();
	}

	private renderPaths(): void {
		if (!this.bodyEl) return;
		const { from, to, directed, extra, useExclusions } = this.paths;
		renderEnd(this.fromEl, from, "Choose a note");
		renderEnd(this.toEl, to, "Choose a note");
		this.extraEl.setText(String(extra));
		this.directedEl.checked = directed;
		this.exclusionsEl.checked = useExclusions;
		(this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();

		const body = this.bodyEl;
		body.empty();
		this.statusEl.setText("");
		const empty = (text: string) => body.createDiv({ cls: "fp-overview-empty", text });

		const exists = (p: string) => !!p && this.app.vault.getAbstractFileByPath(p) instanceof TFile;
		if (!from || !to) return void empty("Choose two notes to see the paths of links between them.");
		if (!exists(from) || !exists(to)) return void empty("One of these notes no longer exists.");
		if (from === to) return void empty("Choose two different notes.");

		const skip = useExclusions ? exclusionTest(this.app, this.plugin.settings) : undefined;
		const result = findNotePaths(this.app, from, to, { directed, extra, maxPaths: MAX_PATHS, skip });
		if (result.shortest === null) {
			const hints: string[] = [];
			if (directed) hints.push("Turn off \"Follow link direction\" to use backlinks too.");
			if (skip) hints.push("Turn off \"Skip excluded\" to pass through excluded notes.");
			return void empty(
				(directed ? "No links lead from the first note to the second." : "These notes aren't connected by links.") +
					(hints.length ? " " + hints.join(" ") : ""),
			);
		}
		const count = result.paths.length;
		const parts = [`${count} ${count === 1 ? "path" : "paths"}`, `shortest ${plural(result.shortest, "link")}`];
		if (result.truncated) parts.push("some left out");
		this.statusEl.setText(parts.join(" · "));

		const list = body.createDiv({ cls: "fp-paths-list" });
		for (const path of result.paths) this.renderPath(list, path);
	}

	private renderPath(parentEl: HTMLElement, path: NotePath): void {
		const row = parentEl.createDiv({ cls: "fp-paths-row" });
		const open = row.createEl("button", {
			cls: "clickable-icon fp-paths-open",
			attr: { "aria-label": "Open this path as panes" },
		});
		setIcon(open, "footprints");
		open.addEventListener("click", () => void this.plugin.openPaths(path.notes, this.leaf));
		row.createSpan({ cls: "fp-paths-length", text: plural(path.kinds.length, "link") });

		path.notes.forEach((note, i) => {
			if (i > 0) {
				const kind = path.kinds[i - 1]!;
				const arrow = row.createSpan({ cls: `fp-paths-step is-${kind}`, attr: { "aria-label": STEP_LABEL[kind] } });
				setIcon(arrow, STEP_ICON[kind]);
			}
			this.renderChip(row, note, path.notes.slice(0, i + 1), i === 0 || i === path.notes.length - 1);
		});
	}

	/** `upTo` runs from the start note to this one. */
	private renderChip(parentEl: HTMLElement, path: string, upTo: string[], isEnd: boolean): void {
		const chip = parentEl.createDiv({ cls: "fp-chip" });
		if (isEnd) chip.addClass("is-center");
		chip.setAttr("aria-label", path);
		setIcon(chip.createSpan({ cls: "fp-chip-icon" }), "file-text");
		chip.createSpan({ cls: "fp-chip-title", text: baseName(path) });

		chip.addEventListener("click", (evt) => {
			const file = this.app.vault.getAbstractFileByPath(path);
			if (!(file instanceof TFile)) return;
			if (Keymap.isModEvent(evt)) void this.app.workspace.getLeaf(Keymap.isModEvent(evt)).openFile(file);
			else void this.plugin.openPaths(upTo, this.leaf);
		});
		chip.addEventListener("contextmenu", (evt) => {
			evt.preventDefault();
			this.showMenu(path, upTo, evt);
		});
		chip.addEventListener("mouseover", (evt) => {
			this.app.workspace.trigger("hover-link", {
				event: evt, source: PATHS_VIEW_TYPE, hoverParent: this, targetEl: chip, linktext: path,
			});
		});
	}

	/** Add the note to the excluded notes, and search again without it. */
	private async exclude(path: string): Promise<void> {
		const rule = ruleFor(path);
		const { pathExcludes } = this.plugin.settings;
		if (!pathExcludes.includes(rule)) await this.plugin.updateSettings({ pathExcludes: [...pathExcludes, rule] });
		if (!this.paths.useExclusions) this.applyChange({ useExclusions: true });
	}

	private showMenu(path: string, upTo: string[], evt: MouseEvent): void {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return;
		const menu = new Menu();
		menu.addItem((item) =>
			item.setTitle("Open as panes").setIcon("footprints").onClick(() => void this.plugin.openPaths(upTo, this.leaf)),
		);
		menu.addItem((item) =>
			item.setTitle("Open in new tab").setIcon("file-plus").onClick(() => void this.app.workspace.getLeaf("tab").openFile(file)),
		);
		if (path !== this.paths.from && path !== this.paths.to) {
			menu.addItem((item) =>
				item.setTitle("Find paths from here").setIcon("route").onClick(() => this.applyChange({ from: path })),
			);
			menu.addItem((item) =>
				item.setTitle("Find paths to here").setIcon("route").onClick(() => this.applyChange({ to: path })),
			);
			menu.addItem((item) =>
				item.setTitle("Exclude from paths").setIcon("ban").onClick(() => void this.exclude(path)),
			);
		}
		menu.showAtMouseEvent(evt);
	}
}

function renderEnd(el: HTMLElement, path: string, placeholder: string): void {
	el.empty();
	setIcon(el.createSpan({ cls: "fp-chip-icon" }), "file-text");
	el.createSpan({ text: path ? baseName(path) : placeholder });
	el.toggleClass("is-empty", !path);
}

function plural(n: number, word: string): string {
	return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function clampExtra(n: number): number {
	return Math.min(EXTRA_STEPS_MAX, Math.max(0, Math.round(n)));
}

/** Show the paths from one note to another, reusing an open paths tab if there is one. */
export async function showPaths(plugin: AriadnePlugin, from: string, to: string): Promise<void> {
	const { workspace } = plugin.app;
	const existing = workspace.getLeavesOfType(PATHS_VIEW_TYPE)[0];
	if (existing) {
		await (existing as { loadIfDeferred?: () => Promise<void> }).loadIfDeferred?.();
		if (existing.view instanceof PathsView) existing.view.setEnds(from, to);
		await workspace.revealLeaf(existing);
		workspace.setActiveLeaf(existing, { focus: true });
		return;
	}
	const leaf = workspace.getLeaf("tab");
	await leaf.setViewState({ type: PATHS_VIEW_TYPE, state: { from, to }, active: true });
	await workspace.revealLeaf(leaf);
	workspace.setActiveLeaf(leaf, { focus: true });
}

/** Search every open Paths view again, e.g. after the exclusions changed. */
export function refreshPathViews(plugin: AriadnePlugin): void {
	for (const leaf of plugin.app.workspace.getLeavesOfType(PATHS_VIEW_TYPE)) {
		if (leaf.view instanceof PathsView) leaf.view.refresh();
	}
}
