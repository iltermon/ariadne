import type { LinkGraph } from "./graph";

export interface Point {
	x: number;
	y: number;
	vx: number;
	vy: number;
	/** Held in place (the centre note, or a node being dragged). */
	fixed: boolean;
}

const REPULSION = 2400;
const SPRING_LENGTH = 70;
const SPRING = 0.04;
const GRAVITY = 0.012;
const DAMPING = 0.82;
const ALPHA_DECAY = 0.985;
const ALPHA_MIN = 0.01;

/**
 * A small force-directed layout: nodes push each other apart, links pull
 * their ends together, and everything drifts gently towards the centre.
 * Nodes start on rings by depth so the first frames already read well.
 */
export class ForceLayout {
	readonly points = new Map<string, Point>();
	private links: [Point, Point][] = [];
	private alpha = 1;

	constructor(graph: LinkGraph, center: string) {
		const rings = new Map<number, string[]>();
		for (const node of graph.nodes.values()) {
			let ring = rings.get(node.depth);
			if (!ring) rings.set(node.depth, (ring = []));
			ring.push(node.path);
		}
		for (const [depth, paths] of rings) {
			paths.forEach((path, i) => {
				const angle = (2 * Math.PI * i) / paths.length + depth;
				const r = depth * SPRING_LENGTH * 1.5;
				this.points.set(path, {
					x: Math.cos(angle) * r,
					y: Math.sin(angle) * r,
					vx: 0,
					vy: 0,
					fixed: path === center,
				});
			});
		}
		for (const { source, target } of graph.edges) {
			const a = this.points.get(source);
			const b = this.points.get(target);
			if (a && b) this.links.push([a, b]);
		}
	}

	get settled(): boolean {
		return this.alpha < ALPHA_MIN;
	}

	/** Keep moving for a while (after a drag, for example). */
	reheat(alpha = 0.5): void {
		this.alpha = Math.max(this.alpha, alpha);
	}

	tick(): void {
		if (this.settled) return;
		const pts = [...this.points.values()];
		const a = this.alpha;

		for (let i = 0; i < pts.length; i++) {
			const p = pts[i]!;
			for (let j = i + 1; j < pts.length; j++) {
				const q = pts[j]!;
				let dx = p.x - q.x;
				let dy = p.y - q.y;
				let d2 = dx * dx + dy * dy;
				if (d2 < 0.01) {
					dx = Math.random() - 0.5;
					dy = Math.random() - 0.5;
					d2 = 0.01;
				}
				const f = (REPULSION * a) / d2;
				const d = Math.sqrt(d2);
				p.vx += (dx / d) * f;
				p.vy += (dy / d) * f;
				q.vx -= (dx / d) * f;
				q.vy -= (dy / d) * f;
			}
		}

		for (const [p, q] of this.links) {
			const dx = q.x - p.x;
			const dy = q.y - p.y;
			const d = Math.sqrt(dx * dx + dy * dy) || 1;
			const f = (d - SPRING_LENGTH) * SPRING * a;
			p.vx += (dx / d) * f;
			p.vy += (dy / d) * f;
			q.vx -= (dx / d) * f;
			q.vy -= (dy / d) * f;
		}

		for (const p of pts) {
			if (p.fixed) {
				p.vx = p.vy = 0;
				continue;
			}
			p.vx = (p.vx - p.x * GRAVITY * a) * DAMPING;
			p.vy = (p.vy - p.y * GRAVITY * a) * DAMPING;
			p.x += p.vx;
			p.y += p.vy;
		}
		this.alpha *= ALPHA_DECAY;
	}
}
