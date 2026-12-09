import { App, PluginSettingTab, Setting } from "obsidian";
import { renderExclusionSettings } from "./connections/exclusion-settings";
import type AriadnePlugin from "./main";

export interface AriadneSettings {
	/** Open links in a new pane to the right instead of replacing the current note. */
	enabled: boolean;
	/** Width of each pane, in pixels. */
	paneWidth: number;
	/** Collapse panes that scroll off-screen into narrow title spines. */
	stackPanes: boolean;
	/** Width of a collapsed pane spine, in pixels. */
	spineWidth: number;
	/** Selecting a folder in the file explorer opens it as a folder pane. */
	openFoldersFromExplorer: boolean;
	/** Keep a local history of visited notes for the overview. */
	recordHistory: boolean;
	/** Forget threads older than this many days (0 keeps everything). */
	historyDays: number;
	/** How many links away from the chosen note a new connections view reaches. */
	graphDepth: number;
	/** New connections views also show ancestors (notes linking in); otherwise the note is the origin. */
	showAncestors: boolean;
	/** Notes the path search walks around: names, paths, `Folder/` or `#tag`, one per entry. */
	pathExcludes: string[];
	/** The path search also walks around folder notes (a note named like its folder). */
	skipFolderNotes: boolean;
}

export const DEFAULT_SETTINGS: AriadneSettings = {
	enabled: true,
	paneWidth: 700,
	stackPanes: true,
	spineWidth: 32,
	openFoldersFromExplorer: true,
	recordHistory: true,
	historyDays: 30,
	graphDepth: 2,
	showAncestors: false,
	pathExcludes: [],
	skipFolderNotes: false,
};

export const GRAPH_DEPTH_LIMITS = { min: 1, max: 5 };

const LIMITS = {
	paneWidth: { min: 300, max: 2000 },
	spineWidth: { min: 16, max: 80 },
	historyDays: { min: 0, max: 3650 },
	graphDepth: GRAPH_DEPTH_LIMITS,
};

export function sanitizeSettings(raw: Partial<AriadneSettings> | null | undefined): AriadneSettings {
	const s = { ...DEFAULT_SETTINGS, ...(raw ?? {}) };
	const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
	return {
		enabled: bool(s.enabled, DEFAULT_SETTINGS.enabled),
		paneWidth: clampNumber(s.paneWidth, LIMITS.paneWidth, DEFAULT_SETTINGS.paneWidth),
		stackPanes: bool(s.stackPanes, DEFAULT_SETTINGS.stackPanes),
		spineWidth: clampNumber(s.spineWidth, LIMITS.spineWidth, DEFAULT_SETTINGS.spineWidth),
		openFoldersFromExplorer: bool(s.openFoldersFromExplorer, DEFAULT_SETTINGS.openFoldersFromExplorer),
		recordHistory: bool(s.recordHistory, DEFAULT_SETTINGS.recordHistory),
		historyDays: clampNumber(s.historyDays, LIMITS.historyDays, DEFAULT_SETTINGS.historyDays),
		graphDepth: clampNumber(s.graphDepth, LIMITS.graphDepth, DEFAULT_SETTINGS.graphDepth),
		showAncestors: bool(s.showAncestors, DEFAULT_SETTINGS.showAncestors),
		pathExcludes: Array.isArray(s.pathExcludes)
			? s.pathExcludes.filter((r): r is string => typeof r === "string" && r.trim().length > 0).map((r) => r.trim())
			: [],
		skipFolderNotes: bool(s.skipFolderNotes, DEFAULT_SETTINGS.skipFolderNotes),
	};
}

function clampNumber(value: unknown, range: { min: number; max: number }, fallback: number): number {
	const n = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(n)) return fallback;
	return Math.min(range.max, Math.max(range.min, Math.round(n)));
}

export class AriadneSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: AriadnePlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName("Sideways panes")
			.setDesc("Open links in a new pane to the right of the current note. Panes further right are closed, like a thread.")
			.addToggle((t) =>
				t.setValue(this.plugin.settings.enabled).onChange(async (v) => {
					await this.plugin.updateSettings({ enabled: v });
				}),
			);

		this.numberSetting(
			"Pane width",
			`Width of each pane in pixels (${LIMITS.paneWidth.min}–${LIMITS.paneWidth.max}).`,
			"paneWidth",
		);

		new Setting(containerEl)
			.setName("Stack panes")
			.setDesc("Collapse panes that scroll off-screen into narrow spines showing their title.")
			.addToggle((t) =>
				t.setValue(this.plugin.settings.stackPanes).onChange(async (v) => {
					await this.plugin.updateSettings({ stackPanes: v });
				}),
			);

		this.numberSetting(
			"Spine width",
			`Width of a collapsed pane in pixels (${LIMITS.spineWidth.min}–${LIMITS.spineWidth.max}).`,
			"spineWidth",
		);

		new Setting(containerEl)
			.setName("Open folders from the file explorer")
			.setDesc("Selecting a folder name in the file explorer also opens it as a pane listing its contents.")
			.addToggle((t) =>
				t.setValue(this.plugin.settings.openFoldersFromExplorer).onChange(async (v) => {
					await this.plugin.updateSettings({ openFoldersFromExplorer: v });
				}),
			);

		new Setting(containerEl).setName("Connections").setHeading();

		this.numberSetting(
			"Depth",
			`How many links away from the note the connections reach (${LIMITS.graphDepth.min}–${LIMITS.graphDepth.max}). You can also change it in the view.`,
			"graphDepth",
		);

		new Setting(containerEl)
			.setName("Show ancestors")
			.setDesc("Also show the notes that link to the note, branching out to its left. When off, the note is the origin and only the notes it leads to are shown.")
			.addToggle((t) =>
				t.setValue(this.plugin.settings.showAncestors).onChange(async (v) => {
					await this.plugin.updateSettings({ showAncestors: v });
				}),
			);

		new Setting(containerEl).setName("Paths").setHeading();
		renderExclusionSettings(containerEl, this.plugin);

		new Setting(containerEl).setName("History").setHeading();

		new Setting(containerEl)
			.setName("Record history")
			.setDesc("Remember which notes you open and the links you follow, for the overview. Stored only in this vault's plugin data.")
			.addToggle((t) =>
				t.setValue(this.plugin.settings.recordHistory).onChange(async (v) => {
					await this.plugin.updateSettings({ recordHistory: v });
				}),
			);

		this.numberSetting(
			"Keep history for",
			"Days to keep threads in the overview. Set to 0 to keep them forever.",
			"historyDays",
		);

		new Setting(containerEl)
			.setName("Clear history")
			.setDesc("Remove every thread from the overview.")
			.addButton((b) =>
				b.setButtonText("Clear").setWarning().onClick(() => {
					this.plugin.history.clear();
				}),
			);
	}

	private numberSetting(name: string, desc: string, key: "paneWidth" | "spineWidth" | "historyDays" | "graphDepth"): void {
		new Setting(this.containerEl)
			.setName(name)
			.setDesc(desc)
			.addText((t) => {
				t.inputEl.type = "number";
				t.setValue(String(this.plugin.settings[key]));
				// Apply on blur so typing "7" on the way to "700" doesn't get clamped.
				t.inputEl.addEventListener("blur", () => {
					void this.plugin.updateSettings({ [key]: Number(t.getValue()) }).then(() => {
						t.setValue(String(this.plugin.settings[key]));
					});
				});
			});
	}
}
