import { annotationListOf, noteAnnotation, BODY_LABEL, HAS_BODY_EDGE, LinkRelations, SPECIFIC_RESOURCE_LABEL, Access } from "@haibun/core/lib/domains/resources.js";
// @vitest-environment jsdom
/**
 * Tests the order in which a record opens, and how it stays current, through the real interfaces. The conduit dispatch returns the
 * results of the `getIndividualWithEdges` and `annotations` steps. Emitted events drive the live-quad path.
 *
 * `setupShuTest` hydrates a served page through `serveThePage`. `isOffline` then returns false, so these tests don't reach
 * the `offline` provenance. That provenance applies to a page that carries its own actuality record. The e2e suites
 * exercise that branch against a real browser.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { openRecord, refreshAnnotations, recordView, followRecords } from "./entity-controller.js";
import { setupShuTest, makeEntityDispatch, type TShuTestHandle } from "../../test/setup.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import type { TEvent } from "../ports.js";
import { endPage } from "../adapters/page-held.js";
import { LOAD_STATUS } from "../domains/load.js";
import { ACTION_STATUS } from "@haibun/core/lib/domains/action-status.js";
import { INVALIDATION_EDGE, INVALIDATION_LABEL, InvalidationSchema } from "@haibun/core/lib/records/domains/invalidation.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";

const AT = "2026-12-06T00:00:00.000Z";
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 20));

const entity = (subject: string) => ({
	vertex: { "@id": "e1", "@type": "Email", subject },
	edges: [],
	incomingCount: { total: 0, saturated: false },
	stale: { invalidation: null },
	corrected: { correction: null },
	taskStates: { tasks: [] },
});
/** The id of the body a record links once its edge is written. */
const BODY_ID = "e1-body";
/** Returns a read of a record that links its body. */
/** The body a record links once its edge is written, as a read names it. */
const LINKED_BODY = { id: BODY_ID, mediaType: MEDIA_TYPE.plain };
const withBody = (read: ReturnType<typeof entity>) => ({ ...read, vertex: { ...read.vertex, [HAS_BODY_EDGE]: [LINKED_BODY] } });
/** A note on the record's body, as the annotations step returns it with the body's digest as the note quoted it. */
const note = (noteId: string, body: string) => noteAnnotation(noteId, { specificResourceId: `sr-${noteId}`, exact: "a passage", body, source: BODY_ID, sourceDigest: "digest-1" });

const quadEvent = (namedGraph: string, subject: string, predicate: string, object: unknown, objectType?: string): TEvent =>
	quadObservation(`${subject}.q`, 1, [
		{ accessLevel: Access.private, subject, predicate, object, namedGraph, ...(objectType ? { objectType } : {}), timestamp: 1 },
	]) as unknown as TEvent;

/** Returns a dispatch for the two steps the store calls. It counts each call. A test can supply each step's result. */
function stubDispatch(over: { entity?: () => unknown; annotations?: () => unknown } = {}) {
	const calls = { entity: 0, annotations: 0 };
	const dispatch = makeEntityDispatch({
		entity: () => {
			calls.entity++;
			return over.entity ? over.entity() : entity("Hi");
		},
		annotations: () => {
			calls.annotations++;
			return over.annotations ? over.annotations() : annotationListOf([]);
		},
	});
	return { dispatch, calls };
}

