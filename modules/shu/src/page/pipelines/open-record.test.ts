/** A record whose read was refused is read again as it is written, and one that awaits a step of a running feature as a feature ends. */
import { describe, expect, it, vi } from "vitest";
import { Access, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { typeCollectionRemedy } from "@haibun/core/lib/domains/references.js";
import { REFUSAL_CAUSE, type TUnheldCause } from "@haibun/core/lib/domains/refusal.js";
import { levelPath, SEQ_PATH_FIELD, stepRecordOf } from "@haibun/core/lib/seq-path.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { refusalSaid } from "@haibun/core/lib/rpc-wire.js";
import { LOAD_STATUS } from "../domains/load.js";
import { followRecord, openRecord, recordView, type TOpenScope, type TRecordStore } from "./open-record.js";

const EMAIL = { label: "Email", id: "e1" };
const quad = (namedGraph: string, subject: string, predicate: string): TQuad => ({ accessLevel: Access.private, subject, predicate, object: "Hi", namedGraph, timestamp: 1 });
const FEATURE_END = quad(SEQ_PATH_LABEL, stepRecordOf({ key: "1", featureNum: 1 }, levelPath(0, 1, 0)), SEQ_PATH_FIELD.endedAtTime);
const WRITTEN = quad(EMAIL.label, EMAIL.id, "subject");

/** Opens a record a view shows, whose first read is refused by a cause that states whether the feature that read its link runs. Every later
 *  read returns the record. Returns the store, the count of reads and what sends an observed quad. */
async function refusedRecord(featureRuns: boolean) {
	const cause: TUnheldCause = {
		cause: REFUSAL_CAUSE.unheld,
		ref: { persistedAs: EMAIL.label, id: EMAIL.id },
		definedBy: { record: { persistedAs: "File", id: "mail.md" }, held: false, featureRuns },
	};
	const remedy = typeCollectionRemedy(EMAIL.label);
	const store: TRecordStore = { entries: new Map(), followers: new Set(), unsubscribe: undefined };
	let send: (quads: TQuad[]) => void = () => {
		throw new Error("the open didn't follow the observed quads");
	};
	const readAt = vi
		.fn<TOpenScope["readAt"]>()
		.mockResolvedValue({
			ok: true,
			value: { vertex: { id: EMAIL.id }, edges: [], incomingCount: counted(0), stale: { invalidation: null }, corrected: { correction: null }, taskStates: { tasks: [] } },
		})
		.mockResolvedValueOnce({ ok: false, refusal: { refused: cause, remedy, error: refusalSaid(cause, remedy) } });
	const scope: TOpenScope = {
		store,
		offline: false,
		subscribe: ({ onQuads }) => {
			send = onQuads;
			return () => undefined;
		},
		readAt,
		annotations: { call: () => Promise.reject(new Error("no note is read")), quads: () => Promise.resolve([]), declaresRelation: () => false, properties: () => undefined },
		report: (message) => {
			throw new Error(message);
		},
	};
	followRecord(store, { shows: () => EMAIL, changed: () => undefined });
	await openRecord(scope, EMAIL.label, EMAIL.id, Access.private);
	expect(recordView(store, EMAIL.label, EMAIL.id).status).toBe(LOAD_STATUS.FAILED);
	return { readAt, send: (sent: TQuad) => send([sent]), status: () => recordView(store, EMAIL.label, EMAIL.id).status };
}

describe("a record whose read was refused", () => {
	it("is read again as it is written", async () => {
		const { send, status } = await refusedRecord(false);
		send(WRITTEN);
		await vi.waitFor(() => expect(status()).toBe(LOAD_STATUS.COMPLETED));
	});

	it("is read again as a feature ends where a later step of a running feature may write it, and isn't where none may", async () => {
		const awaiting = await refusedRecord(true);
		awaiting.send(FEATURE_END);
		await vi.waitFor(() => expect(awaiting.status()).toBe(LOAD_STATUS.COMPLETED));
		const ended = await refusedRecord(false);
		ended.send(FEATURE_END);
		expect(ended.readAt).toHaveBeenCalledTimes(1);
	});
});
