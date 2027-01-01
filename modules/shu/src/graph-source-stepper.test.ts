// The graph a page reads, over the store this instance holds: the values a filter offers for a type, one individual with the
// edges its quads name, and the axioms of what a graph view shows.
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { inTestStep, OPEN_TEST_LEVELS, storeOfDomains, TEST_LEVELS, textFieldsOf } from "@haibun/core/lib/test/declared-types.js";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
	caveatRefusal,
	getDefaultWorld,
	getTestWorldWithOptions,
	inPrivateTurn,
	LOOPBACK_CAVEAT,
	testWithWorld,
	turnRefusalFrom,
	underCaveat,
	warmSteppers,
} from "@haibun/core/lib/test/lib.js";
import { LogicStepper } from "@haibun/core/lib/test/logic-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import { VERDICT, verdictOf, type TStepResult } from "@haibun/core/lib/domains/protocol.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { MODIFIER, MODIFIER_USE, modifierGroup } from "@haibun/core/lib/domains/modifiers.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import {
	Access,
	AccessLevelSchema,
	CLASS_LABEL,
	FACT_LABEL,
	LinkRelations,
	NOTE_LABEL,
	PROPERTY_LABEL,
	SEQ_PATH_LABEL,
	noteDomainDefinition,
	AccessQuery,
} from "@haibun/core/lib/domains/resources.js";
import { CAVEATED_ACTION } from "@haibun/core/lib/domains/caveats.js";
import { RUN_AUTHORITY, runAuthorizedWith } from "@haibun/core/lib/domains/capability-context.js";
import { FACT_FIELD } from "@haibun/core/lib/records/domains/facts.js";
import { SEQ_PATH_FIELD } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { listOrder, PAGE_ROWS, type TDensityQuery, type TQuad, pageBound } from "@haibun/core/lib/quad-types.js";
import { MAX_PAGE_ROWS, counted } from "@haibun/core/lib/domains/hypermedia.js";
import { pageLimitRefusal } from "@haibun/core/lib/domains/counted-pages.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import { distinctOf } from "@haibun/core/lib/records/derivations/read-records.js";
import * as z from "zod";
import { StepCalls } from "@haibun/core/lib/call-step.js";
import GraphSourceStepper, { filterTopologyMissingRefusal, unstatedFormatIssue } from "./graph-source-stepper.js";
import { RecordsAxiomsProductsSchema, ViewAxiomsProductsSchema, type TGraphView, type TViewAxioms } from "./domains/graph-view.js";
import { augmentViewHypermedia } from "@haibun/core/lib/steps/derivations/step-hypermedia.js";
import { referencedIds, referencedNames, referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { GraphSource, sampleOmitsNote } from "./pipelines/graph-source.js";
import { SUB_SEARCH_BOUND, type TSelectOption } from "./page/derivations/catalog.js";
import type { TPropertyDef } from "@haibun/core/lib/domains/domain-topology.js";
import { declareDomain, withResolvedOrigin } from "@haibun/core/lib/domains/declared-at.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { Representations } from "@haibun/core/lib/records/domains/representations.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { LIMITED_TO_METHOD, SKIPPING_METHOD } from "@haibun/core/lib/step-discovery.js";

function mockQuadStore(overrides: Partial<IQuadStore> = {}): IQuadStore {
	return {
		create: vi.fn(async () => ""),
		update: vi.fn(async () => ""),
		merge: vi.fn(async () => ""),
		writeMany: vi.fn(async () => []),
		removeMany: vi.fn(async () => []),
		get: vi.fn(async () => undefined),
		query: vi.fn(async () => []),
		clear: vi.fn(async () => undefined),
		remove: vi.fn(async () => undefined),
		versionOf: vi.fn(async () => null),
		all: vi.fn(async () => []),
		readRecords: vi.fn(async () => ({ vertices: [], total: 0, saturated: false, order: [] })),
		readRecord: vi.fn(async () => undefined),
		distinctPropertyValues: vi.fn(async () => distinctOf([])),
		density: vi.fn(async () => ({ buckets: [] })),
		getClusteredQuads: vi.fn(async () => ({ quads: [], clusters: [] })),
		...overrides,
	};
}

function selectProducts(result: Awaited<ReturnType<GraphSourceStepper["steps"]["getSelectValues"]["action"]>>): { values: Record<string, TSelectOption[]> } {
	return result.products as { values: Record<string, TSelectOption[]> };
}
/** A field's options as a property's are: each labelled by its own text. */
const textOptions = (values: string[]): TSelectOption[] => values.map((value) => ({ value, label: value }));

beforeAll(() => warmSteppers([Haibun, ResourcesStepper, GraphSourceStepper, LogicStepper]));

describe("the values a filter offers", () => {
	let stepper: GraphSourceStepper;

	beforeEach(async () => {
		stepper = new GraphSourceStepper();
		await stepper.setWorld(getDefaultWorld(), []);
	});

	it("offers the access levels of a Note as its schema states them, as its filter values", async () => {
		const world = stepper.getWorld();
		world.domains = { ...world.domains, ...mapDefinitionsToDomains([noteDomainDefinition], resolveOrigin) };
		world.shared.getStore = vi.fn(() => mockQuadStore());

		const result = await stepper.steps.getSelectValues.action({ label: "Note" });
		expect(result.ok).toBe(true);
		expect(selectProducts(result).values).toEqual({ accessLevel: textOptions([...AccessLevelSchema.options]) });
	});

	it("fails when a filter topology isn't registered for the label", async () => {
		const result = await stepper.steps.getSelectValues.action({ label: "Missing" });
		expect(result.ok).toBe(false);
		if (result.ok) throw new Error("expected missing filter topology to fail");
		expect(result.errorMessage).toContain(filterTopologyMissingRefusal("Missing"));
	});

	it("keeps context-rel select discovery in shu, and offers the values of an enum field from its schema", async () => {
		const world = stepper.getWorld();
		world.domains = {
			...world.domains,
			email: withResolvedOrigin(
				declareDomain({
					selectors: ["test-email"],
					schema: z.object({ id: z.string(), account: z.string(), folder: z.string(), accessLevel: AccessLevelSchema, dateSent: z.date() }),
					coerce: (proto: { value?: unknown }) => proto.value,
					description: "An email message.",
					topology: {
						persistedAs: "Email",
						identity: MADE_HERE,
						accessLevel: Access.confidential,
						id: "id",
						properties: { id: LinkRelations.IDENTIFIER.rel, account: LinkRelations.CONTEXT.rel, folder: LinkRelations.CONTEXT.rel, accessLevel: LinkRelations.ACCESS_LEVEL.rel },
					},
				}),
				resolveOrigin,
			),
		};
		const distinctPropertyValues = vi.fn(async (_label: string, property: string) => distinctOf(property === "account" ? ["primary"] : ["INBOX", "Sent"]));
		world.shared.getStore = vi.fn(() => mockQuadStore({ distinctPropertyValues }));

		const result = await stepper.steps.getSelectValues.action({ label: "Email" });
		expect(result.ok).toBe(true);
		expect(selectProducts(result).values).toEqual({
			account: textOptions(["primary"]),
			accessLevel: textOptions([...AccessLevelSchema.options]),
			folder: textOptions(["INBOX", "Sent"]),
		});
		expect(distinctPropertyValues, "an enum field reads no stored value").toHaveBeenCalledTimes(2);
	});

	it("offers the records an edge reaches, each valued by its address and labelled by the name its type declares", async () => {
		const world = stepper.getWorld();
		const type = (persistedAs: string, properties: Record<string, TPropertyDef>, edges: Record<string, { range: string }> = {}) =>
			withResolvedOrigin(
				declareDomain({
					selectors: [`test-${persistedAs.toLowerCase()}`],
					schema: z.looseObject({ ...textFieldsOf(properties), id: z.string() }),
					description: `A ${persistedAs} a test reads`,
					topology: { persistedAs, identity: MADE_HERE, id: "id", accessLevel: Access.confidential, properties, edges },
				}),
				resolveOrigin,
			);
		world.domains = {
			...world.domains,
			...mapDefinitionsToDomains(
				[type("Action", { id: LinkRelations.IDENTIFIER.rel }, { agent: { range: "Agent" } }), type("Agent", { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel })],
				resolveOrigin,
			),
		};
		const readRecords = vi.fn(async () => ({ vertices: [{ id: "did:key:zWorker", name: "local/1" }], total: 1, saturated: false, order: [] }));
		world.shared.getStore = vi.fn(() => mockQuadStore({ readRecords }));

		const result = await stepper.steps.getSelectValues.action({ label: "Action" });
		expect(result.ok).toBe(true);
		expect(selectProducts(result).values).toEqual({ agent: [{ value: "Agent:did:key:zWorker", label: "local/1" }] });
		expect(readRecords, "the range is read to the sub-search's bound, not whole").toHaveBeenCalledWith(
			expect.objectContaining({ label: "Agent", bound: pageBound(SUB_SEARCH_BOUND + 1) }),
		);
	});
});

describe("one individual with its edges, from the store this instance holds", () => {
	const [EMAIL, MESSAGE] = ["Email", "Message"];
	const ABOUT = LinkRelations.TARGET.rel;
	const declared = (persistedAs: string, edges = {}) =>
		declareDomain({
			selectors: [`test-${persistedAs.toLowerCase()}`],
			schema: z.looseObject({ id: z.string(), address: z.string().optional() }),
			description: `A ${persistedAs} a test reads`,
			topology: { persistedAs, identity: MADE_HERE, id: "id", accessLevel: Access.confidential, properties: { id: LinkRelations.IDENTIFIER.rel }, edges },
		});
	const held = async (): Promise<GraphSourceStepper> => {
		const stepper = new GraphSourceStepper();
		const world = getDefaultWorld();
		world.domains = { ...world.domains, ...mapDefinitionsToDomains([declared(EMAIL), declared(MESSAGE, { about: { rel: ABOUT, range: EMAIL } })], resolveOrigin) };
		await stepper.setWorld(world, []);
		const store = world.shared.getStore();
		await store.merge({ accessLevel: Access.confidential, "@type": EMAIL, id: "a@test.com", address: "a@test.com" });
		await store.merge({ accessLevel: Access.confidential, "@type": MESSAGE, id: "m1" });
		await store.merge({ accessLevel: Access.confidential, "@type": MESSAGE, "@id": "m1", [ABOUT]: referenceTo(EMAIL, "a@test.com") });
		return stepper;
	};

	it("returns the record, its outgoing edges, and the count of records that reference it", async () => {
		const stepper = await held();
		const result = await stepper.steps.getIndividualWithEdges.action({ label: EMAIL, id: "a@test.com" });
		expect(result.ok).toBe(true);
		const read = result.products as { vertex: Record<string, unknown>; edges: Array<{ type: string; direction: string }>; incomingCount: number };
		expect(read.vertex).toMatchObject({ "@id": recordIri(EMAIL, "a@test.com"), "@type": EMAIL, address: "a@test.com" });
		expect(
			read.edges.map(({ type }) => type),
			"the record holds no edge of its own, and the store links the activity that wrote it",
		).toEqual([LinkRelations.WAS_GENERATED_BY.rel]);
		expect(read.incomingCount).toEqual({ total: 1, saturated: false });
	});

	it("states the read of a record as `get {label} {id}`, without words for what it returns apart from its format", () => {
		const { gwta, formats } = new GraphSourceStepper().steps.getIndividualWithEdges;
		expect(gwta).toMatch(/^get \{label: [^}]+\} \{id: [^}]+\}/);
		expect(gwta.endsWith(modifierGroup(MODIFIER.as, MODIFIER_USE.optional))).toBe(true);
		expect(formats).toEqual([{ mediaType: MEDIA_TYPE.jsonld }]);
	});

	it("adds the record as the text of a JSON-LD document where the call names that format, and refuses another", async () => {
		const stepper = await held();
		const read = (format?: string) => stepper.steps.getIndividualWithEdges.action({ label: EMAIL, id: "a@test.com", format });
		expect((await read()).products).not.toHaveProperty("statements");
		const { statements } = (await read(MEDIA_TYPE.jsonld)).products as { statements: string };
		expect(JSON.parse(statements)).toMatchObject({ "@id": recordIri(EMAIL, "a@test.com"), "@type": EMAIL, address: "a@test.com" });
		expect(await read(MEDIA_TYPE.turtle)).toMatchObject({ ok: false, refused: { cause: REFUSAL_CAUSE.invalid, field: MODIFIER.as.slot } });
	});

	it("adds the record in the format of its type's representation, and names each format where it refuses one", async () => {
		const stepper = await held();
		stepper.getWorld().runtime.representations = new Representations([{ persistedAs: EMAIL, mediaType: MEDIA_TYPE.n3, text: (id) => Promise.resolve(`the text of ${id}`) }]);
		const read = (format: string) => stepper.steps.getIndividualWithEdges.action({ label: EMAIL, id: "a@test.com", format });
		expect((await read(MEDIA_TYPE.n3)).products).toMatchObject({ statements: "the text of a@test.com" });
		expect(await read(MEDIA_TYPE.turtle)).toMatchObject({ refused: { issue: unstatedFormatIssue(MEDIA_TYPE.turtle, [MEDIA_TYPE.jsonld, MEDIA_TYPE.n3]) } });
	});

	it("fails where the store doesn't hold the record", async () => {
		const stepper = await held();
		const result = await stepper.steps.getIndividualWithEdges.action({ label: EMAIL, id: "nobody@test.com" });
		expect(result.ok).toBe(false);
	});
});

