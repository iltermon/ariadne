import type { LinkGraph } from "./graph";
import { ForceLayout, Point } from "./layout";

export interface GraphHandlers {
	/** A node was selected (clicked without dragging). */
	select(path: string, evt: MouseEvent): void;
	hover(path: string, evt: MouseEvent, el: SVGElement): void;
	menu(path: string, evt: MouseEvent): void;
}

interface NodeEls {
	group: SVGGElement;
	point: Point;
}

interface EdgeEls {
	line: SVGLineElement;
	a: Point;
	b: Point;
	source: string;
	target: string;
}

type Drag =
	| { kind: "pan"; startX: number; startY: number; x: number; y: number }
	| { kind: "node"; path: string; point: Point; startX: number; startY: number; moved: boolean; wasFixed: boolean };

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 4;
/** Below this zoom, only the centre and hovered notes keep their labels. */
const LABEL_ZOOM = 0.6;
const DRAG_THRESHOLD = 4;

/** Draws a link graph as SVG and animates its force layout. */
export class GraphRenderer {
	private svg: SVGSVGElement;
	private viewport: SVGGElement;
	private edgeLayer: SVGGElement;
	private nodeLayer: SVGGElement;
	private layout: ForceLayout | null = null;
	private nodes = new Map<string, NodeEls>();
	private edges: EdgeEls[] = [];
	private view = { x: 0, y: 0, k: 1 };
	private centered = false;
	private drag: Drag | null = null;
	private frame = 0;

	constructor(parentEl: HTMLElement, private handlers: GraphHandlers) {
		this.svg = parentEl.createSvg("svg", { cls: "fp-graph-svg" });
		this.viewport = this.svg.createSvg("g");
		this.edgeLayer = this.viewport.createSvg("g", { cls: "fp-graph-edges" });
		this.nodeLayer = this.viewport.createSvg("g", { cls: "fp-graph-nodes" });

		this.svg.addEventListener("pointerdown", (evt) => this.onPointerDown(evt));
		this.svg.addEventListener("pointermove", (evt) => this.onPointerMove(evt));
		this.svg.addEventListener("pointerup", (evt) => this.onPointerUp(evt));
		this.svg.addEventListener("pointercancel", (evt) => this.onPointerUp(evt));
		this.svg.addEventListener("wheel", (evt) => this.onWheel(evt), { passive: false });
	}

	/** Show `graph`. Notes already on screen keep their positions. */
	setGraph(graph: LinkGraph, center: string): void {
		const previous = this.layout;
		const layout = new ForceLayout(graph, center);
		if (previous) {
			for (const [path, p] of layout.points) {
				const old = previous.points.get(path);
				if (old && !p.fixed) Object.assign(p, { x: old.x, y: old.y, vx: 0, vy: 0 });
			}
			// Mostly the same graph: settle gently instead of exploding again.
			if (previous.points.has(center)) layout.reheat(0.3);
		}
		this.layout = layout;
		this.drag = null;

		this.edgeLayer.empty();
		this.nodeLayer.empty();
		this.edges = [];
		this.nodes.clear();

		for (const { source, target } of graph.edges) {
			const a = layout.points.get(source);
			const b = layout.points.get(target);
			if (!a || !b) continue;
			const line = this.edgeLayer.createSvg("line", { cls: "fp-graph-edge" });
			this.edges.push({ line, a, b, source, target });
		}

		for (const node of graph.nodes.values()) {
			const point = layout.points.get(node.path);
			if (!point) continue;
			const group = this.nodeLayer.createSvg("g", { cls: "fp-graph-node" });
			group.dataset.path = node.path;
			group.dataset.depth = String(Math.min(node.depth, 3));
			group.toggleClass("is-center", node.path === center);
			const r = node.path === center ? 9 : 4 + Math.min(Math.sqrt(node.degree) * 1.5, 8);
			group.createSvg("circle", { attr: { r } });
			const label = group.createSvg("text", { attr: { y: r + 13 } });
			label.textContent = noteName(node.path);
			group.addEventListener("mouseenter", (evt) => this.highlight(node.path, evt, group));
			group.addEventListener("mouseleave", () => this.highlight(null));
			group.addEventListener("contextmenu", (evt) => {
				evt.preventDefault();
				this.handlers.menu(node.path, evt);
			});
			this.nodes.set(node.path, { group, point });
		}

		this.draw();
		this.start();
	}

	/** Put the centre note back in the middle at the default zoom. */
	recenter(): void {
		const { width, height } = this.svg.getBoundingClientRect();
		this.view = { x: width / 2, y: height / 2, k: 1 };
		this.centered = width > 0;
		this.draw();
	}

	destroy(): void {
		cancelAnimationFrame(this.frame);
		this.frame = 0;
		this.layout = null;
	}

