import type { App } from "obsidian";

export interface GraphNode {
	path: string;
	/** Hops from the centre note. */
	depth: number;
	/** The node this one was first reached from, on a shortest path to the centre. */
	parent: string | null;
	/** Number of edges touching this node in the graph. */
	degree: number;
}

export interface GraphEdge {
	/** Linking note. */
	source: string;
	/** Linked note. */
	target: string;
}

export interface LinkGraph {
	nodes: Map<string, GraphNode>;
	edges: GraphEdge[];
	/** True when the node limit cut the graph short. */
	truncated: boolean;
}

export interface GraphOptions {
	depth: number;
	backlinks: boolean;
	maxNodes: number;
}

/**
 * Notes within `depth` links of `center`, found breadth-first. Links are
 * followed outwards, and inwards too when `backlinks` is on. Only notes
 * (markdown files) take part; attachments are left out.
 */
export function buildGraph(app: App, center: string, opts: GraphOptions): LinkGraph {
	const resolved = app.metadataCache.resolvedLinks;
	const isNote = (path: string) => path.endsWith(".md");

	const incoming = new Map<string, string[]>();
	if (opts.backlinks) {
		for (const [source, targets] of Object.entries(resolved)) {
			if (!isNote(source)) continue;
			for (const target of Object.keys(targets)) {
				if (!isNote(target) || target === source) continue;
				let list = incoming.get(target);
				if (!list) incoming.set(target, (list = []));
				list.push(source);
			}
		}
	}
	const outgoing = (path: string) =>
		Object.keys(resolved[path] ?? {}).filter((t) => isNote(t) && t !== path);

	const nodes = new Map<string, GraphNode>([[center, { path: center, depth: 0, parent: null, degree: 0 }]]);
	let truncated = false;
	let frontier = [center];
	for (let depth = 1; depth <= opts.depth && frontier.length > 0; depth++) {
		const next: string[] = [];
		for (const path of frontier) {
			const neighbours = opts.backlinks ? [...outgoing(path), ...(incoming.get(path) ?? [])] : outgoing(path);
			for (const n of neighbours.sort()) {
				if (nodes.has(n)) continue;
				if (nodes.size >= opts.maxNodes) {
					truncated = true;
					break;
				}
				nodes.set(n, { path: n, depth, parent: path, degree: 0 });
				next.push(n);
			}
		}
		frontier = next;
	}

	// Every link between two nodes in the graph, not just the ones the search used.
	const edges: GraphEdge[] = [];
	const seen = new Set<string>();
	for (const source of nodes.keys()) {
		for (const target of outgoing(source)) {
			if (!nodes.has(target)) continue;
			const key = source < target ? `${source}\0${target}` : `${target}\0${source}`;
			if (seen.has(key)) continue;
			seen.add(key);
			edges.push({ source, target });
		}
	}
	for (const { source, target } of edges) {
		nodes.get(source)!.degree++;
		nodes.get(target)!.degree++;
	}
	return { nodes, edges, truncated };
}

/** Centre → … → `path` along the search tree. */
export function pathTo(graph: LinkGraph, path: string): string[] {
	const chain: string[] = [];
	let node = graph.nodes.get(path);
	while (node) {
		chain.unshift(node.path);
		node = node.parent ? graph.nodes.get(node.parent) : undefined;
	}
	return chain;
}
