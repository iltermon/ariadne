import type { App } from "obsidian";

export interface LinkTree {
	path: string;
	children: LinkTree[];
}

export type Direction = "out" | "in";

export interface TreeResult {
	tree: LinkTree;
	/** Notes in the tree, not counting the centre. */
	size: number;
	/** True when the node limit cut the tree short. */
	truncated: boolean;
}

/**
 * Notes within `depth` links of `center`, as a tree. "out" follows the links
 * in each note, "in" follows backlinks. Each note appears once, at its
 * shortest distance from the centre. Only notes (markdown files) take part.
 */
export function buildTree(app: App, center: string, direction: Direction, depth: number, maxNodes: number): TreeResult {
	const neighbours = direction === "out" ? outgoingLinks(app) : incomingLinks(app);
	const root: LinkTree = { path: center, children: [] };
	const seen = new Set([center]);
	let truncated = false;
	let frontier = [root];
	for (let level = 1; level <= depth && frontier.length > 0 && !truncated; level++) {
		const next: LinkTree[] = [];
		for (const node of frontier) {
			for (const path of neighbours(node.path)) {
				if (seen.has(path)) continue;
				if (seen.size > maxNodes) {
					truncated = true;
					break;
				}
				seen.add(path);
				const child = { path, children: [] };
				node.children.push(child);
				next.push(child);
			}
		}
		frontier = next;
	}
	return { tree: root, size: seen.size - 1, truncated };
}

/** Centre → … → `path` (outgoing), or `path` → … → centre (backlinks): the order the links run. */
export function linkOrder(chain: string[], direction: Direction): string[] {
	return direction === "out" ? chain : [...chain].reverse();
}

const isNote = (path: string) => path.endsWith(".md");
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const byName = (a: string, b: string) => collator.compare(baseName(a), baseName(b));

export function outgoingLinks(app: App): (path: string) => string[] {
	const resolved = app.metadataCache.resolvedLinks;
	return (path) => Object.keys(resolved[path] ?? {}).filter((t) => isNote(t) && t !== path).sort(byName);
}

export function incomingLinks(app: App): (path: string) => string[] {
	const incoming = new Map<string, string[]>();
	for (const [source, targets] of Object.entries(app.metadataCache.resolvedLinks)) {
		if (!isNote(source)) continue;
		for (const target of Object.keys(targets)) {
			if (!isNote(target) || target === source) continue;
			let list = incoming.get(target);
			if (!list) incoming.set(target, (list = []));
			list.push(source);
		}
	}
	for (const list of incoming.values()) list.sort(byName);
	return (path) => incoming.get(path) ?? [];
}

export function baseName(path: string): string {
	return (path.split("/").pop() ?? path).replace(/\.md$/, "");
}
