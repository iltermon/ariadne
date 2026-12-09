import { App, Modal, Setting } from "obsidian";
import type AriadnePlugin from "../main";
import { parseRules } from "./exclusions";

/** The "excluded notes" settings, shared by the settings tab and the Paths view's dialog. */
export function renderExclusionSettings(containerEl: HTMLElement, plugin: AriadnePlugin): void {
	new Setting(containerEl)
		.setName("Skip folder notes")
		.setDesc("Paths don't pass through a note named like the folder it's in, such as Kisiler/Kisiler. Useful when folder notes are indexes that link to everything inside.")
		.addToggle((t) =>
			t.setValue(plugin.settings.skipFolderNotes).onChange(async (v) => {
				await plugin.updateSettings({ skipFolderNotes: v });
			}),
		);

	const desc = createFragment((f) => {
		f.appendText("Paths don't pass through these notes, though you can still find paths from or to them. One per line:");
		const list = f.createEl("ul");
		list.createEl("li", { text: "a note's name or path, such as Kisiler or People/Kisiler" });
		list.createEl("li", { text: "a folder ending in /, such as Index/, for every note inside it" });
		list.createEl("li", { text: "a tag, such as #index, for every note with it" });
	});
	new Setting(containerEl)
		.setName("Excluded notes")
		.setDesc(desc)
		.setClass("fp-exclusions-setting")
		.addTextArea((t) => {
			t.setPlaceholder("Kisiler\nIndex/\n#index");
			t.setValue(plugin.settings.pathExcludes.join("\n"));
			t.inputEl.rows = 6;
			t.inputEl.addEventListener("blur", () => {
				void plugin.updateSettings({ pathExcludes: parseRules(t.getValue()) });
			});
		});
}

/** The same settings, in a dialog opened from the Paths view. */
export class ExclusionModal extends Modal {
	constructor(app: App, private plugin: AriadnePlugin) {
		super(app);
	}

	onOpen(): void {
		this.titleEl.setText("Excluded from paths");
		renderExclusionSettings(this.contentEl, this.plugin);
	}

	onClose(): void {
		// Save a list still being edited.
		this.contentEl.querySelector("textarea")?.blur();
		this.contentEl.empty();
	}
}
