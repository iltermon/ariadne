import { App, FuzzySuggestModal, TFile } from "obsidian";

/** Pick a note by name. */
export class NoteSuggestModal extends FuzzySuggestModal<TFile> {
	constructor(app: App, placeholder: string, private onPick: (file: TFile) => void, private exclude?: string) {
		super(app);
		this.setPlaceholder(placeholder);
	}

	getItems(): TFile[] {
		return this.app.vault.getMarkdownFiles().filter((f) => f.path !== this.exclude);
	}

	getItemText(file: TFile): string {
		return file.path.replace(/\.md$/, "");
	}

	onChooseItem(file: TFile): void {
		this.onPick(file);
	}
}

/** Ask for a note; resolves to null when the picker is dismissed. */
export function pickNote(app: App, placeholder: string, exclude?: string): Promise<TFile | null> {
	return new Promise((resolve) => {
		let picked: TFile | null = null;
		const modal = new NoteSuggestModal(app, placeholder, (file) => (picked = file), exclude);
		const close = modal.onClose.bind(modal);
		modal.onClose = () => {
			close();
			// onChooseItem runs after onClose, so wait a tick for the pick.
			window.setTimeout(() => resolve(picked), 0);
		};
		modal.open();
	});
}