	private start(): void {
		if (this.frame) return;
		const step = () => {
			this.frame = 0;
			if (!this.layout) return;
			this.layout.tick();
			this.draw();
			if (!this.layout.settled || this.drag) this.frame = requestAnimationFrame(step);
		};
		this.frame = requestAnimationFrame(step);
	}

	private draw(): void {
		if (!this.centered) this.recenterSilently();
		const { x, y, k } = this.view;
		this.viewport.setAttribute("transform", `translate(${x} ${y}) scale(${k})`);
		this.svg.toggleClass("is-zoomed-out", k < LABEL_ZOOM);
		for (const { group, point } of this.nodes.values()) {
			group.setAttribute("transform", `translate(${point.x} ${point.y})`);
		}
		for (const { line, a, b } of this.edges) {
			line.setAttribute("x1", String(a.x));
			line.setAttribute("y1", String(a.y));
			line.setAttribute("x2", String(b.x));
			line.setAttribute("y2", String(b.y));
		}
	}

	private recenterSilently(): void {
		const { width, height } = this.svg.getBoundingClientRect();
		if (width === 0) return;
		this.view = { x: width / 2, y: height / 2, k: this.view.k };
		this.centered = true;
	}

	/** Emphasise `path` and its neighbours; null clears it. */
	private highlight(path: string | null, evt?: MouseEvent, el?: SVGElement): void {
		if (this.drag?.kind === "node") return;
		this.svg.toggleClass("has-focus", path !== null);
		const linked = new Set<string>();
		for (const edge of this.edges) {
			const on = path !== null && (edge.source === path || edge.target === path);
			edge.line.toggleClass("is-linked", on);
			if (on) linked.add(edge.source === path ? edge.target : edge.source);
		}
		for (const [p, { group }] of this.nodes) {
			group.toggleClass("is-focused", p === path);
			group.toggleClass("is-linked", linked.has(p));
		}
		if (path && evt && el) this.handlers.hover(path, evt, el);
	}

	private toGraph(evt: MouseEvent): { x: number; y: number } {
		const rect = this.svg.getBoundingClientRect();
		const { x, y, k } = this.view;
		return { x: (evt.clientX - rect.left - x) / k, y: (evt.clientY - rect.top - y) / k };
	}

	private onPointerDown(evt: PointerEvent): void {
		if (evt.button !== 0) return;
		const target = evt.target instanceof Element ? evt.target.closest<SVGGElement>(".fp-graph-node") : null;
		const path = target?.dataset.path;
		const node = path ? this.nodes.get(path) : undefined;
		if (path && node) {
			this.drag = {
				kind: "node", path, point: node.point,
				startX: evt.clientX, startY: evt.clientY, moved: false, wasFixed: node.point.fixed,
			};
		} else {
			this.drag = { kind: "pan", startX: evt.clientX, startY: evt.clientY, x: this.view.x, y: this.view.y };
			this.svg.addClass("is-panning");
		}
		this.svg.setPointerCapture(evt.pointerId);
	}

	private onPointerMove(evt: PointerEvent): void {
		const drag = this.drag;
		if (!drag) return;
		const dx = evt.clientX - drag.startX;
		const dy = evt.clientY - drag.startY;
		if (drag.kind === "pan") {
			this.view.x = drag.x + dx;
			this.view.y = drag.y + dy;
			this.draw();
			return;
		}
		if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
		drag.moved = true;
		const at = this.toGraph(evt);
		Object.assign(drag.point, { x: at.x, y: at.y, vx: 0, vy: 0, fixed: true });
		this.layout?.reheat(0.3);
		this.start();
	}

	private onPointerUp(evt: PointerEvent): void {
		const drag = this.drag;
		this.drag = null;
		this.svg.removeClass("is-panning");
		if (this.svg.hasPointerCapture(evt.pointerId)) this.svg.releasePointerCapture(evt.pointerId);
		if (drag?.kind !== "node") return;
		drag.point.fixed = drag.wasFixed;
		if (!drag.moved && evt.type === "pointerup") this.handlers.select(drag.path, evt);
	}

	private onWheel(evt: WheelEvent): void {
		evt.preventDefault();
		const rect = this.svg.getBoundingClientRect();
		const mx = evt.clientX - rect.left;
		const my = evt.clientY - rect.top;
		const { x, y, k } = this.view;
		const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k * Math.exp(-evt.deltaY * 0.0015)));
		this.view = { x: mx - ((mx - x) / k) * next, y: my - ((my - y) / k) * next, k: next };
		this.draw();
	}
}

export function noteName(path: string): string {
	const name = (path.split("/").pop() ?? path).replace(/\.md$/, "");
	return name.length > 32 ? name.slice(0, 31) + "…" : name;
}