describe("the clustered sample a graph view reads", () => {
	it("refuses a count of each type's records above MAX_PAGE_ROWS, and doesn't read the store", async () => {
		const stepper = new GraphSourceStepper();
		const world = getDefaultWorld();
		await stepper.setWorld(world, []);
		const getClusteredQuads = vi.fn(async () => ({ quads: [], clusters: [] }));
		world.shared.getStore = vi.fn(() => mockQuadStore({ getClusteredQuads }));
		const over = MAX_PAGE_ROWS + 1;
		const refused = await stepper.steps.getClusteredQuads.action({ perTypeLimit: over });
		expect(refused).toMatchObject({ ok: false });
		expect(refused.ok ? "" : refused.errorMessage).toContain(pageLimitRefusal("getClusteredQuads", over));
		expect(getClusteredQuads).not.toHaveBeenCalled();
	});

	it("holds a subject served by the site a line names, refutes one another site serves, and leaves one outside a sample that omits records unknown", async () => {
		const stepper = new GraphSourceStepper();
		const world = getDefaultWorld();
		await stepper.setWorld(world, []);
		const [here, there] = ["did:web:here.example", "did:web:there.example"];
		const sampled = (omittedCount: number) => {
			const cluster = { type: "Email", totalCount: 1 + omittedCount, sampledCount: 1, omittedCount, sampledSubjects: ["e1"], displayLabels: {}, sites: { e1: here } };
			world.shared.getStore = vi.fn(() => mockQuadStore({ getClusteredQuads: vi.fn(async () => ({ quads: [], clusters: [cluster] })) }));
		};
		const verdictFrom = async (subject: string, id: string) => verdictOf(await stepper.steps.clusteredGraphHoldsFromSite.action({ type: "Email", subject, site: { id } }));
		sampled(3);
		expect([await verdictFrom("e1", here), await verdictFrom("e1", there), await verdictFrom("e2", here)]).toEqual([VERDICT.proved, VERDICT.refuted, VERDICT.unknown]);
		sampled(0);
		expect(await verdictFrom("e2", here), "a whole sample that doesn't hold the subject refutes that it is held").toBe(VERDICT.refuted);
	});

	it("reads every level within the limit of its call, and states the level a selection states", async () => {
		const stepper = new GraphSourceStepper();
		const world = getDefaultWorld();
		await stepper.setWorld(world, []);
		const getClusteredQuads = vi.fn(async (_opts: { accessLevel: string }) => ({ quads: [], clusters: [] }));
		world.shared.getStore = vi.fn(() => mockQuadStore({ getClusteredQuads }));
		await runAuthorizedWith(RUN_AUTHORITY, () => stepper.steps.getClusteredQuads.action({ perTypeLimit: 1 }));
		await runAuthorizedWith(RUN_AUTHORITY, () => stepper.steps.getClusteredQuads.action({ perTypeLimit: 1, selection: { accessLevel: AccessQuery.confidential } }));
		expect(getClusteredQuads.mock.calls.map(([opts]) => opts.accessLevel)).toEqual([AccessQuery.all, AccessQuery.confidential]);
	});
});

