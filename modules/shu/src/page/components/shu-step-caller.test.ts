// @vitest-environment jsdom
/**
 * A step's form: an input for each field of a composite parameter, the fields of the type a record's data is of once the
 * type is chosen, page target keys that carry the caller's number, and a call's outcome. A value that doesn't parse refuses the
 * form's values without a call, a step the site refuses shows the site's refusal, and a result's rows read as one table.
 */
import { RELOAD, responseTooLarge } from "@haibun/core/lib/rpc-wire.js";
import { MAKER } from "@haibun/core/lib/domains/domain-topology.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { ADD_RELATION_LABEL, ADD_ROW_LABEL, CALL_OUTCOME, REMOVE_ROW_LABEL, RERUN_LABEL, SHU_ATTR, SHU_TAG } from "../../domains/elements.js";
import { REASONING_TASK } from "@haibun/core/lib/records/domains/claim.js";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import * as z from "zod";
import { buildConcernCatalog, type TConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { deriveNamingDomains, DOMAIN_RECORD_ID, mapDefinitionsToDomains, refDomainKey } from "@haibun/core/lib/domains/domains.js";
import { Access, DOMAIN_PERSISTED_TYPE, LinkRelations, NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { noteDomainDefinition } from "@haibun/core/lib/domains/note-domain.js";
import { WAYPOINT_ENSURE_METHOD, waypointParams } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { DOMAIN_INDIVIDUAL_ADDRESS } from "@haibun/core/lib/domains/references.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { SEARCH_DEBOUNCE_MS } from "../controllers/clock-controller.js";
import { HISTORY, navigate } from "../controllers/route-controller.js";
import { rpcAnswer } from "@haibun/core/lib/test/rpc-answer.js";
import { catalog } from "../controllers/catalog-controller.js";
import { declareRegistry } from "../../test/catalog-fixture.js";
import { persistedTypeDefinition, stepsShown, refusalsIn, stepNames, nextTask, pageLacksStep, setupShuTest, stateInline, type TShuTestHandle } from "../../test/setup.js";
import { requiredActionOf, undeclaredStepRefusal } from "../controllers/registry-controller.js";
import "./shu-step-caller.js";
import type { ShuStepCaller } from "./shu-step-caller.js";
import { moreRecordsSaid, type ShuCombobox } from "./shu-combobox.js";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { pageConcern, SHU_CONCERNS, SHU_TARGETS } from "../../domains/concern-targets.js";
import { CONCERN_ATTRIBUTE, concernSelector, targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { PREVIEW_BOUND } from "@haibun/core/lib/domains/domain-preview.js";
import { StepMethodSchema, stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { LIMITED_TO_METHOD } from "@haibun/core/lib/step-discovery.js";
import { REFUSAL_CAUSE, REMEDY } from "@haibun/core/lib/domains/refusal.js";
import { requestRemedy } from "@haibun/core/lib/rpc-wire.js";
import { FIELD_REQUIRED, unfilledSaid, invalidInput } from "../derivations/step-input.js";

const OPEN = stepMethodName("Lists", "open");
const STEP = stepMethodName("Absent", "step");

/** A type a record of which the generic create writes. */
const NOTE = "Note";

type TStepSpec = Parameters<typeof stepsShown>[0][number];

const ISSUER: TStepSpec = {
	...stepNames("IssueStepper", "createIssuer"),
	pattern: "create issuer {issuer: issuer}",
	paramDomains: { issuer: "issuer" },
	inputSchema: {
		type: "object",
		properties: { issuer: { type: "object", properties: { did: { type: "string", description: "The issuer's DID." }, name: { type: "string" } }, required: ["did"] } },
		required: ["issuer"],
	},
};

/** A step of one text parameter. */
const GREET: TStepSpec = {
	...stepNames("GreetStepper", "greet"),
	pattern: "greet {name}",
	paramDomains: { name: "string" },
	inputSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
};

/** A step that takes a statement. */
const ENSURE: TStepSpec = {
	...stepNames("WayfareStepper", "ensure"),
	pattern: "ensure {outcome: statement}",
	paramDomains: { outcome: "statement" },
	inputSchema: { type: "object", properties: { outcome: { type: "string" } }, required: ["outcome"] },
};

/** A step that takes an individual's address. */
const INDIVIDUAL_IS_A: TStepSpec = {
	...stepNames("LogicStepper", "individualIsA"),
	pattern: "individual {address: individual-address} is a {expression: class-expression}",
	paramDomains: { address: DOMAIN_INDIVIDUAL_ADDRESS, expression: "class-expression" },
	inputSchema: {
		type: "object",
		properties: {
			address: { type: "object", properties: { persistedAs: { type: "string" }, id: { type: "string" } }, required: ["persistedAs", "id"] },
			expression: { type: "string" },
		},
		required: ["address", "expression"],
	},
};

/** The step that reads the records a parameter offers. */
const GRAPH_QUERY: TStepSpec = { ...stepNames("GraphStepper", "graphQuery"), pattern: "graph query {query}", contract: { read: true }, readsRecordsAt: Access.unrestricted };

/** A caller of `step`, once it has read the step's definition from the page's registry and drawn its form. */
async function aCaller(step: TStepSpec, attributes: Record<string, string> = {}, concerns?: TConcernCatalog, values: Record<string, string> = {}): Promise<ShuStepCaller> {
	declareRegistry(concerns === undefined ? stepsShown([step]) : stepsShown([step], {}, concerns));
	const caller = document.createElement(SHU_TAG.STEP_CALLER) as ShuStepCaller;
	caller.setAttribute("step", step.method);
	for (const [name, value] of Object.entries(attributes)) caller.setAttribute(name, value);
	caller.values = values;
	document.body.appendChild(caller);
	await nextTask();
	await caller.updateComplete;
	return caller;
}

const shown = (caller: ShuStepCaller): string => caller.shadowRoot?.innerHTML ?? "";

/** The control of the form named `name`. */
function control<T extends HTMLElement>(caller: ShuStepCaller, name: string): T {
	const found = [...(caller.shadowRoot?.querySelectorAll<T>("[name]") ?? [])].find((input) => input.getAttribute("name") === name);
	if (found === undefined) throw new Error(`the form draws no input named ${name}`);
	return found;
}

/** The visible name of the control named `name`: the name of the nearest field that holds it, and the term the name links to. */
const named = (caller: ShuStepCaller, name: string): (string | null)[] => {
	const field = control(caller, name).closest(SHU_TAG.FIELD);
	return [field?.getAttribute("label") ?? null, field?.getAttribute("term") ?? null];
};

/** Chooses `option` in the form's select `select`, as a reader does. */
async function choose(caller: ShuStepCaller, select: HTMLSelectElement, option: string): Promise<void> {
	select.value = option;
	select.dispatchEvent(new Event("change"));
	await nextTask();
	await caller.updateComplete;
}

/** Types `text` in the combobox named `name` and enters it, which picks the record of that title, or the text itself as an id. */
async function pickRecord(caller: ShuStepCaller, name: string, text: string): Promise<void> {
	const combo = control<ShuCombobox>(caller, name);
	combo.enter(text);
	await combo.updateComplete;
	combo.shadowRoot?.querySelector(".combo-input")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
	await combo.updateComplete;
}

/** Submits the form with what its inputs hold. */
async function submitted(caller: ShuStepCaller): Promise<void> {
	caller.shadowRoot?.querySelector("form")?.dispatchEvent(new Event("submit"));
	await nextTask();
	await caller.updateComplete;
}

/** Calls the step with `values`, and waits for the caller to draw what the call gives. */
async function called(caller: ShuStepCaller, values: Record<string, string>): Promise<void> {
	await caller.callStep(values);
	await caller.updateComplete;
}

describe("shu-step-caller", () => {
	let page: TShuTestHandle;
	beforeEach(() => {
		page = setupShuTest();
	});
	afterEach(() => page.teardown());

	it("renders an input for each field of a composite parameter, rather than for its JSON", async () => {
		const caller = await aCaller(ISSUER);
		expect(shown(caller)).toContain('name="issuer.did"');
		expect(shown(caller)).toContain('name="issuer.name"');
		expect(shown(caller)).not.toMatch(/name="issuer"[^.]/);
	});

	it("shows what its schema describes a field as in the field's empty input, and the field's name and type where it doesn't describe it", async () => {
		const caller = await aCaller(ISSUER);
		const placeholder = (name: string) => caller.shadowRoot?.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.placeholder;
		expect(placeholder("issuer.did")).toBe("The issuer's DID.");
		expect(placeholder("issuer.name")).toBe("name?: string");
	});

	/** The step that creates a record of a type it takes, whose data's fields follow from the type. */
	const CREATE_TYPED: TStepSpec = {
		...stepNames("StoreStepper", "createTyped"),
		pattern: "create {label: persisted-type} {data: record-data}",
		paramDomains: { label: "persisted-type", data: "record-data" },
		recordData: { data: "label" },
		inputSchema: { type: "object", properties: { label: { type: "string" }, data: { type: "object" } }, required: ["label", "data"] },
	};

	it("renders the fields of the type a record's data is of, once the type is chosen", async () => {
		const concerns = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition(NOTE, { properties: { title: LinkRelations.NAME.rel } })], resolveOrigin), []);
		const caller = await aCaller(CREATE_TYPED, {}, concerns);
		const select = caller.shadowRoot?.querySelector<HTMLSelectElement>('select[name="label"]');
		if (!select) throw new Error("the type isn't offered as a choice");
		expect(
			[...select.options].map((option) => option.value),
			"the declared types are offered",
		).toContain(NOTE);
		select.value = NOTE;
		select.dispatchEvent(new Event("change"));
		await caller.updateComplete;
		expect(shown(caller), "the chosen type's fields").toContain('name="data.title"');
		expect(shown(caller)).toContain('name="data.id"');
		expect(shown(caller), "the step that writes the record states its time").not.toContain('name="data.generatedAtTime"');
	});

	it("states a visible name for each input, the parameter's or the field's declared one, which links to the term the field declares", async () => {
		const greet = await aCaller(GREET);
		expect(named(greet, "name")).toEqual(["name", null]);
		const issuer = await aCaller(ISSUER);
		expect([named(issuer, "issuer.did"), named(issuer, "issuer.name")]).toEqual([
			["did", null],
			["name", null],
		]);
		const concerns = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition(NOTE, { properties: { title: LinkRelations.NAME.rel } })], resolveOrigin), []);
		const create = await aCaller(CREATE_TYPED, {}, concerns, { label: NOTE });
		expect([named(create, "label"), named(create, "data.title"), named(create, "data.id")]).toEqual([
			["label", null],
			["title", catalog().fieldIri(NOTE, "title")],
			["id", catalog().fieldIri(NOTE, "id")],
		]);
		expect(catalog().fieldIri(NOTE, "title"), "the title declares a term").toBeDefined();
		expect(control<HTMLInputElement>(create, "data.title").getAttribute("aria-label"), "the accessible name is the visible one").toBe("title");
	});

	it("renders the fields of a Note, whose statement names a definition its schema holds, as a line and its JSON", async () => {
		const concerns = buildConcernCatalog(mapDefinitionsToDomains([noteDomainDefinition], resolveOrigin), []);
		const caller = await aCaller(CREATE_TYPED, {}, concerns, { label: NOTE_LABEL });
		const placeholder = (name: string) => caller.shadowRoot?.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.placeholder;
		expect(placeholder("data.statement.line")).toBe("line: string");
		expect(placeholder("data.statement.statement")).toBe("statement: JSON");
		expect(placeholder("data.id"), "the id is derived from the Note's keys").toBe("id?: string");
	});

	it("starts the fields of a record's data with the data it is given, by the type it is given", async () => {
		const concerns = buildConcernCatalog(mapDefinitionsToDomains([noteDomainDefinition], resolveOrigin), []);
		const caller = await aCaller(CREATE_TYPED, {}, concerns, {
			label: NOTE_LABEL,
			data: JSON.stringify({ id: "n1", statement: { line: "show vars", statement: { functor: "shown" } } }),
		});
		const held = (name: string) => caller.shadowRoot?.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value;
		expect([held("data.id"), held("data.statement.line"), held("data.statement.statement")]).toEqual(["n1", "show vars", '{"functor":"shown"}']);
	});

	it("starts its inputs with the values it is given, which a reader changes before the call", async () => {
		const caller = await aCaller(GREET, {}, undefined, { name: "world" });
		expect(caller.shadowRoot?.querySelector<HTMLInputElement>('input[name="name"]')?.value).toBe("world");
	});

	it("starts a composite parameter's inputs with the fields of the JSON object it is given", async () => {
		const caller = await aCaller(ISSUER, {}, undefined, { issuer: '{"did":"did:key:z6MkAnn","name":"Ann"}' });
		const field = (name: string) => caller.shadowRoot?.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value;
		expect([field("issuer.did"), field("issuer.name")]).toEqual(["did:key:z6MkAnn", "Ann"]);
	});

	it("shows the id it is given for a reference parameter, though the store doesn't hold that record", async () => {
		const domains = deriveNamingDomains(mapDefinitionsToDomains([persistedTypeDefinition(NOTE)], resolveOrigin), resolveOrigin);
		const READ_NOTE: TStepSpec = {
			...stepNames("NoteStepper", "readNote"),
			pattern: "read note {note}",
			paramDomains: { note: refDomainKey(NOTE.toLowerCase()) },
			inputSchema: { type: "object", properties: { note: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } }, required: ["note"] },
		};
		const caller = await aCaller(READ_NOTE, {}, buildConcernCatalog(domains, []), { note: "note-not-yet-stored" });
		const combo = caller.shadowRoot?.querySelector(SHU_TAG.COMBOBOX) as (HTMLElement & { updateComplete: Promise<unknown> }) | null;
		if (!combo) throw new Error("the reference parameter doesn't render a picker");
		await combo.updateComplete;
		expect(combo.shadowRoot?.querySelector<HTMLInputElement>(".combo-input")?.value).toBe("note-not-yet-stored");
	});

	it("offers the records of the type an individual's address names by their titles, and calls with the picked record's address", async () => {
		const concerns = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition(NOTE, { properties: { title: LinkRelations.NAME.rel } })], resolveOrigin), []);
		const sent: unknown[] = [];
		page.siteAnswers((method, params) => {
			if (method === GRAPH_QUERY.method)
				return rpcAnswer(
					{ vertices: [{ "@type": NOTE, id: "note-1", title: "Shopping list", generatedAtTime: "2026-11-06T00:00:00Z" }], edges: [], total: 1, saturated: false },
					200,
				);
			if (method === INDIVIDUAL_IS_A.method) sent.push(params);
			return rpcAnswer({}, 200);
		});
		declareRegistry(stepsShown([INDIVIDUAL_IS_A, GRAPH_QUERY], {}, concerns));
		const caller = document.createElement(SHU_TAG.STEP_CALLER) as ShuStepCaller;
		caller.setAttribute("step", INDIVIDUAL_IS_A.method);
		document.body.appendChild(caller);
		await nextTask();
		await caller.updateComplete;
		const select = caller.shadowRoot?.querySelector<HTMLSelectElement>('select[name="address.persistedAs"]');
		if (!select) throw new Error("the address's type isn't offered as a choice");
		expect(
			[...select.options].map((option) => option.value),
			"the declared types are offered",
		).toContain(NOTE);
		select.value = NOTE;
		select.dispatchEvent(new Event("change"));
		await nextTask();
		await caller.updateComplete;
		const combo = caller.shadowRoot?.querySelector(SHU_TAG.COMBOBOX) as (HTMLElement & { options: { value: string; label: string }[] }) | null;
		if (!combo) throw new Error("the address's id doesn't render a picker");
		expect([combo.getAttribute("concern"), combo.getAttribute("concern-key")]).toEqual([SHU_CONCERNS["step-input"], "individual-is-a-0-address-id"]);
		expect(
			combo.options.map(({ value, label }) => ({ value, label })),
			"a record shows by its title and holds its id",
		).toEqual([{ value: "note-1", label: "Shopping list" }]);
		await pickRecord(caller, "address.id", "Shopping list");
		control<HTMLInputElement>(caller, "expression").value = NOTE;
		await submitted(caller);
		expect(sent).toEqual([{ address: { persistedAs: NOTE, id: "note-1" }, expression: NOTE }]);
	});

	it("fills one open input in place with the picker of a record, by its title, and of a choice among listed values", async () => {
		const concerns = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition(NOTE, { properties: { title: LinkRelations.NAME.rel } })], resolveOrigin), []);
		const RATE_RECORD: TStepSpec = {
			...stepNames("NoteStepper", "rateRecord"),
			pattern: "rate {id: record-id} of {label: persisted-type} as {rating}",
			paramDomains: { label: DOMAIN_PERSISTED_TYPE, id: DOMAIN_RECORD_ID, rating: "rating" },
			recordIds: { id: "label" },
			inputSchema: {
				type: "object",
				properties: { label: { type: "string" }, id: { type: "string" }, rating: { type: "string", enum: ["low", "high"] } },
				required: ["label", "id", "rating"],
			},
		};
		const sent: unknown[] = [];
		page.siteAnswers((method, params) => {
			if (method === RATE_RECORD.method) sent.push(params);
			const vertices = [{ "@type": NOTE, id: "note-1", title: "Shopping list", generatedAtTime: "2026-11-06T00:00:00Z" }];
			return rpcAnswer(method === GRAPH_QUERY.method ? { vertices, edges: [], total: 1, saturated: false } : {}, 200);
		});
		declareRegistry(stepsShown([RATE_RECORD, GRAPH_QUERY], {}, concerns));
		/** The caller of the step with every input but one stated by `params`, which it fills in place. */
		const inPlace = async (params: Record<string, string>): Promise<ShuStepCaller> => {
			const caller = document.createElement(SHU_TAG.STEP_CALLER) as ShuStepCaller;
			for (const [name, value] of Object.entries({ step: RATE_RECORD.method, inline: "", verb: "rate", params: JSON.stringify(params) })) caller.setAttribute(name, value);
			document.body.appendChild(caller);
			await nextTask();
			await caller.updateComplete;
			return caller;
		};
		const rated = await inPlace({ label: NOTE, rating: "high" });
		expect(named(rated, "id"), "an input filled in place states its parameter's name").toEqual(["id", null]);
		await vi.waitFor(() => expect(control<ShuCombobox>(rated, "id").options.map(({ label }) => label)).toEqual(["Shopping list"]));
		await pickRecord(rated, "id", "Shopping list");
		await submitted(rated);
		const rating = await inPlace({ label: NOTE, id: "note-1" });
		await choose(rating, control<HTMLSelectElement>(rating, "rating"), "low");
		await submitted(rating);
		expect(sent).toEqual([
			{ label: NOTE, id: "note-1", rating: "high" },
			{ label: NOTE, id: "note-1", rating: "low" },
		]);
	});

	it("suggests the records that a waypoint's input names, as the store finds them for what a reader types, and takes an id that no record has", async () => {
		const concerns = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition(NOTE, { properties: { title: LinkRelations.NAME.rel } })], resolveOrigin), []);
		const ENSURE: TStepSpec = { ...stepNames("WayfareStepper", "ensure"), method: WAYPOINT_ENSURE_METHOD, pattern: "ensure {outcome}", paramDomains: { outcome: "statement" } };
		const sent: unknown[] = [];
		page.siteAnswers((method, params) => {
			if (method === WAYPOINT_ENSURE_METHOD) sent.push(params);
			const held = [
				{ "@type": NOTE, id: "trip", title: "Summer trip" },
				{ "@type": NOTE, id: "taxes", title: "Taxes" },
			];
			return rpcAnswer(method === GRAPH_QUERY.method ? { vertices: held, edges: [], total: held.length, saturated: false } : {}, 200);
		});
		declareRegistry(stepsShown([ENSURE, GRAPH_QUERY], {}, concerns));
		const caller = document.createElement(SHU_TAG.STEP_CALLER) as ShuStepCaller;
		const TAG = "tag {id} as {concept}";
		for (const [name, value] of Object.entries({ step: ENSURE.method, inline: "", verb: "tag", params: JSON.stringify(waypointParams(TAG, { id: "m1" })) }))
			caller.setAttribute(name, value);
		caller.fills = { input: "concept", inputType: NOTE };
		document.body.appendChild(caller);
		const input = await vi.waitFor(() => control<HTMLInputElement>(caller, "concept"));
		await vi.waitFor(() =>
			expect([...(input.list?.options ?? [])].map(({ value, label }) => [value, label])).toEqual([
				["trip", "Summer trip"],
				["taxes", "Taxes"],
			]),
		);
		await stateInline(document.body, "a new one");
		await vi.waitFor(() => expect(sent).toEqual([waypointParams(TAG, { id: "m1", concept: "a new one" })]));
	});

	it("offers the records of the type chosen last where the read of the type chosen before ends after it", async () => {
		const OTHER = "Memo";
		const typed = (label: string) => persistedTypeDefinition(label, { properties: { title: LinkRelations.NAME.rel } });
		const concerns = buildConcernCatalog(mapDefinitionsToDomains([typed(NOTE), typed(OTHER)], resolveOrigin), []);
		const answers = new Map<string, () => void>();
		page.siteAnswers(async (_method, params) => {
			const { label } = params.query as { label: string };
			await new Promise<void>((resolve) => answers.set(label, resolve));
			return rpcAnswer({ vertices: [{ "@type": label, id: `${label}-1`, title: label, generatedAtTime: "2026-11-06T00:00:00Z" }], edges: [], total: 1, saturated: false }, 200);
		});
		declareRegistry(stepsShown([INDIVIDUAL_IS_A, GRAPH_QUERY], {}, concerns));
		const caller = document.createElement(SHU_TAG.STEP_CALLER) as ShuStepCaller;
		caller.setAttribute("step", INDIVIDUAL_IS_A.method);
		document.body.appendChild(caller);
		const choose = async (label: string) => {
			const select = await vi.waitFor(() => {
				const found = caller.shadowRoot?.querySelector<HTMLSelectElement>('select[name="address.persistedAs"]');
				if (!found) throw new Error("the address's type isn't offered yet");
				return found;
			});
			select.value = label;
			select.dispatchEvent(new Event("change"));
			await vi.waitFor(() => expect(answers.has(label)).toBe(true));
		};
		const offered = () => (caller.shadowRoot?.querySelector(SHU_TAG.COMBOBOX) as (HTMLElement & { options: { value: string }[] }) | null)?.options.map(({ value }) => value);
		await choose(NOTE);
		await choose(OTHER);
		answers.get(OTHER)?.();
		await vi.waitFor(() => expect(offered()).toEqual([`${OTHER}-1`]));
		answers.get(NOTE)?.();
		await nextTask();
		await caller.updateComplete;
		expect(offered()).toEqual([`${OTHER}-1`]);
	});

	/** A type of post: its rating is chosen, its author a person, its days listed, and it relates to any record, and to people and groups. */
	const [POST, PERSON, GROUP] = ["Post", "Person", "Group"];
	const POST_CONCERNS = buildConcernCatalog(
		mapDefinitionsToDomains(
			[
				persistedTypeDefinition(PERSON),
				persistedTypeDefinition(GROUP),
				persistedTypeDefinition(POST, {
					properties: Object.fromEntries(["rating", "days", "pinned", "extra"].map((field) => [field, LinkRelations.NAME.rel])),
					fields: { rating: z.enum(["low", "high"]), days: z.array(z.enum(["Monday", "Tuesday"])).optional(), pinned: z.boolean().optional(), extra: z.unknown().optional() },
					edges: {
						actor: { rel: LinkRelations.AS_ACTOR.rel, range: [PERSON, GROUP], functional: true, label: "Posted by", maker: MAKER.source },
						cites: { rel: LinkRelations.IS_RELATED_TO.rel, range: PERSON },
					},
				}),
			],
			resolveOrigin,
		),
		[],
	);
	/** The create step's form for a post, and the data of each create it sends. */
	async function aPostForm(data: Record<string, unknown> = {}): Promise<{ caller: ShuStepCaller; sent: unknown[] }> {
		const sent: unknown[] = [];
		page.siteAnswers((method, params) => {
			if (method === CREATE_TYPED.method) sent.push(params.data);
			return rpcAnswer({}, 200);
		});
		return { caller: await aCaller(CREATE_TYPED, {}, POST_CONCERNS, { label: POST, data: JSON.stringify(data) }), sent };
	}
	const relations = (caller: ShuStepCaller): HTMLSelectElement | null | undefined =>
		caller.shadowRoot?.querySelector<HTMLSelectElement>(`select[aria-label="${ADD_RELATION_LABEL}"]`);
	const optionsIn = (select: HTMLSelectElement | null | undefined): string[] => [...(select?.options ?? [])].map(({ value }) => value);

	it("sends each field of the data it starts with, those it doesn't ask for included", async () => {
		const given = { id: "p1", rating: "low", generatedAtTime: "2026-01-02T00:00:00.000Z", embeds: { "@type": GROUP, id: "g1" } };
		const { caller, sent } = await aPostForm(given);
		await submitted(caller);
		expect(sent).toEqual([given]);
	});

	it("offers the values a field's schema lists as a choice, a boolean's two, and a row of choices for a list, and takes a field of any value as JSON", async () => {
		const { caller, sent } = await aPostForm({ id: "p1" });
		expect(optionsIn(control(caller, "data.rating"))).toEqual(["", "low", "high"]);
		expect(optionsIn(control(caller, "data.pinned"))).toEqual(["", "true", "false"]);
		await choose(caller, control(caller, "data.rating"), "high");
		await choose(caller, control(caller, "data.pinned"), "false");
		await choose(caller, control(caller, "data.days.0"), "Tuesday");
		expect(control<HTMLInputElement>(caller, "data.extra").placeholder).toBe("extra?: JSON");
		control<HTMLInputElement>(caller, "data.extra").value = '{"a":1}';
		await submitted(caller);
		expect(sent).toEqual([{ id: "p1", rating: "high", pinned: false, days: ["Tuesday"], extra: { a: 1 } }]);
	});

	it("offers the relations a type declares, and states each a reader adds as a reference to the record picked, of the type chosen where it reaches several", async () => {
		const { caller, sent } = await aPostForm({ id: "p1", rating: "low" });
		const select = relations(caller);
		if (!select) throw new Error("the form offers no relation");
		expect(optionsIn(select)).toEqual(["", "actor", "cites"]);
		expect([...select.options].map(({ textContent }) => textContent)).toEqual([ADD_RELATION_LABEL, "Posted by", "cites"]);
		await choose(caller, select, "actor");
		expect(optionsIn(control(caller, "data.actor.0.@type"))).toEqual(["", PERSON, GROUP]);
		await choose(caller, control(caller, "data.actor.0.@type"), GROUP);
		await pickRecord(caller, "data.actor.0.@id", "g1");
		expect(optionsIn(relations(caller)), "a relation the form states isn't offered again").toEqual(["", "cites"]);
		await submitted(caller);
		expect(sent).toEqual([{ id: "p1", rating: "low", actor: [referenceTo(GROUP, "g1")] }]);
	});

	it("starts a record's relations with the references its data states, takes one of a functional relation, and more of another", async () => {
		const { caller, sent } = await aPostForm({ id: "p1", rating: "low", actor: referenceTo(PERSON, "ann"), cites: [referenceTo(PERSON, "bo")] });
		const adds = (path: string) => caller.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["step-row"](`create-typed-0-data-${path}`)));
		expect([adds("actor") === null, adds("cites") === null], "the control that adds a row").toEqual([true, false]);
		(adds("cites") as HTMLButtonElement).click();
		await caller.updateComplete;
		await pickRecord(caller, "data.cites.1.@id", "cy");
		await submitted(caller);
		expect(sent).toEqual([{ id: "p1", rating: "low", actor: [referenceTo(PERSON, "ann")], cites: [referenceTo(PERSON, "bo"), referenceTo(PERSON, "cy")] }]);
	});

	it("empties the record picked where a reader chooses another type, whose record it isn't", async () => {
		const { caller } = await aPostForm({ id: "p1", rating: "low", actor: referenceTo(PERSON, "ann") });
		expect(control<ShuCombobox>(caller, "data.actor.0.@id").entered).toBe("ann");
		await choose(caller, control(caller, "data.actor.0.@type"), GROUP);
		expect(control<ShuCombobox>(caller, "data.actor.0.@id").entered).toBe("");
	});

	it("refuses a relation added without its record at the input that lacks it, without a call", async () => {
		const { caller, sent } = await aPostForm({ id: "p1", rating: "low" });
		await choose(caller, relations(caller) as HTMLSelectElement, "actor");
		await choose(caller, control(caller, "data.actor.0.@type"), GROUP);
		await submitted(caller);
		expect(sent).toEqual([]);
		const error = caller.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["field-error"]("create-typed-0-data-actor-0-@id")));
		expect(error?.textContent).toBe(FIELD_REQUIRED);
	});

	it("states what a form left empty lacks at the inputs that must be filled, and at no input that may be left out", async () => {
		const { caller, sent } = await aPostForm();
		await submitted(caller);
		expect(sent).toEqual([]);
		const errors = [...(caller.shadowRoot?.querySelectorAll(concernSelector({ concern: SHU_CONCERNS["field-error"] })) ?? [])];
		expect(errors.map((error) => [error.getAttribute(CONCERN_ATTRIBUTE.key), error.textContent])).toEqual(
			["rating"].map((field) => [`create-typed-0-data-${field}`, FIELD_REQUIRED]),
		);
	});

	it("marks the type of a relation whose record is stated by its id alone, and not its id", async () => {
		const { caller, sent } = await aPostForm({ id: "p1", rating: "low" });
		await choose(caller, relations(caller) as HTMLSelectElement, "actor");
		await pickRecord(caller, "data.actor.0.@id", "g1");
		await submitted(caller);
		expect(sent).toEqual([]);
		const marked = (field: string) => caller.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["field-error"](`create-typed-0-data-actor-0-${field}`)))?.textContent;
		expect([marked("@type"), marked("@id")]).toEqual([FIELD_REQUIRED, undefined]);
	});

	it("takes a number, true or a structure typed into a field of any value as that value, and other text as text, and states which it took", async () => {
		const { caller, sent } = await aPostForm({ id: "p1", rating: "low" });
		const taken = () => caller.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["value-type"]("create-typed-0-data-extra")))?.textContent;
		const entered: [string, unknown, string][] = [
			["42", 42, "number"],
			["true", true, "boolean"],
			['"42"', "42", "string"],
			["12 eggs", "12 eggs", "string"],
			["[1]", [1], "array"],
		];
		for (const [text, value, type] of entered) {
			const input = control<HTMLInputElement>(caller, "data.extra");
			input.value = text;
			input.dispatchEvent(new Event("input"));
			await caller.updateComplete;
			expect(taken(), text).toBe(type);
			await submitted(caller);
			expect((sent.at(-1) as { extra: unknown }).extra, text).toEqual(value);
		}
	});

	it("keeps each row's value as a row before it is removed, though a reader changed the row removed", async () => {
		const { caller } = await aPostForm({ id: "p1", rating: "low", cites: [referenceTo(PERSON, "ann"), referenceTo(PERSON, "ann")] });
		await pickRecord(caller, "data.cites.0.@id", "bo");
		caller.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["step-row"]("create-typed-0-data-cites-0")))?.click();
		await caller.updateComplete;
		expect(control<ShuCombobox>(caller, "data.cites.0.@id").entered).toBe("ann");
	});

	it("marks the input of a record's field where the step refuses the field by its own name", async () => {
		const { caller } = await aPostForm({ id: "p1", rating: "low" });
		page.siteAnswers(() => rpcAnswer({ error: "the rating is refused", remedy: { do: REMEDY.edit, field: "rating" }, verdict: VERDICT.refuted }, 422));
		await submitted(caller);
		expect(["data.rating", "data.id"].map((name) => control(caller, name).getAttribute("aria-invalid"))).toEqual(["true", "false"]);
	});

	it("carries its number among its step's callers in its inputs' page targets, joined with `-` so a variable doesn't read them as paths", async () => {
		const caller = await aCaller(ISSUER, { "call-index": "1" });
		for (const key of ["create-issuer-1-issuer-did", "create-issuer-1-issuer-name"])
			expect(caller.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["step-input"](key))), key).not.toBeNull();
	});

	it("refuses a value that doesn't parse as its parameter's type, without a call", async () => {
		let calls = 0;
		page.siteAnswers(() => {
			calls++;
			return rpcAnswer({}, 200);
		});
		const caller = await aCaller({
			...stepNames("Test", "take"),
			pattern: "take {payload}",
			paramDomains: { payload: "string" },
			inputSchema: { type: "object", properties: { payload: { type: "object" } }, required: ["payload"] },
		});
		await called(caller, { payload: "aaaa" });
		expect(refusalsIn(caller)).toMatchObject([{ error: expect.stringContaining(invalidInput("")) }]);
		expect(calls, "the step isn't called").toBe(0);
		expect(caller.executed).toBe(true);
	});

	it("states a field's error as the field-error target, keyed as the field's input is", async () => {
		const caller = await aCaller({
			...stepNames("Test", "name"),
			pattern: "name {who}",
			paramDomains: { who: "string" },
			inputSchema: { type: "object", properties: { who: { type: "string", minLength: 2 } }, required: ["who"] },
		});
		await called(caller, { who: "a" });
		const input = caller.shadowRoot?.querySelector(concernSelector({ concern: SHU_CONCERNS["step-input"] }));
		const fieldError = caller.shadowRoot?.querySelector(concernSelector({ concern: SHU_CONCERNS["field-error"] }));
		expect([fieldError?.getAttribute(CONCERN_ATTRIBUTE.key), fieldError?.textContent]).toEqual([input?.getAttribute(CONCERN_ATTRIBUTE.key), expect.stringMatching(/.+/)]);
	});

	it("shows a fixed statement that holds placeholders as its sentence, and calls the statement with each placeholder's term", async () => {
		const sent: unknown[] = [];
		page.siteAnswers((method, params) => {
			if (method === ENSURE.method) sent.push(params);
			return rpcAnswer({}, 200);
		});
		const caller = await aCaller(ENSURE, { params: JSON.stringify({ outcome: "greet {name} on {day: weekday}" }) });
		for (const key of ["ensure-0-outcome-name", "ensure-0-outcome-day"])
			expect(caller.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["step-input"](key))), key).not.toBeNull();
		await called(caller, { "outcome.name": "Ada" });
		expect(refusalsIn(caller), "a placeholder left empty").toMatchObject([{ error: unfilledSaid(["outcome.day"]) }]);
		expect(sent, "the step isn't called").toEqual([]);
		await called(caller, { "outcome.name": "Ada", "outcome.day": "Monday" });
		expect(sent).toEqual([{ outcome: 'greet "Ada" on "Monday"' }]);
	});

	it("shows the site's refusal of a call, and stops showing that it calls", async () => {
		const REFUSED = 'OrderStepper-createOrder: "type" must include `PurchaseOrder`.';
		page.siteAnswers((method) =>
			method === stepMethodName("OrderStepper", "createOrder") ? rpcAnswer({ error: REFUSED, remedy: RELOAD.client, verdict: VERDICT.refuted }, 422) : rpcAnswer({}, 200),
		);
		const caller = await aCaller({
			...stepNames("OrderStepper", "createOrder"),
			pattern: "create order {order}",
			paramDomains: { order: "string" },
			inputSchema: { type: "object", properties: { order: { type: "object" } }, required: ["order"] },
		});
		await called(caller, { order: JSON.stringify({ type: ["bogus"] }) });
		expect(refusalsIn(caller)).toMatchObject([{ error: expect.stringContaining(REFUSED) }]);
		expect([caller.dataset.concernKey, caller.getAttribute(SHU_ATTR.CALL_OUTCOME)], "the form keeps its call's page target and states the refusal").toEqual([
			"create-order-0",
			CALL_OUTCOME.error,
		]);
		expect(caller.hasAttribute(SHU_ATTR.ARIA_BUSY), "and isn't busy once the call ends").toBe(false);
		expect(shown(caller), "the wait of the call").not.toContain(SHU_CONCERNS["step-loading"]);
	});

	it("renders a result's rows as one table whose columns are every row's fields, a field a row lacks an empty cell", async () => {
		page.siteAnswers(() => rpcAnswer({ goals: [{ goal: "issued", factIds: ["f1"] }, { goal: "revoked" }, { goal: "suspended", plans: 2 }] }, 200));
		const caller = await aCaller({
			...stepNames("GoalStepper", "showGoals"),
			pattern: "show goals",
			outputSchema: { type: "object", properties: { goals: { type: "array", items: { type: "object" } } } },
		});
		await called(caller, {});
		const table = caller.shadowRoot?.querySelector("table");
		expect([...(table?.querySelectorAll("th") ?? [])].map((th) => th.textContent)).toEqual(["goal", "factIds", "plans"]);
		expect([...(table?.querySelectorAll("tbody tr") ?? [])].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent))).toEqual([
			["issued", '["f1"]', ""],
			["revoked", "", ""],
			["suspended", "", "2"],
		]);
		expect([caller.dataset.concernKey, caller.getAttribute(SHU_ATTR.CALL_OUTCOME)], "the form keeps its call's page target and states the result").toEqual([
			"show-goals-0",
			CALL_OUTCOME.result,
		]);
		expect(caller.shadowRoot?.querySelector("button[type=submit]")?.getAttribute("aria-label"), "its run control is named for running it again").toContain(
			`${RERUN_LABEL} ${stepMethodName("GoalStepper", "showGoals")}`,
		);
	});

	it("shows a refusal of a response too large to serialize, rather than calling without end", async () => {
		page.siteAnswers(() => rpcAnswer(responseTooLarge("GraphStepper-graphQuery", "Invalid string length"), 413));
		const caller = await aCaller({
			...stepNames("GraphStepper", "graphQuery"),
			pattern: "graph query {query}",
			paramDomains: { query: "string" },
			inputSchema: { type: "object", properties: { query: { type: "object" } }, required: ["query"] },
		});
		await called(caller, { query: JSON.stringify({ all: true }) });
		expect(refusalsIn(caller)).toMatchObject([{ error: expect.stringContaining("too large to serialize") }]);
		expect(shown(caller), "the wait of the call").not.toContain(SHU_CONCERNS["step-loading"]);
	});

	it("shows a claim's sentence, and each symbolic form of what it checks carries the sentence as its accessible description", async () => {
		const caller = await aCaller(ISSUER);
		caller.entailment = { task: REASONING_TASK.feature, sentence: "c allows within r", entails: "chain ⊨ allowsWithin(c, r)", dl: "∀c: Capability. chain ⊨ allowsWithin(c, r)" };
		await caller.updateComplete;
		const lines = [...(caller.shadowRoot?.querySelectorAll(`${concernSelector(pageConcern("step-entailment"))} > div`) ?? [])];
		expect(lines.map((line) => [line.textContent, line.getAttribute("aria-description")])).toEqual([
			[REASONING_TASK.feature, null],
			["c allows within r", null],
			["chain ⊨ allowsWithin(c, r)", "c allows within r"],
			["∀c: Capability. chain ⊨ allowsWithin(c, r)", "c allows within r"],
		]);
	});

	it("shows the first items the preview its domain declares reads for the term an input holds, read through the bounded combinator", async () => {
		const MEMBERS: TStepSpec = {
			...stepNames("LogicStepper", "individualsOf"),
			pattern: "individuals of {expression: class-expression}",
			readsRecordsAt: Access.unrestricted,
			contract: { read: true },
			paramDomains: { expression: "class-expression" },
			inputSchema: { type: "object", properties: { expression: { type: "string" } }, required: ["expression"] },
			outputSchema: { type: "object", properties: { members: { type: "array", items: { type: "object" } }, total: { type: "number" } } },
		};
		const SOME: TStepSpec = { ...MEMBERS, method: stepMethodName("LogicStepper", "someOf"), stepName: "someOf", pattern: "some {expression: class-expression}" };
		const sent: unknown[] = [];
		page.siteAnswers((method, params) => {
			if (method === LIMITED_TO_METHOD) sent.push(params);
			return rpcAnswer({ members: [{ persistedAs: "SeqPath", id: "step-1" }], total: 1 }, 200);
		});
		declareRegistry(stepsShown([SOME, MEMBERS], { "class-expression": { ui: { preview: { method: StepMethodSchema.parse(MEMBERS.method), param: "expression" } } } }));
		const caller = document.createElement(SHU_TAG.STEP_CALLER) as ShuStepCaller;
		caller.setAttribute("step", SOME.method);
		caller.values = { expression: "SeqPath" };
		document.body.appendChild(caller);
		const preview = targetSelector(SHU_TARGETS["step-preview"]("some-of-0-expression"));
		await expect.poll(async () => (await caller.updateComplete, caller.shadowRoot?.querySelector(preview)?.textContent ?? "")).toContain("step-1");
		expect(sent, "the read is bounded").toEqual([{ count: PREVIEW_BOUND, statement: { method: MEMBERS.method, params: { expression: "SeqPath" } } }]);
	});

	it("takes a list of texts one item a line, starting with the items of the JSON list it is given", async () => {
		const SAVE: TStepSpec = {
			...stepNames("WayfareStepper", "saveDeclaration"),
			pattern: "save declaration {statements: statement-lines}",
			paramDomains: { statements: "statement-lines" },
			inputSchema: { type: "object", properties: { statements: { type: "array", items: { type: "string" } } }, required: ["statements"] },
		};
		const sent: unknown[] = [];
		page.siteAnswers((method, params) => {
			if (method === SAVE.method) sent.push(params);
			return rpcAnswer({}, 200);
		});
		const caller = await aCaller(SAVE, {}, undefined, { statements: JSON.stringify(['given knocks as "2"', "waypoint Knock twice"]) });
		const lines = caller.shadowRoot?.querySelector<HTMLTextAreaElement>('textarea[name="statements"]');
		expect(lines?.value).toBe(`given knocks as "2"\nwaypoint Knock twice`);
		await called(caller, { statements: `given knocks as "3"\n\nwaypoint Knock thrice\n` });
		expect(sent, "each line that holds text is an item").toEqual([{ statements: ['given knocks as "3"', "waypoint Knock thrice"] }]);
	});

	it("presents the products of a step that declares no output schema by their domain: the summary as its heading, the verdict as a badge, and the structures behind a disclosure", async () => {
		const record = { persistedAs: "SeqPath", id: "1796755576543-1.51.-1.49" };
		page.siteAnswers(() =>
			rpcAnswer(
				{
					total: 1,
					saturated: false,
					annotations: [{ id: "a" }],
					_type: "annotations",
					_summary: "Annotations",
					_description: "The annotations anchored in a record",
					_seqPath: [51, -1, 49],
					_record: record,
				},
				200,
			),
		);
		const caller = await aCaller(ENSURE);
		await called(caller, { outcome: "statement" });
		const root = caller.shadowRoot;
		const concern = (name: keyof typeof SHU_CONCERNS) => root?.querySelector(concernSelector(pageConcern(name, "ensure-0")));
		expect(root?.querySelector(".products-heading")?.textContent).toBe("Annotations");
		expect(concern("step-verdict")?.className, "the verdict of a call that returned").toContain("badge");
		expect(concern("step-verdict")?.closest(".state-badge")?.classList.contains(`badge-${VERDICT.proved}`)).toBe(true);
		expect([...(root?.querySelectorAll("dt") ?? [])].map((dt) => dt.textContent)).toEqual(["total", "saturated"]);
		expect(concern("step-details")?.textContent, "the structures are in the disclosure").toContain("annotations");
		expect(root?.textContent).not.toContain("_seqPath");
		expect(
			[...(root?.querySelectorAll(SHU_TAG.REF) ?? [])].map((ref) => ref.getAttribute("linkTarget")),
			"the step's record is a link",
		).toContain(JSON.stringify(record));
	});

	it("takes a statement as text, though its domain's schema is the structure its line parses to, and calls with the text as written", async () => {
		const STATEMENT = 'The label "Note" is valid, and "x" holds';
		const APPLY: TStepSpec = {
			...stepNames("WayfareStepper", "ensure"),
			pattern: "ensure {outcome: statement}",
			paramDomains: { outcome: "statement" },
			inputSchema: {
				type: "object",
				properties: { outcome: { type: "array", items: { type: "object", properties: { source: { type: "object", properties: { path: { type: "string" } } } } } } },
				required: ["outcome"],
			},
		};
		const sent: unknown[] = [];
		page.siteAnswers((method, params) => {
			if (method === APPLY.method) sent.push(params);
			return rpcAnswer({}, 200);
		});
		const caller = await aCaller(APPLY, {}, undefined, { outcome: STATEMENT });
		expect(caller.shadowRoot?.querySelector<HTMLInputElement>('input[name="outcome"]')?.value).toBe(STATEMENT);
		await called(caller, { outcome: STATEMENT });
		expect(sent).toEqual([{ outcome: STATEMENT }]);
	});

	it("generates the inputs of a list of objects and a record from the schema, adds and removes rows, and calls with the structures they hold", async () => {
		const ISSUE: TStepSpec = {
			...stepNames("IssueStepper", "issue"),
			pattern: "issue {claims} for {subject}",
			paramDomains: { claims: "claims", subject: "subject" },
			inputSchema: {
				type: "object",
				properties: {
					claims: { type: "array", items: { type: "object", properties: { name: { type: "string" }, weight: { type: "number" } }, required: ["name"] } },
					subject: { type: "object", properties: {}, additionalProperties: { type: "string" } },
				},
				required: ["claims", "subject"],
			},
		};
		const sent: unknown[] = [];
		page.siteAnswers((method, params) => {
			if (method === ISSUE.method) sent.push(params);
			return rpcAnswer({}, 200);
		});
		const caller = await aCaller(ISSUE, {}, undefined, { claims: '[{"name":"first"}]', subject: '{"sector":"unlicensed"}' });
		const input = (name: string) => caller.shadowRoot?.querySelector<HTMLInputElement>(`input[name="${name}"]`);
		expect(
			["claims.0.name", "subject.0.name", "subject.0.value"].map((name) => named(caller, name)[0]),
			"each input of a row states its name",
		).toEqual(["name", "name", "value"]);
		expect([input("claims.0.name")?.value, input("subject.0.name")?.value, input("subject.0.value")?.value], "the inputs start with the structures given").toEqual([
			"first",
			"sector",
			"unlicensed",
		]);
		const press = async (label: string, at = 0) => {
			caller.shadowRoot?.querySelectorAll<HTMLButtonElement>(`button[aria-label="${label}"]`)[at]?.click();
			await caller.updateComplete;
		};
		await press(ADD_ROW_LABEL);
		expect([input("claims.1.name") === null, input("claims.0.name")?.value], "a row is added and the first keeps its value").toEqual([false, "first"]);
		input("claims.1.name")?.setAttribute("value", "second");
		await press(REMOVE_ROW_LABEL);
		expect([input("claims.1.name"), input("claims.0.name")], "the first row is removed").toEqual([null, expect.anything()]);
		await called(caller, { "claims.0.name": "second", "claims.0.weight": "2", "subject.0.name": "sector", "subject.0.value": "licensed" });
		expect(sent).toEqual([{ claims: [{ name: "second", weight: 2 }], subject: { sector: "licensed" } }]);
	});

	it("marks and focuses the input a refusal's edit remedy names, beside the refusal's cause", async () => {
		const DECLARE: TStepSpec = {
			...stepNames("VariablesStepper", "declareType"),
			pattern: "declare type {domain} by {spec}",
			paramDomains: { domain: "string", spec: "string" },
			inputSchema: { type: "object", properties: { domain: { type: "string" }, spec: { type: "string" } }, required: ["domain", "spec"] },
		};
		const refused = { cause: REFUSAL_CAUSE.invalid, field: "spec", issue: "unparsed" };
		page.siteAnswers(() => rpcAnswer({ error: "the declaration doesn't parse", refused, remedy: { do: REMEDY.edit, field: "spec" }, verdict: VERDICT.refuted }, 422));
		const caller = await aCaller(DECLARE);
		await called(caller, { domain: "Colour", spec: "with" });
		const spec = caller.shadowRoot?.querySelector<HTMLInputElement>('input[name="spec"]');
		expect([spec?.getAttribute("aria-invalid"), caller.shadowRoot?.activeElement === spec], "the input the remedy names").toEqual(["true", true]);
		expect(caller.shadowRoot?.querySelector('input[name="domain"]')?.getAttribute("aria-invalid"), "another input").toBe("false");
		expect(refusalsIn(caller)).toMatchObject([{ refused, remedy: { do: REMEDY.edit, field: "spec" } }]);
	});

	it("draws a declared step the page may not call as the refusal of the action it lacks, with the request of that action as its remedy", async () => {
		declareRegistry(stepsShown([{ ...stepNames("Lists", "open"), pattern: "open {list}", paramDomains: { list: "string" } }]));
		pageLacksStep(OPEN);
		const caller = document.createElement(SHU_TAG.STEP_CALLER) as ShuStepCaller;
		caller.setAttribute("step", OPEN);
		document.body.appendChild(caller);
		await nextTask();
		await caller.updateComplete;
		const action = requiredActionOf(OPEN);
		expect(refusalsIn(caller)).toMatchObject([{ refused: { cause: REFUSAL_CAUSE.lacksAction, action }, remedy: requestRemedy(action ?? "") }]);
	});

	it("refuses to draw a step that actuality doesn't declare", async () => {
		declareRegistry(stepsShown([]));
		const caller = document.createElement(SHU_TAG.STEP_CALLER) as ShuStepCaller;
		caller.setAttribute("step", STEP);
		document.body.appendChild(caller);
		await nextTask();
		await caller.updateComplete;
		expect(refusalsIn(caller)).toMatchObject([{ error: undeclaredStepRefusal(STEP) }]);
	});

	describe("a picker of more records of a type than it offers", () => {
		/** The records of the type, more than a picker offers at first, whose titles state their place. */
		const RECORDS = Array.from({ length: 150 }, (_, at) => ({ "@type": NOTE, id: `note-${at + 1}`, title: `Note number ${at + 1}`, generatedAtTime: "2026-11-06T00:00:00Z" }));
		const CHOSEN = itemAt(RECORDS, 119);
		const RATE_NOTE: TStepSpec = {
			...stepNames("NoteStepper", "rateNote"),
			pattern: "rate note {id: record-id} of {label: persisted-type}",
			paramDomains: { label: DOMAIN_PERSISTED_TYPE, id: DOMAIN_RECORD_ID },
			recordIds: { id: "label" },
			inputSchema: { type: "object", properties: { label: { type: "string" }, id: { type: "string" } }, required: ["label", "id"] },
		};
		/** What the site's store holds, which a test adds to, and whether it refuses a search. */
		let held: typeof RECORDS;
		let refusing: boolean;
		let sent: unknown[];
		/** The words of each search the site is sent. */
		let searches: string[];
		/** The access level of each read the site is sent. */
		let levels: unknown[];

		beforeEach(() => {
			held = [...RECORDS];
			refusing = false;
			sent = [];
			searches = [];
			levels = [];
			const concerns = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition(NOTE, { properties: { title: LinkRelations.NAME.rel } })], resolveOrigin), []);
			page.siteAnswers((method, params) => {
				if (method === RATE_NOTE.method) sent.push(params);
				if (method !== GRAPH_QUERY.method) return rpcAnswer({}, 200);
				const { textQuery, idPrefix, bound, accessLevel } = params.query as { textQuery?: string; idPrefix?: string; bound: { limit: number }; accessLevel: string };
				levels.push(accessLevel);
				if (textQuery !== undefined) searches.push(textQuery);
				if (refusing && textQuery !== undefined) return rpcAnswer({ error: "the store is closed", remedy: RELOAD.client, verdict: VERDICT.refuted }, 422);
				const matching = held.filter((record) =>
					textQuery === undefined ? idPrefix === undefined || record.id.startsWith(idPrefix) : record.title.toLowerCase().includes(textQuery.toLowerCase()),
				);
				return rpcAnswer({ vertices: matching.slice(0, bound.limit), edges: [], total: matching.length, saturated: false }, 200);
			});
			declareRegistry(stepsShown([RATE_NOTE, GRAPH_QUERY], {}, concerns));
		});

		/** A caller of the step with its picker's list open, once the picker holds the first records. */
		async function picking(offered = 100, searched: string[] = []): Promise<{ caller: ShuStepCaller; combo: ShuCombobox }> {
			const caller = document.createElement(SHU_TAG.STEP_CALLER) as ShuStepCaller;
			for (const [name, value] of Object.entries({ step: RATE_NOTE.method, inline: "", verb: "rate", params: JSON.stringify({ label: NOTE }) })) caller.setAttribute(name, value);
			document.body.appendChild(caller);
			await vi.waitFor(() => expect(control<ShuCombobox>(caller, "id").options.length).toBe(offered));
			searches = searched;
			const combo = control<ShuCombobox>(caller, "id");
			combo.shadowRoot?.querySelector<HTMLInputElement>(".combo-input")?.dispatchEvent(new Event("focus"));
			await combo.updateComplete;
			return { caller, combo };
		}
		const titles = (combo: ShuCombobox): string[] => combo.options.map(({ label }) => label);
		const stated = (combo: ShuCombobox): string => combo.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["combobox-more"]))?.textContent ?? "";

		it("states how many records there are, offers the record a reader types the title of, and calls with it", async () => {
			const { caller, combo } = await picking();
			expect(stated(combo)).toBe(moreRecordsSaid(100, 150));
			expect(titles(combo)).not.toContain(CHOSEN.title);
			combo.enter(CHOSEN.title);
			await vi.waitFor(() => expect(titles(combo)).toEqual([CHOSEN.title]));
			await pickRecord(caller, "id", CHOSEN.title);
			await submitted(caller);
			expect(sent).toEqual([{ label: NOTE, id: CHOSEN.id }]);
		});

		it("holds the record whose title a reader typed and left before the search ended, once the search finds it", async () => {
			const { caller, combo } = await picking();
			combo.enter(CHOSEN.title);
			combo.shadowRoot?.querySelector(".combo-input")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
			await vi.waitFor(() => expect(combo.value).toBe(CHOSEN.id));
			await submitted(caller);
			expect(sent).toEqual([{ label: NOTE, id: CHOSEN.id }]);
		});

		it("shows the refusal of a search, and keeps the records it offered", async () => {
			const { caller, combo } = await picking();
			refusing = true;
			combo.enter(CHOSEN.title);
			await vi.waitFor(() =>
				expect(
					refusalsIn(caller)
						.map(({ error }) => error)
						.join(),
				).toContain("the store is closed"),
			);
			expect(combo.options).toHaveLength(100);
		});

		it("searches the store only where the type holds more records than the picker offers", async () => {
			held = RECORDS.slice(0, 3);
			const searches: string[] = [];
			const { combo } = await picking(3, searches);
			vi.useFakeTimers();
			combo.enter("Note number 2");
			await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
			vi.useRealTimers();
			await combo.updateComplete;
			expect(combo.shadowRoot?.querySelectorAll("li[data-value]")).toHaveLength(2);
			expect(searches).toEqual([]);
		});

		it("searches at the page's access level, as it reads the first records, so a page set to unrestricted offers no other record", async () => {
			navigate({ access: Access.unrestricted }, { history: HISTORY.replace });
			const { combo } = await picking();
			combo.enter(CHOSEN.title);
			await vi.waitFor(() => expect(titles(combo)).toEqual([CHOSEN.title]));
			expect(new Set(levels)).toEqual(new Set([Access.unrestricted]));
		});

		it("reads the records of its search again as a record of the type is written", async () => {
			const { combo } = await picking();
			combo.enter(CHOSEN.title);
			await vi.waitFor(() => expect(titles(combo)).toEqual([CHOSEN.title]));
			held.push({ ...CHOSEN, id: "note-151" });
			page.emit(
				quadObservation("write", 1, [
					{ accessLevel: Access.confidential, subject: "note-151", predicate: "title", object: CHOSEN.title, namedGraph: NOTE, timestamp: 1 },
				]) as unknown as Parameters<typeof page.emit>[0],
			);
			await vi.waitFor(() => expect(combo.options.map(({ value }) => value)).toEqual([CHOSEN.id, "note-151"]));
		});
	});
});