describe("an open of a record", () => {
	let handle: TShuTestHandle;
	afterEach(() => handle.teardown());
	beforeEach(endPage);

	it("is a pending stub until an individual is opened", () => {
		handle = setupShuTest(stubDispatch());
		expect(recordView("Email", "e1")).toEqual({ status: LOAD_STATUS.PENDING, annotations: [] });
	});

	it("serves a fetched individual and its anchored annotations with `live` provenance", async () => {
		const { dispatch } = stubDispatch({ annotations: () => annotationListOf([note("c1", "first note")]) });
		handle = setupShuTest({ dispatch });
		await openRecord("Email", "e1", "private");
		const view = recordView("Email", "e1");
		expect(view.status).toBe(LOAD_STATUS.COMPLETED);
		expect(view.provenance).toBe("live");
		expect(view.entity?.vertex.subject).toBe("Hi");
		expect(view.annotations.map((a) => a.body)).toEqual(["first note"]);
	});

	it("shows a held individual at once from the copy the page holds, and reads it again, so a held copy gains the fields a read returns", async () => {
		let read = 0;
		const { dispatch, calls } = stubDispatch({ entity: () => (++read === 1 ? entity("Hi") : { ...entity("Hi"), frame: { lines: ["Email ⊑ Message"], manchester: "" } }) });
		handle = setupShuTest({ dispatch });
		await openRecord("Email", "e1", "public");
		const opening = openRecord("Email", "e1", "private");
		expect(recordView("Email", "e1").provenance).toBe("cache");
		await opening;
		expect(calls.entity).toBe(2);
		expect(recordView("Email", "e1").provenance).toBe("live");
		expect(recordView("Email", "e1").entity?.frame?.lines).toEqual(["Email ⊑ Message"]);
	});

	it("holds the level the shown record was read at, until a read at another level returns it", async () => {
		let refused = false;
		const { dispatch } = stubDispatch({
			entity: () => {
				if (refused) throw new Error("the record isn't held at this level");
				return entity("Hi");
			},
		});
		handle = setupShuTest({ dispatch });
		await openRecord("Email", "e1", Access.private);
		refused = true;
		await openRecord("Email", "e1", Access.opened);
		expect(recordView("Email", "e1").readAt, "the page still shows what it read at private").toBe(Access.private);
		refused = false;
		await openRecord("Email", "e1", Access.opened);
		expect(recordView("Email", "e1").readAt).toBe(Access.opened);
	});

	it("reports the server's error when the server rejects the read of the individual", async () => {
		const { dispatch } = stubDispatch({
			entity: () => {
				throw new Error("Issuer not found: did:example:pookie");
			},
		});
		handle = setupShuTest({ dispatch });
		await openRecord("Email", "e1", "private");
		const view = recordView("Email", "e1");
		expect(view.status).toBe(LOAD_STATUS.FAILED);
		expect(view.refusal?.error).toContain("Issuer not found");
		expect(view.entity).toBeUndefined();
	});

	it("keeps two individuals apart when a label contains a space", async () => {
		const { dispatch } = stubDispatch();
		handle = setupShuTest({ dispatch });
		await openRecord("Draft Note", "b", "private"); // would key the same as ("Draft", "Note b") under a space separator
		expect(recordView("Draft", "Note b").status).toBe(LOAD_STATUS.PENDING);
		expect(recordView("Draft Note", "b").status).toBe(LOAD_STATUS.COMPLETED);
	});

	it("notifies subscribers as the individual resolves", async () => {
		const { dispatch } = stubDispatch();
		handle = setupShuTest({ dispatch });
		const seen: string[] = [];
		followRecords((s) => seen.push(s));
		await openRecord("Email", "e1", "private");
		expect(seen).toContain("e1");
	});
});

describe("the notes of an open record", () => {
	let handle: TShuTestHandle;
	afterEach(() => handle.teardown());
	beforeEach(endPage);

	it("re-resolves a held individual's annotations when a note is anchored on it from anywhere", async () => {
		let round = 0;
		const { dispatch } = stubDispatch({ entity: () => withBody(entity("Hi")), annotations: () => annotationListOf(++round === 1 ? [] : [note("c1", "written elsewhere")]) });
		handle = setupShuTest({ dispatch });
		await openRecord("Email", "e1", "private");
		expect(recordView("Email", "e1").annotations).toEqual([]);

		handle.emit(quadEvent(SPECIFIC_RESOURCE_LABEL, "sr-c1", LinkRelations.HAS_SOURCE.rel, BODY_ID, BODY_LABEL));
		await flush();
		expect(recordView("Email", "e1").annotations.map((a) => a.body)).toEqual(["written elsewhere"]);
	});

	it("reads a held record's notes again when another record links to a passage its notes are anchored in", async () => {
		let round = 0;
		const citing = { ...note("c1", "a citation"), type: "Person", id: "carol@acme.com", rel: LinkRelations.CITES_AS_EVIDENCE.rel };
		const { dispatch } = stubDispatch({ annotations: () => annotationListOf(++round === 1 ? [note("c1", "first note")] : [note("c1", "first note"), citing]) });
		handle = setupShuTest({ dispatch });
		await openRecord("Email", "e1", "private");
		handle.emit(quadEvent("Person", "carol@acme.com", LinkRelations.CITES_AS_EVIDENCE.rel, "sr-unrelated", SPECIFIC_RESOURCE_LABEL));
		await flush();
		expect(round, "a link to a passage the record's notes aren't anchored in doesn't read them again").toBe(1);

		handle.emit(quadEvent("Person", "carol@acme.com", LinkRelations.CITES_AS_EVIDENCE.rel, "sr-c1", SPECIFIC_RESOURCE_LABEL));
		await flush();
		expect(recordView("Email", "e1").annotations.map((a) => `${a.type} ${a.rel}`)).toEqual([`Note ${LinkRelations.TARGET.rel}`, `Person ${LinkRelations.CITES_AS_EVIDENCE.rel}`]);
	});

	it("keeps the annotations it holds when a re-resolve fails rather than reporting an empty list", async () => {
		let round = 0;
		const { dispatch } = stubDispatch({
			annotations: () => {
				if (++round === 1) return annotationListOf([note("c1", "first note")]);
				throw new Error("connection lost");
			},
		});
		handle = setupShuTest({ dispatch });
		await openRecord("Email", "e1", "private");
		expect(recordView("Email", "e1").annotations.map((a) => a.body)).toEqual(["first note"]);

		await refreshAnnotations("Email", "e1");
		expect(recordView("Email", "e1").annotations.map((a) => a.body)).toEqual(["first note"]);
	});

	it("doesn't read annotations for an individual that hasn't resolved, since the store doesn't hold its record", async () => {
		const { dispatch, calls } = stubDispatch();
		handle = setupShuTest({ dispatch });
		await refreshAnnotations("Email", "never-opened");
		expect(calls.annotations).toBe(0);
	});
});

