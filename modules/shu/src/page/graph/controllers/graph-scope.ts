/**
 * The scope of a graph a view shows: the store its filter choices and settings persist under,
 * the snapshot it reads, and how the host embeds it. A host that scopes a graph provides it, and each graph view and filter under the host reads it; a view
 * without a provider above it reads the main graph's. The context's key is `Symbol.for`'s, so a view of each bundle finds the one
 * provider above it.
 */
import { ContextConsumer, ContextProvider, createContext } from "@lit/context";
import type { ReactiveControllerHost } from "lit";
import type { ViewType } from "../domains/views.js";

/** Where an embedded graph grows as a reader expands it: it enters as its box is to take the room, and leaves as the box returns to its place. */
export type TGraphRoom = { readonly enter: (graph: HTMLElement) => void; readonly leave: (graph: HTMLElement) => void };

/** The store a graph's choices persist under, the snapshot it reads, the layout it opens in where its reader chose none, and the room it expands
 *  to where that isn't the whole window. */
export type TGraphScope = { readonly persist: string; readonly snapshot: string; readonly layout?: ViewType; readonly room?: TGraphRoom };

/** The scope of the main graph, which every view without a provider above it shares. */
export const MAIN_GRAPH_SCOPE = "";
export const MAIN_GRAPH: TGraphScope = { persist: MAIN_GRAPH_SCOPE, snapshot: MAIN_GRAPH_SCOPE };

/** A scope whose choices persist under `persist`, reading the main graph's snapshot. */
export const persistingUnder = (persist: string): TGraphScope => ({ persist, snapshot: MAIN_GRAPH_SCOPE });

export const GraphScopeContext = createContext<TGraphScope>(Symbol.for("haibun.shu.graph-scope"));

type TScopedHost = HTMLElement & ReactiveControllerHost;

/** Reads the scope the nearest provider above `host` states, and follows its changes. */
export const consumeGraphScope = (host: TScopedHost): ContextConsumer<typeof GraphScopeContext, TScopedHost> =>
	new ContextConsumer(host, { context: GraphScopeContext, subscribe: true });

/** Returns the scope a consumer holds, or the main graph's for a consumer without a provider above it. */
export const heldGraphScope = (consumer: ContextConsumer<typeof GraphScopeContext, TScopedHost>): TGraphScope => (consumer.value === undefined ? MAIN_GRAPH : consumer.value);

/** Provides `scope` to the graph views and filters under `host`, a Lit element or any other element, such as a page's box. */
export const provideGraphScope = (host: HTMLElement, scope: TGraphScope): ContextProvider<typeof GraphScopeContext> =>
	new ContextProvider(host, { context: GraphScopeContext, initialValue: scope });
