/**
 * The record a view shows, as the view provides it to the controls inside it (`RecordContext`): its address and the calls it offers,
 * so a control reads the record through the shadow roots between them rather than through attributes each view repeats. The context's
 * key is `Symbol.for`'s, so a control of each bundle finds the record of the view that holds it.
 */
import { ContextConsumer, ContextProvider, createContext } from "@lit/context";
import type { ReactiveControllerHost } from "lit";
import type { TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/typed-links.js";

/** A record a view shows: its address, and the calls it offers (`_links`), by rel. */
export type TShownRecord = { address: TIndividualAddress; links: Readonly<Record<string, TCallLink>> };

export const RecordContext = createContext<TShownRecord | undefined>(Symbol.for("haibun.shu.record"));

type TRecordHost = HTMLElement & ReactiveControllerHost;

/** Provides the record `host` shows to the controls inside it, which `setValue` states as the record changes. */
export const provideRecord = (host: TRecordHost): ContextProvider<typeof RecordContext> => new ContextProvider(host, { context: RecordContext });

/** Reads the record of the view that holds `host`, and requests `host`'s update as it changes; undefined outside a view of a record. */
export const consumeRecord = (host: TRecordHost): ContextConsumer<typeof RecordContext, TRecordHost> => new ContextConsumer(host, { context: RecordContext, subscribe: true });
