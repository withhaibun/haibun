/** The strip's pane elements: creates, updates and removes them, and follows the controls each pane carries. */
import * as z from "zod";
import type { TPaneControl, TPaneElement, TPaneMarks, TPaneSpec, TPaneStrip, TStripElement } from "../ports.js";
import { closestComposed, isPaneElement } from "../domains/element-shapes.js";

/** The detail of a pane's control event: the state its control set. An expand doesn't state a detail. */
const PaneControlDetailSchema = z
	.record(z.string(), z.unknown())
	.nullish()
	.transform((detail) => (detail === undefined ? null : detail));

/** Returns the pane strip over `strip`, which makes its elements in `doc` and defines its views through `elements`. */
export function browserPaneStrip(doc: Document, elements: CustomElementRegistry, strip: TStripElement, marks: TPaneMarks): TPaneStrip {
	/** A pane's id: its column key, or for the page's index pane, which the page renders, its column type. */
	const idOf = (pane: TPaneElement): string | null => pane.dataset.columnKey ?? pane.getAttribute(marks.columnType);
	const paneOf = (id: string): TPaneElement | undefined => strip.panes.find((pane) => pane.dataset.columnKey === id);
	/** The pane `id` names, the page's index pane among them, which `update` and `label` change. */
	const heldPane = (id: string): TPaneElement => {
		const pane = strip.panes.find((p) => idOf(p) === id);
		if (pane === undefined) throw new Error(`the strip doesn't hold the pane ${id} it changes`);
		return pane;
	};
	const tag = marks.paneTag.toUpperCase();
	const followsActive = new Set(marks.followsActive);
	/** Whether the page changes the strip now. The events its panes raise then report the page's change, not one a pane's own control made. */
	let changing = false;
	const changed = <T>(change: () => T): T => {
		changing = true;
		try {
			return change();
		} finally {
			changing = false;
		}
	};
	/** Returns the pane `source` is in: an element's closest pane, or the first pane on an event's path, its target's or its
	 *  current target's, each of which an event states in a different phase of its dispatch. */
	const sourcePane = (source: Element | Event): Element | null => {
		if (source instanceof Element) return paneAround(source);
		const onPath = source.composedPath().find((el): el is Element => el instanceof Element && el.tagName === tag);
		if (onPath !== undefined) return onPath;
		for (const at of [source.target, source.currentTarget]) {
			const pane = at instanceof Element ? paneAround(at) : null;
			if (pane !== null) return pane;
		}
		return null;
	};
	/** Returns the pane that holds `element`, through each shadow root between them: a link a column's view renders is in the view's
	 *  shadow root, where `closest` stops, so a press on it finds its pane through the hosts that hold it. */
	const paneAround = (element: Element): Element | null => closestComposed(element, marks.paneTag);
	return {
		ids: () =>
			strip.panes.flatMap((pane) => {
				const id = idOf(pane);
				return id === null ? [] : [id];
			}),
		places: () =>
			Object.fromEntries(
				strip.panes.flatMap((pane) => {
					const id = idOf(pane);
					return id === null ? [] : [[id, pane.place]];
				}),
			),
		view: (id) => {
			const view = paneOf(id)?.children[0];
			return view instanceof HTMLElement ? view : undefined;
		},
		remove: (id) => {
			const index = strip.panes.findIndex((pane) => idOf(pane) === id);
			// The strip publishes its panes for each removal it makes, so a reader of the panes sees each one.
			if (index >= 0) changed(() => strip.removePane(index));
		},
		label: (id, label) => heldPane(id).setAttribute("label", label),
		update: (id, label, minimized, docked) => {
			const pane = heldPane(id);
			pane.setAttribute("label", label);
			const moves = pane.docked !== docked;
			changed(() => {
				pane.setMinimized(minimized);
				if (moves) pane.setDocked(docked);
			});
			return moves;
		},
		open: async (spec: TPaneSpec) => {
			// One pane for each id: two panes of one id are panes
			// the pipeline can't distinguish.
			if (strip.panes.some((pane) => pane.dataset.columnKey === spec.id)) return undefined;
			const pane = doc.createElement(marks.paneTag);
			if (!isPaneElement(pane)) throw new Error(`<${marks.paneTag}> doesn't offer a pane's methods; the page's bundle defines it before the strip opens a pane`);
			pane.setAttribute("label", spec.label);
			pane.setAttribute(marks.columnType, spec.columnType);
			// The id is also the pane's stored identity, so its width and minimize return when it attaches.
			pane.dataset.columnKey = spec.id;
			if (!spec.closable) pane.setAttribute(marks.closable, "false");
			// Docked and minimized before it attaches, so the strip doesn't lay it out as a column or activate it.
			if (spec.docked) pane.setDocked(true);
			if (spec.minimized) pane.setMinimized(true);
			changed(() => strip.addPane(pane));
			pane.setMinimized(spec.minimized);
			const loading = spec.load();
			pane.awaitView(loading);
			// The pane states the refusal of a load that failed, so there is no view to return.
			const loaded = await loading.then(
				() => true,
				() => false,
			);
			if (!loaded || !strip.panes.includes(pane)) return undefined;
			const view = doc.createElement(spec.viewTag);
			spec.seed(view);
			pane.appendChild(view);
			// A view's methods exist once its element upgrades to its definition. The definition arrives on a later task than
			// its load, and the upgrade of an element made before it is a reaction that hasn't always run when the wait resolves.
			await elements.whenDefined(spec.viewTag);
			elements.upgrade(view);
			const definition = elements.get(spec.viewTag);
			if (definition !== undefined && !(view instanceof definition)) throw new Error(`pane ${spec.id}: <${spec.viewTag}> is defined, and its view didn't upgrade to it`);
			return view;
		},
		settle: (maximized, placementChanged) => {
			if (placementChanged) strip.layoutColumns();
			// The pane that holds a maximize ends it first, so the strip shows every column before another pane hides them.
			const maximizes = (pane: TPaneElement): boolean => maximized !== null && idOf(pane) === maximized;
			changed(() => {
				for (const pane of strip.panes) if (!maximizes(pane)) pane.setMaximized(false);
				strip.panes.find(maximizes)?.setMaximized(true);
			});
			strip.updateAccordion();
			strip.applyActive();
		},
		paneOf: (source) => {
			const at = sourcePane(source);
			const pane = strip.panes.find((p) => p === at);
			return pane === undefined ? undefined : (idOf(pane) ?? undefined);
		},
		after: (source) => {
			const pane = sourcePane(source);
			const index = pane === null ? -1 : strip.panes.findIndex((p) => p === pane);
			if (index < 0) return undefined;
			const followed = (view: Element | undefined): boolean => view !== undefined && followsActive.has(view.tagName.toLowerCase());
			const kept = (p: TPaneElement): boolean => p.hasAttribute(marks.pinned) || p.docked || followed(p.children[0]);
			return strip.panes.slice(index + 1).flatMap((p) => (kept(p) || p.dataset.columnKey === undefined ? [] : [p.dataset.columnKey]));
		},
		close: (id) => {
			const pane = paneOf(id);
			pane?.setPinned(false);
			pane?.close();
		},
		onControl: (handler) => {
			/** Follows the event `name` of a pane's control, as the change `control` reads from its event. */
			const follow = (name: string, control: (detail: Record<string, unknown> | null) => TPaneControl): void =>
				strip.addEventListener(name, (e: Event) => {
					if (!(e instanceof CustomEvent) || !(e.target instanceof HTMLElement))
						throw new Error(`the strip's ${name} event isn't a CustomEvent its pane dispatched, so its control can't be read`);
					const id = e.target.dataset.columnKey;
					const detail = PaneControlDetailSchema.parse(e.detail);
					if (id !== undefined && !changing) handler(id, control(detail));
				});
			follow(marks.events.minimize, (detail) => ({ flag: detail?.minimized === true ? "min" : undefined }));
			follow(marks.events.maximize, (detail) => ({ flag: detail?.maximized === true ? "max" : undefined }));
			follow(marks.events.dock, (detail) => ({ docked: detail?.docked === true }));
			follow(marks.events.expand, () => ({ flag: undefined }));
		},
	};
}
