import type { App } from "obsidian";
import { baseName, incomingLinks, outgoingLinks } from "./tree";

/**
 * How one step of a path is linked: "out" when the previous note links to
 * this one, "in" when this note links back to the previous one, "both" when
 * each links to the other.
 */
export type StepKind = "out" | "in" | "both";

export interface NotePath {
	/** The notes from the start to the end, in order. */
	notes: string[];
	/** kinds[i] is the link between notes[i] and notes[i + 1]. */
	kinds: StepKind[];
}

export interface PathOptions {
	/** Only follow links the way they run. Off: backlinks count as steps too. */
	directed: boolean;
	/** How many more steps than the shortest path a path may take. */
	extra: number;
	/** Stop after this many paths. */
	maxPaths: number;
	/** Notes a path may not pass through. The two ends are always allowed. */
	skip?: (path: string) => boolean;
}

export interface PathResult {
	paths: NotePath[];
	/** Steps in the shortest path; null when the notes aren't connected. */
	shortest: number | null;
	/** True when the path or work limit stopped the search early. */
	truncated: boolean;
}

type Neighbours = (path: string) => string[];

/** Upper bound on search steps, so a dense vault can't freeze the app. */
const MAX_WORK = 200_000;

/** The paths between two notes in the vault's link graph. */
export function findNotePaths(app: App, from: string, to: string, options: PathOptions): PathResult {
	return findPaths(outgoingLinks(app), incomingLinks(app), from, to, options);
}

/**
 * Every simple path from `from` to `to` that is at most `extra` steps longer
 * than the shortest one, shortest first. Pure, so it can run on any graph.
 */
export function findPaths(out: Neighbours, inc: Neighbours, from: string, to: string, options: PathOptions): PathResult {
	const { directed, extra, maxPaths, skip } = options;
	if (from === to) return { paths: [{ notes: [from], kinds: [] }], shortest: 0, truncated: false };

	const allowed = (p: string) => p === from || p === to || !skip?.(p);
	const keep = (n: Neighbours): Neighbours => (skip ? (p) => n(p).filter(allowed) : n);
	const forward: Neighbours = keep(directed ? out : (p) => union(out(p), inc(p)));
	const backward: Neighbours = keep(directed ? inc : (p) => union(out(p), inc(p)));

	// Distance from every note to the target, walking links backwards.
	const toTarget = new Map([[to, 0]]);
	let frontier = [to];
	while (frontier.length > 0 && !toTarget.has(from)) {
		const next: string[] = [];
		for (const node of frontier) {
			const d = toTarget.get(node)! + 1;
			for (const prev of backward(node)) {
				if (toTarget.has(prev)) continue;
				toTarget.set(prev, d);
				next.push(prev);
			}
		}
		frontier = next;
	}
	const shortest = toTarget.get(from);
	if (shortest === undefined) return { paths: [], shortest: null, truncated: false };
	const limit = shortest + extra;

	// The BFS stopped once it reached `from`, so a note it never reached may
	// still be close to the target: only nodes it measured can be ruled out.
	// With extra steps allowed, finish the BFS so pruning stays exact.
	if (extra > 0) {
		while (frontier.length > 0) {
			const next: string[] = [];
			for (const node of frontier) {
				const d = toTarget.get(node)! + 1;
				if (d > limit) continue;
				for (const prev of backward(node)) {
					if (toTarget.has(prev)) continue;
					toTarget.set(prev, d);
					next.push(prev);
				}
			}
			frontier = next;
		}
	}

	// One pass per length, so a cut-off list still holds the shortest paths.
	const paths: string[][] = [];
	const onPath = new Set([from]);
	const stack = [from];
	let work = 0;
	let truncated = false;
	const walk = (node: string, steps: number): void => {
		for (const nextNode of forward(node)) {
			if (truncated) return;
			if (++work > MAX_WORK) {
				truncated = true;
				return;
			}
			if (onPath.has(nextNode)) continue;
			const rest = toTarget.get(nextNode);
			if (rest === undefined || stack.length + rest > steps) continue;
			if (nextNode === to) {
				if (stack.length !== steps) continue;
				paths.push([...stack, to]);
				if (paths.length >= maxPaths) truncated = true;
				continue;
			}
			onPath.add(nextNode);
			stack.push(nextNode);
			walk(nextNode, steps);
			stack.pop();
			onPath.delete(nextNode);
		}
	};
	for (let steps = shortest; steps <= limit && !truncated; steps++) walk(from, steps);

	paths.sort((a, b) => a.length - b.length || compareNames(a, b));
	const outSets = new Map<string, Set<string>>();
	const linksTo = (a: string, b: string): boolean => {
		let set = outSets.get(a);
		if (!set) outSets.set(a, (set = new Set(out(a))));
		return set.has(b);
	};
	const kinds = (notes: string[]): StepKind[] =>
		notes.slice(1).map((b, i) => {
			const a = notes[i]!;
			const ab = linksTo(a, b);
			const ba = linksTo(b, a);
			return ab && ba ? "both" : ab ? "out" : "in";
		});
	return { paths: paths.map((notes) => ({ notes, kinds: kinds(notes) })), shortest, truncated };
}

function union(a: string[], b: string[]): string[] {
	if (b.length === 0) return a;
	const seen = new Set(a);
	return [...a, ...b.filter((p) => !seen.has(p))];
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function compareNames(a: string[], b: string[]): number {
	for (let i = 0; i < a.length; i++) {
		const c = collator.compare(baseName(a[i]!), baseName(b[i]!));
		if (c !== 0) return c;
	}
	return 0;
}