describe("the graph reads of a peer", () => {
	it("are refused for an address a host caveat of the call doesn't admit, and in a model's turn that reads above unrestricted, before a request is sent", async () => {
		const stepper = new GraphSourceStepper();
		await stepper.setWorld(getDefaultWorld(), []);
		const federating = async () => await stepper.steps.federateGraphReads.action({ where: "http://localhost:9" });
		await expect(underCaveat(LOOPBACK_CAVEAT, [], federating)).rejects.toMatchObject(caveatRefusal(CAVEATED_ACTION.egress, LOOPBACK_CAVEAT, "localhost:9"));
		await expect(inPrivateTurn(federating)).rejects.toMatchObject({ ...turnRefusalFrom("localhost") });
	});
});

describe("the axioms of what a graph view shows", () => {
	const [EMAIL, A, B, C] = ["Email", "a@test.com", "b@test.com", "c@test.com"];
	const quad = (subject: string, namedGraph: string, predicate: string, object: string, objectType?: string): TQuad => ({
		accessLevel: Access.confidential,
		subject,
		namedGraph,
		predicate,
		object,
		timestamp: subject === A ? 1 : 2,
		...(objectType === undefined ? {} : { objectType }),
	});
	const QUADS = [
		quad(A, EMAIL, "subject", "Roadmap"),
		quad(B, EMAIL, "subject", "Re: Roadmap"),
		quad(B, EMAIL, "inReplyTo", A, EMAIL),
		quad(C, EMAIL, "_held", "beside its type, a record whose quads state neither a property nor an edge"),
		quad("fact-1", FACT_LABEL, FACT_FIELD.domain, "cart"),
		quad("step-1", SEQ_PATH_LABEL, SEQ_PATH_FIELD.stepText, "dinner is ready"),
	];
	const cluster = (type: string, subjects: string[]) => ({
		type,
		totalCount: subjects.length,
		sampledCount: subjects.length,
		omittedCount: 0,
		sampledSubjects: subjects,
		displayLabels: {},
	});
	const CLUSTERS = [cluster(EMAIL, [A, B, C]), cluster(FACT_LABEL, ["fact-1"]), cluster(SEQ_PATH_LABEL, ["step-1"])];
	/** The emails' type, which declares the property and the edge their quads state, so the registry holds their predicates. */
	const EMAIL_TYPE = declareDomain({
		selectors: ["test-email"],
		schema: z.looseObject({ id: z.string(), subject: z.string().optional(), generatedAtTime: z.string() }),
		description: "An email a test reads",
		topology: {
			persistedAs: EMAIL,
			identity: MADE_HERE,
			id: "id",
			accessLevel: Access.confidential,
			properties: { id: LinkRelations.IDENTIFIER.rel, subject: LinkRelations.NAME.rel },
			edges: { inReplyTo: { rel: LinkRelations.IN_REPLY_TO.rel, range: EMAIL } },
		},
	});

	const axiomsFor = async (view: Pick<TGraphView, "overrides"> & Partial<TGraphView>, quads = QUADS): Promise<TViewAxioms> => {
		const stepper = new GraphSourceStepper();
		const world = getDefaultWorld();
		world.domains = { ...world.domains, ...mapDefinitionsToDomains([EMAIL_TYPE], resolveOrigin) };
		world.runtime.steppers = [stepper];
		await stepper.setWorld(world, world.runtime.steppers);
		world.shared.getStore = vi.fn(() => mockQuadStore({ getClusteredQuads: vi.fn(async () => ({ quads, clusters: CLUSTERS })) }));
		const result = await runAuthorizedWith(RUN_AUTHORITY, async () =>
			stepper.steps.showAxioms.action({ view: { perTypeLimit: 10, accessLevel: Access.confidential, hiddenPredicates: [], prune: false, ...view } }),
		);
		if (!result.ok) throw new Error(result.errorMessage);
		// The products as a caller receives them, with the markers of the domain that declares the axioms pane.
		world.domains = { ...world.domains, ...mapDefinitionsToDomains(stepper.cycles.getConcerns?.().domains ?? [], resolveOrigin) };
		const answered = augmentViewHypermedia(world, stepper.steps.showAxioms, result, [stepper]);
		if (!answered.ok) throw new Error(answered.errorMessage);
		return ViewAxiomsProductsSchema.parse(answered.products);
	};
	const named = async (view: Pick<TGraphView, "overrides"> & Partial<TGraphView>): Promise<string[]> => (await axiomsFor(view)).frames.map(({ name }) => name);

	it.each([
		{ perTypeLimit: 1, omitted: 2 },
		{ perTypeLimit: 4, omitted: 0 },
	])("states the sample's omitted records when its per-type limit is $perTypeLimit", async ({ perTypeLimit, omitted }) => {
		const world = getDefaultWorld();
		world.domains = { ...world.domains, ...mapDefinitionsToDomains([EMAIL_TYPE], resolveOrigin) };
		const store = storeOfDomains([EMAIL_TYPE], TEST_LEVELS);
		await inTestStep("0.1", async () => {
			for (const id of [A, B, C]) await store.create({ accessLevel: Access.confidential, "@type": EMAIL, id, subject: id, generatedAtTime: "2026-01-01T00:00:00Z" });
		});
		world.shared.getStore = () => store;
		const axioms = await new GraphSource(world).axiomsOf({ perTypeLimit, accessLevel: Access.confidential, overrides: {}, hiddenPredicates: [], prune: false });
		expect(axioms.summary.individuals).toBe(3 - omitted);
		const [firstLine] = axioms.text.split("\n");
		if (omitted > 0) expect(firstLine).toBe(sampleOmitsNote([`${omitted} records of ${EMAIL}`]));
		else expect(firstLine).toBe(`Class: ${EMAIL}`);
	});

	it("states the axioms of a graph that shows the schema: a record's edge to its Class is its class assertion, and the Class record is in its class's frame", async () => {
		const { frames } = await axiomsFor({ overrides: { [CLASS_LABEL]: true, [PROPERTY_LABEL]: true } });
		expect(frames.find(({ name }) => name === `Class ${EMAIL}`)?.nodes).toContain(EMAIL);
		expect(frames.map(({ name }) => name)).not.toContain("ObjectProperty a");
	});

	it("returns the view its axioms state beside the hypermedia markers of the pane that shows them", async () => {
		const { graphView } = await axiomsFor({ overrides: { [EMAIL]: true } });
		expect(graphView.overrides).toEqual({ [EMAIL]: true });
	});

	it("maps an edge of the shared vocabulary that a type doesn't declare to its relation, as a typed link states it", async () => {
		const { frames } = await axiomsFor({ overrides: {} }, [...QUADS, quad(A, EMAIL, LinkRelations.AUTHOR.rel, B, EMAIL)]);
		expect(frames.map(({ name }) => name)).toContain(`ObjectProperty ${LinkRelations.AUTHOR.rel}`);
	});

	it("describes each record as an individual of its type's class with its facts, each type as a class and each link relation of an edge as a property", async () => {
		const { frames, summary, text } = await axiomsFor({ overrides: { [FACT_LABEL]: true, [SEQ_PATH_LABEL]: true } });
		const frame = (name: string) => frames.find((one) => one.name === name);
		expect(frame(`Individual ${B}`)).toMatchObject({
			manchester: `Individual: <${B}>\n    Types: Email\n    Facts: subject "Re: Roadmap", inReplyTo <${A}>`,
			dl: `Email(<${B}>) · subject(<${B}>, "Re: Roadmap") · inReplyTo(<${B}>, <${A}>)`,
			statement: "Email b@test.com",
			assertedBy: { persistedAs: EMAIL, id: B },
			edges: [{ from: B, label: "inReplyTo", to: A }],
		});
		expect(frame(`Individual step-1`)?.statement, "a step's record states its line").toBe("dinner is ready");
		expect(frame(`ObjectProperty ${LinkRelations.IN_REPLY_TO.rel}`)?.dl).toContain(`∃${LinkRelations.IN_REPLY_TO.rel}.⊤ ⊑ `);
		expect(frame("Class Email")).toMatchObject({ manchester: "Class: Email", dl: "Email ⊑ ⊤", nodes: [A, B, C] });
		expect(summary).toEqual({ classes: 3, properties: 1, individuals: 5 });
		expect(text.split("\n\n")).toHaveLength(frames.length);
	});

	it("states the axioms of the records a view presents, each read with its edges, and the records its edges reach", async () => {
		const stepper = new GraphSourceStepper();
		const world = getDefaultWorld();
		world.domains = { ...world.domains, ...mapDefinitionsToDomains([EMAIL_TYPE], resolveOrigin) };
		world.runtime.steppers = [stepper];
		await stepper.setWorld(world, world.runtime.steppers);
		const store = storeOfDomains([EMAIL_TYPE], OPEN_TEST_LEVELS);
		await inTestStep("0.1", async () => {
			await store.create({ accessLevel: Access.unrestricted, "@type": EMAIL, id: A, subject: "Roadmap", generatedAtTime: "2026-01-01T00:00:00Z" });
			await store.create({
				accessLevel: Access.confidential,
				"@type": EMAIL,
				id: B,
				subject: "Re: Roadmap",
				generatedAtTime: "2026-01-02T00:00:00Z",
				inReplyTo: referenceTo(EMAIL, A),
			});
		});
		world.shared.getStore = () => store;
		const presented = {
			records: [
				{ label: EMAIL, id: B },
				{ label: EMAIL, id: "absent" },
			],
		};
		const result = await runAuthorizedWith(RUN_AUTHORITY, async () => stepper.steps.showAxioms.action({ view: presented }));
		if (!result.ok) throw new Error(result.errorMessage);
		const { frames, presented: stated } = RecordsAxiomsProductsSchema.parse(result.products);
		expect(stated).toEqual(presented);
		const replied = frames.find(({ name }) => name === `Individual ${B}`);
		expect(replied).toMatchObject({ assertedBy: { persistedAs: EMAIL, id: B } });
		expect(replied?.edges).toContainEqual({ from: B, label: "inReplyTo", to: A });
		expect(replied?.dl).toContain(`Email(<${B}>) · `);
		expect(replied?.dl).toContain(`subject(<${B}>, "Re: Roadmap")`);
		expect(frames.map(({ name }) => name)).toEqual(expect.arrayContaining([`Individual ${A}`, "Class Email", `ObjectProperty ${LinkRelations.IN_REPLY_TO.rel}`]));
		expect(
			frames.map(({ name }) => name),
			"a record the store doesn't hold isn't stated",
		).not.toContain("Individual absent");
	});

	it("hides the types a view hides and the predicates a reader hid, prunes, and stops at the time cursor", async () => {
		expect(await named({ overrides: {}, hiddenPredicates: ["inReplyTo"], timeCursor: 1 })).toEqual(["Class Email", `Individual ${A}`]);
		expect(await named({ overrides: { [EMAIL]: true }, prune: true })).toEqual([
			"Class Email",
			`ObjectProperty ${LinkRelations.IN_REPLY_TO.rel}`,
			`Individual ${A}`,
			`Individual ${B}`,
		]);
	});
});

