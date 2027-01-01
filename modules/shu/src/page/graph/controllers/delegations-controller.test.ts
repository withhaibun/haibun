// @vitest-environment jsdom
/** The read of the delegations that allow reading the record a graph is about: under the page's key, and none for a record the page may not read. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactiveControllerHost } from "lit";
import { CAPABILITY_LABEL, DELEGATION_PURPOSE, readAction, ZCAP_ROOT_PREFIX, type TDelegation } from "@haibun/core/lib/domains/actions.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { CONVERSATION_LABEL, HAS_BODY_EDGE } from "@haibun/core/lib/domains/record-labels.js";
import { recordsAt } from "@haibun/core/lib/domains/resource-identity.js";
import { recordAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { Access, LinkRelations, NOTE_LABEL, SIGNED_BODY_KIND } from "@haibun/core/lib/domains/resources.js";
import { bodyIdOf } from "@haibun/core/lib/records/derivations/bodies.js";
import { declareGraphSpec } from "../../../test/catalog-fixture.js";
import { setupShuTest, stepNames, type TShuTestHandle } from "../../../test/setup.js";
import { LOAD_STATUS } from "../../domains/load.js";
import { EDGES_FIELD } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { MAX_REACHING_RECORDS } from "@haibun/core/lib/quad-types.js";
import { DelegationsController } from "./delegations-controller.js";

const QUERY = stepNames("GraphSourceStepper", "graphQuery").method;
const NOTE = { label: NOTE_LABEL, id: "n1" };
const ENDS = "2999-01-01T00:00:00Z";
const ROOT = `${ZCAP_ROOT_PREFIX}${encodeURIComponent(window.location.origin)}`;
const REFUSED = "the site refused the read";

type TRow = Record<string, unknown>;
type TQueried = { label: string; named?: string[]; owned?: true; expression?: string; withEdges?: number };

const edgeTo = (type: string, id: string) => ({ type, target: { "@type": CAPABILITY_LABEL, id } });
const signed = (id: string, stated: Partial<TDelegation> = {}): TRow => {
	const document: TDelegation = {
		id,
		parentCapability: ROOT,
		invocationTarget: window.location.origin,
		expires: ENDS,
		proof: { proofPurpose: DELEGATION_PURPOSE, capabilityChain: [ROOT] },
		...stated,
	};
	const body = { id: bodyIdOf({ label: CAPABILITY_LABEL, id }, SIGNED_BODY_KIND), mediaType: MEDIA_TYPE.json, content: JSON.stringify(document) };
	return { "@type": CAPABILITY_LABEL, id, expires: ENDS, [EDGES_FIELD]: [edgeTo(LinkRelations.IN_REPLY_TO.rel, String(document.parentCapability))], [HAS_BODY_EDGE]: [body] };
};

describe("the delegations a graph states more of", () => {
	let handle: TShuTestHandle;
	let capabilities: TRow[];
	let notes: TRow[];
	let asked: TQueried[];
	let refuses: boolean;
	let may: (action: string) => boolean;
	const changed = vi.fn();
	const host: ReactiveControllerHost = { addController: () => undefined, removeController: () => undefined, requestUpdate: () => undefined, updateComplete: Promise.resolve(true) };

	beforeEach(() => {
		[capabilities, notes, asked, refuses] = [[], [{ "@type": NOTE_LABEL, id: NOTE.id, accessLevel: Access.confidential }], [], false];
		may = () => true;
		changed.mockClear();
		handle = setupShuTest({
			may: (action) => may(action),
			dispatch: (method, params) => {
				if (method !== QUERY) throw new Error(`unexpected ${method}`);
				if (refuses) throw new Error(REFUSED);
				const query = params.query as TQueried;
				asked.push(query);
				const vertices = (query.label === NOTE_LABEL ? notes : capabilities)
					.filter(({ id }) => query.named === undefined || query.named.includes(String(id)))
					.filter(({ expires }) => query.expression === undefined || expires !== undefined);
				// A page of records carries their edges where the read states so, and for the count it states.
				const stated = vertices.map(({ [EDGES_FIELD]: edges = [], ...row }, at) => (at < (query.withEdges ?? 0) ? { ...row, [EDGES_FIELD]: edges } : row));
				return { vertices: stated, total: vertices.length, saturated: false };
			},
		});
		declareGraphSpec({
			types: [CAPABILITY_LABEL, CONVERSATION_LABEL, NOTE_LABEL],
			rels: { [CAPABILITY_LABEL]: { expires: LinkRelations.EXPIRES.rel, revoked: LinkRelations.REVOKED.rel, parentCapability: LinkRelations.IN_REPLY_TO.rel } },
			edgeRanges: { [CAPABILITY_LABEL]: { parentCapability: [CAPABILITY_LABEL] } },
			queryable: { [CAPABILITY_LABEL]: ["expires"] },
		});
	});
	afterEach(() => handle.teardown());

	it("states the delegations that allow reading the record the graph is about, at the record's own level, and leaves out a revoked one", async () => {
		capabilities = [
			signed("reads"),
			{ ...signed("revoked"), revoked: "2020-01-01T00:00:00Z" },
			signed("reads-public", { allowedAction: [readAction(Access.unrestricted)] }),
			{ "@type": CAPABILITY_LABEL, id: ROOT },
		];
		const delegations = new DelegationsController(host, changed);
		expect(delegations.allowing, "a graph that isn't about who reads a record").toBeUndefined();
		delegations.about(NOTE);
		expect(delegations.allowing?.readers, "until they are read").toEqual([]);
		await vi.waitFor(() => expect(changed).toHaveBeenCalled());
		expect(delegations.allowing?.readers).toEqual([{ delegation: "reads", action: readAction(Access.confidential), holds: VERDICT.proved }]);
		expect(delegations.allowing?.leavesOut, "the page read each delegation").toBeUndefined();
		delegations.about(undefined);
		expect(delegations.allowing).toBeUndefined();
	});

	it("states a delegation over the conversation a confidential record is in as one that allows its read, and none over another conversation", async () => {
		const over = (id: string) => signed(id, { invocationTarget: recordAddress(recordsAt(window.location.origin), CONVERSATION_LABEL, id) });
		capabilities = [over("its-own"), over("another"), { "@type": CAPABILITY_LABEL, id: ROOT }];
		notes = notes.map((note) => ({ ...note, [EDGES_FIELD]: [{ type: LinkRelations.CONTEXT.rel, target: { "@type": CONVERSATION_LABEL, id: "its-own" } }] }));
		const delegations = new DelegationsController(host, changed);
		delegations.about(NOTE);
		await vi.waitFor(() => expect(delegations.allowing?.readers).toEqual([{ delegation: "its-own", action: readAction(Access.confidential), holds: VERDICT.proved }]));
	});

	it("states that it leaves delegations out, where the page may not read each or the instance has more than one read returns", async () => {
		capabilities = [signed("reads"), { "@type": CAPABILITY_LABEL, id: ROOT }];
		may = (action) => action !== readAction(Access.confidential);
		const delegations = new DelegationsController(host, changed);
		delegations.about(NOTE);
		await vi.waitFor(() => expect(delegations.allowing?.leavesOut).toBe("access"));
		expect(delegations.allowing?.readers).toMatchObject([{ holds: VERDICT.unknown }]);
		may = () => true;
		capabilities = Array.from({ length: MAX_PAGE_ROWS }, (_, at) => ({ "@type": CAPABILITY_LABEL, id: `d${at}`, expires: ENDS }));
		delegations.about(NOTE);
		await vi.waitFor(() => expect(delegations.allowing?.leavesOut).toBe("limit"));
	});

	it("leaves out a delegation that rests on a revoked one, whether by its parent or by the delegation that bounded it, however many allow the read", async () => {
		const revoked = { revoked: "2020-01-01T00:00:00Z" };
		const bounded = signed("bounded");
		bounded[EDGES_FIELD] = [edgeTo(LinkRelations.IN_REPLY_TO.rel, ROOT), edgeTo(LinkRelations.WAS_DERIVED_FROM.rel, "approval")];
		const many = Array.from({ length: MAX_REACHING_RECORDS + 1 }, (_, at) => signed(`d${at}`));
		capabilities = [
			...many,
			bounded,
			{ ...signed("approval"), ...revoked },
			signed("under", { parentCapability: "parent", proof: { proofPurpose: DELEGATION_PURPOSE, capabilityChain: [ROOT, { id: "parent", parentCapability: ROOT }] } }),
			{ ...signed("parent"), ...revoked },
			{ "@type": CAPABILITY_LABEL, id: ROOT },
		];
		const delegations = new DelegationsController(host, changed);
		delegations.about(NOTE);
		await vi.waitFor(() => expect(delegations.readers.state).toMatchObject({ status: LOAD_STATUS.COMPLETED }));
		expect(delegations.allowing?.readers).toEqual(many.map(({ id }) => ({ delegation: id, action: readAction(Access.confidential), holds: VERDICT.proved })));
	});

	it("reads no delegation of a record the page may not read, and states no reader of it", async () => {
		[capabilities, notes] = [[signed("reads")], []];
		const delegations = new DelegationsController(host, changed);
		delegations.about(NOTE);
		await vi.waitFor(() => expect(changed).toHaveBeenCalled());
		expect(delegations.allowing?.readers).toEqual([]);
		expect(asked.map(({ label }) => label)).toEqual([NOTE_LABEL]);
	});

	it("keeps the refusal of a read for the view to draw, and states no reader", async () => {
		refuses = true;
		const delegations = new DelegationsController(host, changed);
		delegations.about(NOTE);
		await vi.waitFor(() => expect(delegations.readers.state).toMatchObject({ status: LOAD_STATUS.FAILED, refusal: { error: expect.stringContaining(REFUSED) } }));
		expect(delegations.allowing?.readers).toEqual([]);
	});
});