describe("an open record kept current", () => {
	let handle: TShuTestHandle;
	afterEach(() => handle.teardown());
	beforeEach(endPage);

	it("applies a live property change in place and notifies without a refetch", async () => {
		const { dispatch, calls } = stubDispatch();
		handle = setupShuTest({ dispatch });
		await openRecord("Email", "e1", "private");
		const seen: string[] = [];
		followRecords((s) => seen.push(s));

		handle.emit(quadEvent("Email", "e1", "subject", "Updated"));
		await flush();
		expect(recordView("Email", "e1").entity?.vertex.subject).toBe("Updated");
		expect(seen).toContain("e1");
		expect(calls.entity).toBe(1);
	});

	it("reads a held record again when an edge of it is written, so a record read before its body's edge links the body", async () => {
		const reads = [entity("Hi"), withBody(entity("Hi"))];
		const { dispatch, calls } = stubDispatch({ entity: () => itemAt(reads, calls.entity - 1) });
		handle = setupShuTest({ dispatch });
		await openRecord("Email", "e1", "private");
		expect(recordView("Email", "e1").entity?.vertex[HAS_BODY_EDGE], "the record is read before its body's edge is written").toBeUndefined();
		handle.emit(quadEvent("Email", "e1", HAS_BODY_EDGE, BODY_ID, BODY_LABEL));
		await flush();
		expect(recordView("Email", "e1").entity?.vertex[HAS_BODY_EDGE]).toEqual([LINKED_BODY]);
		expect(calls.entity).toBe(2);
	});

	it("reads a record again when an edge of it is written during its first read, and the first read doesn't replace the second", async () => {
		const first = Promise.withResolvers<unknown>();
		const reads = [() => first.promise, () => withBody(entity("Hi"))];
		const { dispatch, calls } = stubDispatch({ entity: () => itemAt(reads, calls.entity - 1)() });
		handle = setupShuTest({ dispatch });
		const opened = openRecord("Email", "e1", "private");
		await flush();
		handle.emit(quadEvent("Email", "e1", HAS_BODY_EDGE, BODY_ID, BODY_LABEL));
		await flush();
		first.resolve(entity("Hi"));
		await opened;
		expect(recordView("Email", "e1").entity?.vertex[HAS_BODY_EDGE], "the read that started after the edge was written").toEqual([LINKED_BODY]);
	});

	it("reads a held record again when an invalidation names it, and when it is written while it reads as stale, so its staleness follows the store", async () => {
		const invalidation = InvalidationSchema.parse({
			id: "inv-1",
			actionStatus: ACTION_STATUS.completed,
			attempts: 1,
			scheduledTime: AT,
			invalidatedType: "Email",
			invalidatedId: "e1",
			atTime: AT,
			depth: 1,
			generatedAtTime: AT,
			accessLevel: Access.private,
		});
		const reads = [entity("Hi"), { ...entity("Hi"), stale: { invalidation } }, entity("Rewritten")];
		const { dispatch, calls } = stubDispatch({ entity: () => itemAt(reads, calls.entity - 1) });
		handle = setupShuTest({ dispatch });
		await openRecord("Email", "e1", "private");
		handle.emit(quadEvent(INVALIDATION_LABEL, invalidation.id, INVALIDATION_EDGE.invalidated, "e1", "Email"));
		await vi.waitFor(() => expect(recordView("Email", "e1").entity?.stale).toEqual({ invalidation }));
		handle.emit(quadEvent("Email", "e1", "subject", "Rewritten"));
		await vi.waitFor(() => expect(recordView("Email", "e1").entity?.stale).toEqual({ invalidation: null }));
		expect(calls.entity).toBe(3);
	});

	it("doesn't fetch an individual the store doesn't hold when a live change names it", async () => {
		const { dispatch } = stubDispatch();
		handle = setupShuTest({ dispatch });
		await openRecord("Email", "e1", "private");
		handle.emit(quadEvent("Email", "e2", "subject", "Other"));
		await flush();
		expect(recordView("Email", "e2").status).toBe(LOAD_STATUS.PENDING);
	});
});
