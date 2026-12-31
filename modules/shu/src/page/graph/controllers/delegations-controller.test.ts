// @vitest-environment jsdom
/** The reads of the delegations a graph draws, and of those that allow reading the record it is about: each under the page's key, and none for a record the page may not read. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactiveControllerHost } from "lit";
import { CAPABILITY_LABEL, DELEGATION_PURPOSE, readAction, ZCAP_ROOT_PREFIX, type TDelegation } from "@haibun/core/lib/domains/actions.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { HAS_BODY_EDGE } from "@haibun/core/lib/domains/record-labels.js";
import { Access, LinkRelations, NOTE_LABEL, SIGNED_BODY_KIND } from "@haibun/core/lib/domains/resources.js";
import { bodyIdOf } from "@haibun/core/lib/records/derivations/bodies.js";
import { declareGraphSpec } from "../../../test/catalog-fixture.js";
import { setupShuTest, stepNames, type TShuTestHandle } from "../../../test/setup.js";
import { LOAD_STATUS } from "../../domains/load.js";
import { DelegationsController } from "./delegations-controller.js";

const QUERY = stepNames("GraphSourceStepper", "graphQuery").method;
const NOTE = { label: NOTE_LABEL, id: "n1" };
const ENDS = "2999-01-01T00:00:00Z";
const ROOT = `${ZCAP_ROOT_PREFIX}${encodeURIComponent(window.location.origin)}`;
const REFUSED = "the site refused the read";

type TRow = Record<string, unknown>;
type TQueried = { label: string; named?: string[]; owned?: true; expression?: string };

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
	return { "@type": CAPABILITY_LABEL, id, expires: ENDS, parentCapability: [{ "@id": `${CAPABILITY_LABEL}:${ROOT}` }], [HAS_BODY_EDGE]: [body] };
};

describe("the delegations a graph states more of", () => {
	let handle: TShuTestHandle;
	let capabilities: TRow[];
	let notes: TRow[];
	let asked: TQueried[];
	let refuses: boolean;
	const changed = vi.fn();
	const host: ReactiveControllerHost = { addController: () => undefined, removeController: () => undefined, requestUpdate: () => undefined, updateComplete: Promise.resolve(true) };

	beforeEach(() => {
		[capabilities, notes, asked, refuses] = [[], [{ "@type": NOTE_LABEL, id: NOTE.id, accessLevel: Access.private }], [], false];
		changed.mockClear();
		handle = setupShuTest({
			dispatch: (method, params) => {
				if (method !== QUERY) throw new Error(`unexpected ${method}`);
				if (refuses) throw new Error(REFUSED);
				const query = params.query as TQueried;
				asked.push(query);
				const vertices = (query.label === NOTE_LABEL ? notes : capabilities).filter(({ id }) => query.named === undefined || query.named.includes(String(id)));
				return { vertices, total: vertices.length, saturated: false };
			},
		});
		declareGraphSpec({
			types: [CAPABILITY_LABEL, NOTE_LABEL],
			rels: { [CAPABILITY_LABEL]: { expires: LinkRelations.EXPIRES.rel, revoked: LinkRelations.REVOKED.rel, parentCapability: LinkRelations.IN_REPLY_TO.rel } },
			edgeRanges: { [CAPABILITY_LABEL]: { parentCapability: [CAPABILITY_LABEL] } },
			queryable: { [CAPABILITY_LABEL]: ["expires"] },
		});
	});
	afterEach(() => handle.teardown());

	it("reads the signed document of each delegation drawn, once", async () => {
		capabilities = [signed("a"), signed("b"), { "@type": CAPABILITY_LABEL, id: ROOT }];
		const delegations = new DelegationsController(host, changed);
		delegations.draws(["a", ROOT]);
		await vi.waitFor(() => expect([...delegations.documents.keys()], "a root isn't signed").toEqual(["a"]));
		delegations.draws(["a", "b"]);
		await vi.waitFor(() => expect([...delegations.documents.keys()]).toEqual(["a", "b"]));
		expect(asked.at(-1)?.named).not.toContain("a");
		const reads = asked.length;
		delegations.draws(["b"]);
		expect(asked).toHaveLength(reads);
	});

	it("states the delegations that allow reading the record the graph is about, at the record's own level, and leaves out a revoked one", async () => {
		capabilities = [
			signed("reads"),
			{ ...signed("revoked"), revoked: "2020-01-01T00:00:00Z" },
			signed("public", { allowedAction: [readAction(Access.public)] }),
			{ "@type": CAPABILITY_LABEL, id: ROOT },
		];
		const delegations = new DelegationsController(host, changed);
		expect(delegations.allowing, "a graph that isn't about who reads a record").toBeUndefined();
		delegations.about(NOTE);
		expect(delegations.allowing?.readers, "until they are read").toEqual([]);
		await vi.waitFor(() => expect(changed).toHaveBeenCalled());
		expect(delegations.allowing?.readers).toEqual([{ delegation: "reads", action: readAction(Access.private) }]);
		delegations.about(undefined);
		expect(delegations.allowing).toBeUndefined();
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