describe("the counts a shape reads, and the rows of a graph query a time bounds", () => {
	it("returns the counts the store reads for a shape, as a page reads them over its own copy", async () => {
		const stepper = new GraphSourceStepper();
		await stepper.setWorld(getDefaultWorld(), []);
		const buckets = [{ start: 0, end: 10, count: 2 }];
		stepper.getWorld().shared.getStore = vi.fn(() => mockQuadStore({ density: vi.fn(async () => ({ buckets })) }));
		const query: TDensityQuery = {
			label: SEQ_PATH_LABEL,
			accessLevel: AccessQuery.all,
			span: { timeField: SEQ_PATH_FIELD.generatedAtTime, from: "2026-01-01", to: "2026-02-01", buckets: 1 },
			groupBy: "status",
		};
		expect(await stepper.steps.density.action({ query })).toEqual({ ok: true, products: { buckets, ...counted(buckets.length) } });
	});

	it("keeps the rows of a graph query written at or after a time, or before it", async () => {
		const world = getTestWorldWithOptions();
		const store = world.shared.getStore();
		const note = (id: string, generatedAtTime: string) => ({ id, author: "did:site:0", generatedAtTime, accessLevel: Access.unrestricted });
		await store.merge({ "@type": "Note", ...note("early", "2026-01-01T00:00:00.000Z") });
		await store.merge({ "@type": "Note", ...note("late", "2026-03-01T00:00:00.000Z") });
		const query = JSON.stringify({ label: "Note", accessLevel: AccessQuery.all, bound: pageBound(PAGE_ROWS) });
		const lines = [`since "2026-02-01", graph query ${query}`, `before "2026-02-01", graph query ${query}`];
		const ran = await testWithWorld(world, lines.join("\n"), [Haibun, ResourcesStepper, GraphSourceStepper, LogicStepper]);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
		const ids = (line: string) => {
			const products = (ran.world.runtime.stepResults as TStepResult[]).find((step) => step.in === line)?.products as { vertices: { id: string }[] } | undefined;
			if (products === undefined) throw new Error(`the line ${line} didn't return products`);
			return products.vertices.map(({ id }) => id);
		};
		expect(ids(itemAt(lines, 0))).toEqual(["late"]);
		expect(ids(itemAt(lines, 1))).toEqual(["early"]);
	});

	it("reads the rows of a graph query in the order, from the offset and to the limit its list combinators state, within the page the query states", () => {
		const { takesListQuery } = new GraphSourceStepper().steps.graphQuery;
		const order = { field: "generatedAtTime", descending: true };
		expect(takesListQuery({ query: { label: "Note", accessLevel: AccessQuery.all, bound: pageBound(5) } }, { order, skip: 1, limit: 2 })).toEqual({
			query: { label: "Note", accessLevel: AccessQuery.all, sortBy: "generatedAtTime", sortOrder: "desc", offset: 1, bound: pageBound(2) },
		});
		expect(
			takesListQuery({ query: { label: "Note", accessLevel: AccessQuery.all, bound: pageBound(5) } }, { skip: 4, limit: 3 }),
			"the rows of the query's page from the offset",
		).toEqual({ query: { label: "Note", accessLevel: AccessQuery.all, offset: 4, bound: pageBound(1) } });
		expect(takesListQuery({ query: { label: "Note", accessLevel: AccessQuery.all, bound: pageBound(5) } }, { skip: 5 }), "an offset past the query's page").toBeUndefined();
		expect(
			takesListQuery({ query: { label: "Note", accessLevel: AccessQuery.all, bound: pageBound(5) } }, { filters: [{ predicate: "name", operator: "eq", value: "a" }] }),
			"a filter narrows the page the query states",
		).toBeUndefined();
		expect(
			takesListQuery({ query: { label: "Note", accessLevel: AccessQuery.all, offset: 1, bound: pageBound(5) } }, { limit: 2 }),
			"a query's own offset stays its list",
		).toBeUndefined();
		expect(
			takesListQuery({ query: { label: "Note", accessLevel: AccessQuery.all, sortBy: "name", bound: pageBound(5) } }, { order }),
			"a query's own order stays its list",
		).toBeUndefined();
		expect(takesListQuery({ query: { textQuery: "rye", accessLevel: AccessQuery.all, bound: pageBound(5) } }, { order }), "a search orders by its scores").toBeUndefined();
		const named = { label: "Note", accessLevel: AccessQuery.all, named: ["a"], bound: pageBound(1) };
		expect(takesListQuery({ query: named }, { order }), "a list's order sorts the records a read names").toEqual({ query: { ...named, ...listOrder(order) } });
		expect(takesListQuery({ query: { label: "Note", accessLevel: AccessQuery.all, bound: pageBound(5) } }, { limit: 0 }), "a page holds a record at least").toBeUndefined();
	});

	it("limits and orders the rows at the store, with the store's count of every row, as a line, as a call that states its statement as a call, and as calls nested", async () => {
		const world = getTestWorldWithOptions();
		const store = world.shared.getStore();
		for (const [id, generatedAtTime] of [
			["early", "2026-01-01T00:00:00.000Z"],
			["late", "2026-03-01T00:00:00.000Z"],
		])
			await store.merge({ "@type": "Note", id, author: "did:site:0", generatedAtTime, accessLevel: Access.unrestricted });
		const line = `limited to 1, ordered by "generatedAtTime", graph query ${JSON.stringify({ label: "Note", accessLevel: AccessQuery.all, bound: pageBound(PAGE_ROWS) })}`;
		const ran = await testWithWorld(world, line, [Haibun, ResourcesStepper, GraphSourceStepper, LogicStepper]);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
		const rows = (products: unknown) => z.object({ vertices: z.array(z.object({ id: z.string() })), total: z.number() }).parse(products);
		const lined = rows((ran.world.runtime.stepResults as TStepResult[]).find((step) => step.in === line)?.products);
		expect({ ids: lined.vertices.map(({ id }) => id), total: lined.total }).toEqual({ ids: ["early"], total: 2 });
		const statement = {
			method: stepMethodName("GraphSourceStepper", "graphQuery"),
			params: { query: { label: "Note", accessLevel: AccessQuery.all, bound: pageBound(PAGE_ROWS) } },
		};
		const called = await runAuthorizedWith(RUN_AUTHORITY, () => StepCalls.of(ran.world, ran.world.runtime.steppers ?? []).stated(LIMITED_TO_METHOD, { count: 1, statement }));
		expect(called.result.ok, JSON.stringify(called.result)).toBe(true);
		expect(rows(called.result.products).total).toBe(2);
		const ordered = { method: stepMethodName("Haibun", "orderedBy"), params: { field: "generatedAtTime", statement } };
		const skipped = { method: SKIPPING_METHOD, params: { count: 1, statement: ordered } };
		const nested = await runAuthorizedWith(RUN_AUTHORITY, () =>
			StepCalls.of(ran.world, ran.world.runtime.steppers ?? []).stated(LIMITED_TO_METHOD, { count: 1, statement: skipped }),
		);
		expect(nested.result.ok, JSON.stringify(nested.result)).toBe(true);
		const page = rows(nested.result.products);
		expect({ ids: page.vertices.map(({ id }) => id), total: page.total }, "a call that states a combinator's call as its statement").toEqual({ ids: ["late"], total: 2 });
	});

	it("returns recent store reads and writes through graphQuery over StoreAccess bounded by access level", async () => {
		const world = getTestWorldWithOptions();
		const store = world.shared.getStore();
		await store.merge({ "@type": "Note", id: "priv-1", author: "did:site:0", generatedAtTime: "2026-01-01T00:00:00.000Z", accessLevel: Access.confidential });
		await store.merge({ "@type": "Note", id: "pub-1", author: "did:site:0", generatedAtTime: "2026-01-01T00:00:00.000Z", accessLevel: Access.unrestricted });
		const pubLine = `limited to 10, graph query ${JSON.stringify({ label: "StoreAccess", accessLevel: Access.unrestricted, bound: pageBound(PAGE_ROWS) })}`;
		const writesLine = `limited to 10, graph query ${JSON.stringify({ label: "StoreAccess", accessLevel: AccessQuery.all, expression: 'accessKind value "write"', bound: pageBound(PAGE_ROWS) })}`;
		const ran = await testWithWorld(world, `${pubLine}\n${writesLine}`, [Haibun, ResourcesStepper, GraphSourceStepper]);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
		const results = ran.world.runtime.stepResults as TStepResult[];
		const pubResult = results.find((step) => step.in === pubLine)?.products as { vertices: Array<{ accessed: unknown }> };
		expect(pubResult.vertices.flatMap(({ accessed }) => referencedIds(accessed))).toEqual(["pub-1"]);
		const writesResult = results.find((step) => step.in === writesLine)?.products as { vertices: Array<{ accessed: unknown }> };
		expect(writesResult.vertices.flatMap(({ accessed }) => referencedNames(accessed)).filter(({ label }) => label === NOTE_LABEL)).toEqual(
			["pub-1", "priv-1"].map((id) => ({ label: NOTE_LABEL, id })),
		);
	});
});
