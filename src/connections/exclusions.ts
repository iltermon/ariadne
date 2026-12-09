import { App, getAllTags, TFile } from "obsidian";

/**
 * Notes the path search walks around, from the settings. Each rule is one of:
 * - `#tag`: notes with this tag, or a tag nested under it;
 * - `Folder/`: every note inside this folder;
 * - anything else: a note, by path (`People/Kisiler`) or by name (`Kisiler`).
 * With `skipFolderNotes`, a note named like the folder it sits in
 * (`Kisiler/Kisiler.md`) is excluded too.
 */
export interface ExclusionSettings {
	pathExcludes: string[];
	skipFolderNotes: boolean;
}

/** One rule per line; blank lines dropped. */
export function parseRules(text: string): string[] {
	return text.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
}

/** A test that says whether a note is excluded. Build once per search. */
export function exclusionTest(app: App, settings: ExclusionSettings): (path: string) => boolean {
	const tags: string[] = [];
	const folders: string[] = [];
	const notes = new Set<string>();
	for (const rule of settings.pathExcludes) {
		const r = rule.trim().toLowerCase();
		if (!r) continue;
		if (r.startsWith("#")) tags.push(r);
		else if (r.endsWith("/")) folders.push(r.replace(/^\/+/, ""));
		else notes.add(r.replace(/^\/+/, "").replace(/\.md$/, ""));
	}
	const { skipFolderNotes } = settings;
	if (!skipFolderNotes && tags.length === 0 && folders.length === 0 && notes.size === 0) return () => false;

	const cache = new Map<string, boolean>();
	return (path) => {
		let hit = cache.get(path);
		if (hit !== undefined) return hit;
		hit = matches(app, path, { tags, folders, notes, skipFolderNotes });
		cache.set(path, hit);
		return hit;
	};
}

interface Rules {
	tags: string[];
	folders: string[];
	notes: Set<string>;
	skipFolderNotes: boolean;
}

function matches(app: App, path: string, rules: Rules): boolean {
	const lower = path.toLowerCase();
	const noExt = lower.replace(/\.md$/, "");
	const parts = noExt.split("/");
	const name = parts[parts.length - 1] ?? noExt;
	if (rules.notes.has(noExt) || rules.notes.has(name)) return true;
	if (rules.folders.some((f) => lower.startsWith(f))) return true;
	if (rules.skipFolderNotes && parts.length >= 2 && parts[parts.length - 2] === name) return true;
	if (rules.tags.length > 0) {
		const file = app.vault.getAbstractFileByPath(path);
		const meta = file instanceof TFile ? app.metadataCache.getFileCache(file) : null;
		const noteTags = (meta ? getAllTags(meta) ?? [] : []).map((t) => t.toLowerCase());
		if (rules.tags.some((t) => noteTags.some((n) => n === t || n.startsWith(t + "/")))) return true;
	}
	return false;
}

/** The rule that excludes exactly this note: its path without the extension. */
export function ruleFor(path: string): string {
	return path.replace(/\.md$/, "");
}
