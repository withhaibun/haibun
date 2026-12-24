// @vitest-environment jsdom
/**
 * A step's form: an input for each field of a composite parameter, the fields of the type a record's data is of once the
 * type is chosen, page target keys that carry the caller's number, and a call's outcome. A value that doesn't parse refuses the
 * form's values without a call, a step the site refuses shows the site's refusal, and a result's rows read as one table.
 */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { ADD_ROW_LABEL, CALL_OUTCOME, REMOVE_ROW_LABEL, RERUN_LABEL, SHU_ATTR, SHU_TAG } from "../../domains/elements.js";
import { REASONING_TASK } from "@haibun/core/lib/records/domains/claim.js";
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { buildConcernCatalog, type TConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { deriveNamingDomains, mapDefinitionsToDomains, refDomainKey } from "@haibun/core/lib/domains/domains.js";
import { Access, LinkRelations, NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { noteDomainDefinition } from "@haibun/core/lib/domains/note-domain.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { DOMAIN_INDIVIDUAL_ADDRESS } from "@haibun/core/lib/domains/references.js";
import { rpcAnswer, HANDSHAKE_PATH } from "@haibun/core/lib/test/rpc-answer.js";
import { declareRegistry } from "../../test/catalog-fixture.js";
import { provideLayout } from "../../test/jsdom-layout.js";
import { persistedTypeDefinition, serveThePage, newPage, stepsShown } from "../../test/setup.js";
import { heldOwnRootActions, requiredActionOf } from "../controllers/registry-controller.js";
import { installCarriedEventStream, installServedConduit } from "../root.js";
import "./shu-step-caller.js";
import type { ShuStepCaller } from "./shu-step-caller.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { pageConcern, SHU_CONCERNS, SHU_TARGETS } from "../../domains/concern-targets.js";
import { CONCERN_ATTRIBUTE, concernSelector, targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { PREVIEW_BOUND } from "@haibun/core/lib/domains/domain-preview.js";
import { StepMethodSchema } from "@haibun/core/lib/steps/domains/step-method.js";
import { LIMITED_TO_METHOD } from "@haibun/core/lib/step-discovery.js";
import { REFUSAL_CAUSE, REMEDY } from "@haibun/core/lib/domains/refusal.js";
import { requestRemedy } from "@haibun/core/lib/rpc-wire.js";

/** A type a record of which the generic create writes. */
const NOTE = "Note";

type TStepSpec = Parameters<typeof stepsShown>[0][number];

const ISSUER: TStepSpec = {
	method: "IssueStepper-createIssuer",
	stepperName: "IssueStepper",
	stepName: "createIssuer",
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
	method: "GreetStepper-greet",
	stepperName: "GreetStepper",
	stepName: "greet",
	pattern: "greet {name}",
	paramDomains: { name: "string" },
	inputSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
};

/** A step that takes a statement. */
const ENSURE: TStepSpec = {
	method: "WayfareStepper-ensure",
	stepperName: "WayfareStepper",
	stepName: "ensure",
	pattern: "ensure {outcome: statement}",
	paramDomains: { outcome: "statement" },
	inputSchema: { type: "object", properties: { outcome: { type: "string" } }, required: ["outcome"] },
};

/** A step that takes an individual's address. */
const INDIVIDUAL_IS_A: TStepSpec = {
	method: "LogicStepper-individualIsA",
	stepperName: "LogicStepper",
	stepName: "individualIsA",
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
const GRAPH_QUERY: TStepSpec = {
	method: "GraphStepper-graphQuery",
	stepperName: "GraphStepper",
	stepName: "graphQuery",
	pattern: "graph query {query}",
	contract: { read: true },
	capability: readAction(Access.public),
};

/** Returns `answer(method, params)` for each call of a step, as the site's RPC does. */
function siteAnswering(answer: (method: string, params: unknown) => Response): () => void {
	const realFetch = globalThis.fetch;
	globalThis.fetch = (input: unknown, init?: RequestInit): Promise<Response> => {
		const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
		if (url.endsWith(HANDSHAKE_PATH)) return Promise.resolve(rpcAnswer({ seqPath: [0, -1, 1] }, 200));
		const method = url.slice(url.lastIndexOf("/rpc/") + "/rpc/".length);
		return Promise.resolve(answer(method, typeof init?.body === "string" ? JSON.parse(init.body).params : undefined));
	};
	return () => {
		globalThis.fetch = realFetch;
	};
}

/** A caller of `step`, once it has read the step's definition from the page's registry and drawn its form. */
async function aCaller(step: TStepSpec, attributes: Record<string, string> = {}, concerns?: TConcernCatalog, values: Record<string, string> = {}): Promise<ShuStepCaller> {
	declareRegistry(concerns === undefined ? stepsShown([step]) : stepsShown([step], {}, concerns));
	const caller = document.createElement("shu-step-caller") as ShuStepCaller;
	caller.setAttribute("step", step.method);
	for (const [name, value] of Object.entries(attributes)) caller.setAttribute(name, value);
	caller.values = values;
	document.body.appendChild(caller);
	await new Promise((resolve) => setTimeout(resolve, 0));
	await caller.updateComplete;
	return caller;
}

const shown = (caller: ShuStepCaller): string => caller.shadowRoot?.innerHTML ?? "";
const errorText = (caller: ShuStepCaller): string => {
	const refusal = caller.shadowRoot?.querySelector(SHU_TAG.REFUSAL);
	return refusal?.shadowRoot?.textContent ?? "";
};

/** Calls the step with `values`, and waits for the caller and its refusal to draw. */
async function called(caller: ShuStepCaller, values: Record<string, string>): Promise<void> {
	await caller.callStep(values);
	await caller.updateComplete;
	const refusal = caller.shadowRoot?.querySelector("shu-refusal") as (Element & { updateComplete: Promise<unknown> }) | null;
	if (refusal !== null) await refusal.updateComplete;
}

describe("shu-step-caller", () => {
	let restore: (() => void) | undefined;
	beforeAll(provideLayout);
	beforeEach(() => {
		newPage();
		document.body.innerHTML = "";
		// The conduit reads through the `fetch` each test replaces; the carried event stream stands in for the SSE source.
		installServedConduit("", requiredActionOf, heldOwnRootActions);
		serveThePage();
		installCarriedEventStream();
	});
	afterEach(() => restore?.());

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
		method: "StoreStepper-createTyped",
		stepperName: "StoreStepper",
		stepName: "createTyped",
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
			method: "NoteStepper-readNote",
			stepperName: "NoteStepper",
			stepName: "readNote",
			pattern: "read note {note}",
			paramDomains: { note: refDomainKey(NOTE.toLowerCase()) },
			inputSchema: { type: "object", properties: { note: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } }, required: ["note"] },
		};
		const caller = await aCaller(READ_NOTE, {}, buildConcernCatalog(domains, []), { note: "note-not-yet-stored" });
		const combo = caller.shadowRoot?.querySelector("shu-combobox") as (HTMLElement & { updateComplete: Promise<unknown> }) | null;
		if (!combo) throw new Error("the reference parameter doesn't render a picker");
		await combo.updateComplete;
		expect(combo.shadowRoot?.querySelector<HTMLInputElement>(".combo-input")?.value).toBe("note-not-yet-stored");
	});

	it("offers the records of the type an individual's address names by their titles, and calls with the picked record's address", async () => {
		const concerns = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition(NOTE, { properties: { title: LinkRelations.NAME.rel } })], resolveOrigin), []);
		const sent: unknown[] = [];
		restore = siteAnswering((method, params) => {
			if (method === GRAPH_QUERY.method)
				return rpcAnswer(
					{ vertices: [{ "@type": NOTE, id: "note-1", title: "Shopping list", generatedAtTime: "2026-11-06T00:00:00Z" }], edges: [], total: 1, saturated: false },
					200,
				);
			if (method === INDIVIDUAL_IS_A.method) sent.push(params);
			return rpcAnswer({}, 200);
		});
		declareRegistry(stepsShown([INDIVIDUAL_IS_A, GRAPH_QUERY], {}, concerns));
		const caller = document.createElement("shu-step-caller") as ShuStepCaller;
		caller.setAttribute("step", INDIVIDUAL_IS_A.method);
		document.body.appendChild(caller);
		await new Promise((resolve) => setTimeout(resolve, 0));
		await caller.updateComplete;
		const select = caller.shadowRoot?.querySelector<HTMLSelectElement>('select[name="address.persistedAs"]');
		if (!select) throw new Error("the address's type isn't offered as a choice");
		expect(
			[...select.options].map((option) => option.value),
			"the declared types are offered",
		).toContain(NOTE);
		select.value = NOTE;
		select.dispatchEvent(new Event("change"));
		await new Promise((resolve) => setTimeout(resolve, 0));
		await caller.updateComplete;
		const combo = caller.shadowRoot?.querySelector("shu-combobox") as (HTMLElement & { options: { value: string; label: string }[] }) | null;
		if (!combo) throw new Error("the address's id doesn't render a picker");
		expect([combo.getAttribute("concern"), combo.getAttribute("concern-key")]).toEqual([SHU_CONCERNS["step-input"], "individual-is-a-0-address-id"]);
		expect(
			combo.options.map(({ value, label }) => ({ value, label })),
			"a record shows by its title and holds its id",
		).toEqual([{ value: "note-1", label: "Shopping list" }]);
		combo.dispatchEvent(new CustomEvent("combo-change", { detail: { value: "note-1", label: "Shopping list" } }));
		const form = caller.shadowRoot?.querySelector<HTMLFormElement>("form");
		const expression = caller.shadowRoot?.querySelector<HTMLInputElement>('input[name="expression"]');
		if (!form || !expression) throw new Error("the claim's form doesn't render its expression");
		expression.value = NOTE;
		form.dispatchEvent(new Event("submit"));
		await new Promise((resolve) => setTimeout(resolve, 0));
		await caller.updateComplete;
		expect(sent).toEqual([{ address: { persistedAs: NOTE, id: "note-1" }, expression: NOTE }]);
	});

	it("offers the records of the type chosen last where the read of the type chosen before ends after it", async () => {
		const OTHER = "Memo";
		const typed = (label: string) => persistedTypeDefinition(label, { properties: { title: LinkRelations.NAME.rel } });
		const concerns = buildConcernCatalog(mapDefinitionsToDomains([typed(NOTE), typed(OTHER)], resolveOrigin), []);
		const answers = new Map<string, () => void>();
		const realFetch = globalThis.fetch;
		restore = () => {
			globalThis.fetch = realFetch;
		};
		globalThis.fetch = async (input: unknown, init?: RequestInit): Promise<Response> => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
			if (url.endsWith(HANDSHAKE_PATH)) return rpcAnswer({ seqPath: [0, -1, 1] }, 200);
			const { label } = JSON.parse(String(init?.body)).params.query as { label: string };
			await new Promise<void>((resolve) => answers.set(label, resolve));
			return rpcAnswer({ vertices: [{ "@type": label, id: `${label}-1`, title: label, generatedAtTime: "2026-11-06T00:00:00Z" }], edges: [], total: 1, saturated: false }, 200);
		};
		declareRegistry(stepsShown([INDIVIDUAL_IS_A, GRAPH_QUERY], {}, concerns));
		const caller = document.createElement("shu-step-caller") as ShuStepCaller;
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
		const offered = () => (caller.shadowRoot?.querySelector("shu-combobox") as (HTMLElement & { options: { value: string }[] }) | null)?.options.map(({ value }) => value);
		await choose(NOTE);
		await choose(OTHER);
		answers.get(OTHER)?.();
		await vi.waitFor(() => expect(offered()).toEqual([`${OTHER}-1`]));
		answers.get(NOTE)?.();
		await new Promise((resolve) => setTimeout(resolve, 0));
		await caller.updateComplete;
		expect(offered()).toEqual([`${OTHER}-1`]);
	});

	it("carries its number among its step's callers in its inputs' page targets, joined with `-` so a variable doesn't read them as paths", async () => {
		const caller = await aCaller(ISSUER, { "call-index": "1" });
		for (const key of ["create-issuer-1-issuer-did", "create-issuer-1-issuer-name"])
			expect(caller.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["step-input"](key))), key).not.toBeNull();
	});

	it("refuses a value that doesn't parse as its parameter's type, without a call", async () => {
		let calls = 0;
		restore = siteAnswering(() => {
			calls++;
			return rpcAnswer({}, 200);
		});
		const caller = await aCaller({
			method: "Test-take",
			stepperName: "Test",
			stepName: "take",
			pattern: "take {payload}",
			paramDomains: { payload: "string" },
			inputSchema: { type: "object", properties: { payload: { type: "object" } }, required: ["payload"] },
		});
		await called(caller, { payload: "aaaa" });
		expect(errorText(caller)).toMatch(/invalid input/i);
		expect(calls, "the step isn't called").toBe(0);
		expect(caller.executed).toBe(true);
	});

	it("states a field's error as the field-error target, keyed as the field's input is", async () => {
		const caller = await aCaller({
			method: "Test-name",
			stepperName: "Test",
			stepName: "name",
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
		restore = siteAnswering((method, params) => {
			if (method === ENSURE.method) sent.push(params);
			return rpcAnswer({}, 200);
		});
		const caller = await aCaller(ENSURE, { params: JSON.stringify({ outcome: "greet {name} on {day: weekday}" }) });
		for (const key of ["ensure-0-outcome-name", "ensure-0-outcome-day"])
			expect(caller.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["step-input"](key))), key).not.toBeNull();
		await called(caller, { "outcome.name": "Ada" });
		expect(errorText(caller), "a placeholder left empty").toMatch(/fill outcome\.day/);
		expect(sent, "the step isn't called").toEqual([]);
		await called(caller, { "outcome.name": "Ada", "outcome.day": "Monday" });
		expect(sent).toEqual([{ outcome: 'greet "Ada" on "Monday"' }]);
	});

	it("shows the site's refusal of a call, and stops showing that it calls", async () => {
		const REFUSED = 'OrderStepper-createOrder: "type" must include `PurchaseOrder`.';
		restore = siteAnswering((method) => (method === "OrderStepper-createOrder" ? rpcAnswer({ error: REFUSED, verdict: VERDICT.refuted }, 422) : rpcAnswer({}, 200)));
		const caller = await aCaller({
			method: "OrderStepper-createOrder",
			stepperName: "OrderStepper",
			stepName: "createOrder",
			pattern: "create order {order}",
			paramDomains: { order: "string" },
			inputSchema: { type: "object", properties: { order: { type: "object" } }, required: ["order"] },
		});
		await called(caller, { order: JSON.stringify({ type: ["bogus"] }) });
		expect(errorText(caller)).toContain('"type" must include');
		expect([caller.dataset.concernKey, caller.getAttribute(SHU_ATTR.CALL_OUTCOME)], "the form keeps its call's page target and states the refusal").toEqual([
			"create-order-0",
			CALL_OUTCOME.error,
		]);
		expect(caller.hasAttribute(SHU_ATTR.ARIA_BUSY), "and isn't busy once the call ends").toBe(false);
		expect(shown(caller)).not.toMatch(/class="loading"/);
	});

	it("shows a call that never reached the site with the control that calls the step again with the same values", async () => {
		const sent: unknown[] = [];
		restore = siteAnswering((method, params) => {
			if (method !== ENSURE.method) return rpcAnswer({}, 200);
			sent.push(params);
			if (sent.length === 1) throw new TypeError("Failed to fetch");
			return rpcAnswer({ held: true }, 200);
		});
		const caller = await aCaller(ENSURE);
		await called(caller, { outcome: "the mail is read" });
		expect(errorText(caller)).toContain("Failed to fetch");
		const refusal = caller.shadowRoot?.querySelector(SHU_TAG.REFUSAL);
		refusal?.shadowRoot?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS["refusal-remedy"]))?.click();
		await vi.waitFor(() => expect(caller.getAttribute(SHU_ATTR.CALL_OUTCOME)).toBe(CALL_OUTCOME.result));
		expect(sent).toEqual([{ outcome: "the mail is read" }, { outcome: "the mail is read" }]);
	});

	it("renders a result's rows as one table whose columns are every row's fields, a field a row lacks an empty cell", async () => {
		restore = siteAnswering(() => rpcAnswer({ goals: [{ goal: "issued", factIds: ["f1"] }, { goal: "revoked" }, { goal: "suspended", plans: 2 }] }, 200));
		const caller = await aCaller({
			method: "GoalStepper-showGoals",
			stepperName: "GoalStepper",
			stepName: "showGoals",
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
		expect(caller.shadowRoot?.querySelector("button[type=submit]")?.getAttribute("aria-label"), "its run control is named for running it again").toBe(RERUN_LABEL);
	});

	it("shows a refusal of a response too large to serialize, rather than calling without end", async () => {
		restore = siteAnswering(() =>
			rpcAnswer(
				{ ok: false, error: "GraphStepper-graphQuery: response too large to serialize (Invalid string length). Narrow the query or return a summary.", verdict: VERDICT.refuted },
				413,
			),
		);
		const caller = await aCaller({
			method: "GraphStepper-graphQuery",
			stepperName: "GraphStepper",
			stepName: "graphQuery",
			pattern: "graph query {query}",
			paramDomains: { query: "string" },
			inputSchema: { type: "object", properties: { query: { type: "object" } }, required: ["query"] },
		});
		await called(caller, { query: JSON.stringify({ all: true }) });
		expect(errorText(caller)).toContain("response too large");
		expect(shown(caller)).not.toMatch(/class="loading"/);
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
			method: "LogicStepper-individualsOf",
			stepperName: "LogicStepper",
			stepName: "individualsOf",
			pattern: "individuals of {expression: class-expression}",
			readsAt: Access.public,
			contract: { read: true },
			paramDomains: { expression: "class-expression" },
			inputSchema: { type: "object", properties: { expression: { type: "string" } }, required: ["expression"] },
			outputSchema: { type: "object", properties: { members: { type: "array", items: { type: "object" } }, total: { type: "number" } } },
		};
		const SOME: TStepSpec = { ...MEMBERS, method: "LogicStepper-someOf", stepName: "someOf", pattern: "some {expression: class-expression}" };
		const sent: unknown[] = [];
		restore = siteAnswering((method, params) => {
			if (method === LIMITED_TO_METHOD) sent.push(params);
			return rpcAnswer({ members: [{ persistedAs: "SeqPath", id: "step-1" }], total: 1 }, 200);
		});
		declareRegistry(stepsShown([SOME, MEMBERS], { "class-expression": { ui: { preview: { method: StepMethodSchema.parse(MEMBERS.method), param: "expression" } } } }));
		const caller = document.createElement("shu-step-caller") as ShuStepCaller;
		caller.setAttribute("step", SOME.method);
		caller.values = { expression: "SeqPath" };
		document.body.appendChild(caller);
		const preview = targetSelector(SHU_TARGETS["step-preview"]("some-of-0-expression"));
		await expect.poll(async () => (await caller.updateComplete, caller.shadowRoot?.querySelector(preview)?.textContent ?? "")).toContain("step-1");
		expect(sent, "the read is bounded").toEqual([{ count: PREVIEW_BOUND, statement: { method: MEMBERS.method, params: { expression: "SeqPath" } } }]);
	});

	it("takes a list of texts one item a line, starting with the items of the JSON list it is given", async () => {
		const SAVE: TStepSpec = {
			method: "WayfareStepper-saveDeclaration",
			stepperName: "WayfareStepper",
			stepName: "saveDeclaration",
			pattern: "save declaration {statements: statement-lines}",
			paramDomains: { statements: "statement-lines" },
			inputSchema: { type: "object", properties: { statements: { type: "array", items: { type: "string" } } }, required: ["statements"] },
		};
		const sent: unknown[] = [];
		restore = siteAnswering((method, params) => {
			if (method === SAVE.method) sent.push(params);
			return rpcAnswer({}, 200);
		});
		const caller = await aCaller(SAVE, {}, undefined, { statements: JSON.stringify(['set knocks to "2"', "waypoint Knock twice"]) });
		const lines = caller.shadowRoot?.querySelector<HTMLTextAreaElement>('textarea[name="statements"]');
		expect(lines?.value).toBe('set knocks to "2"\nwaypoint Knock twice');
		await called(caller, { statements: 'set knocks to "3"\n\nwaypoint Knock thrice\n' });
		expect(sent, "each line that holds text is an item").toEqual([{ statements: ['set knocks to "3"', "waypoint Knock thrice"] }]);
	});

	it("presents the products of a step that declares no output schema by their domain: the summary as its heading, the verdict as a badge, and the structures behind a disclosure", async () => {
		const record = { persistedAs: "SeqPath", id: "1796755576543-1.51.-1.49" };
		restore = siteAnswering(() =>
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
			[...(root?.querySelectorAll("shu-ref") ?? [])].map((ref) => ref.getAttribute("linkTarget")),
			"the step's record is a link",
		).toContain(JSON.stringify(record));
	});

	it("takes a statement as text, though its domain's schema is the structure its line parses to, and calls with the text as written", async () => {
		const STATEMENT = 'The label "Note" is valid, and "x" holds';
		const APPLY: TStepSpec = {
			method: "WayfareStepper-ensure",
			stepperName: "WayfareStepper",
			stepName: "ensure",
			pattern: "ensure {outcome: statement}",
			paramDomains: { outcome: "statement" },
			inputSchema: {
				type: "object",
				properties: { outcome: { type: "array", items: { type: "object", properties: { source: { type: "object", properties: { path: { type: "string" } } } } } } },
				required: ["outcome"],
			},
		};
		const sent: unknown[] = [];
		restore = siteAnswering((method, params) => {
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
			method: "IssueStepper-issue",
			stepperName: "IssueStepper",
			stepName: "issue",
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
		restore = siteAnswering((method, params) => {
			if (method === ISSUE.method) sent.push(params);
			return rpcAnswer({}, 200);
		});
		const caller = await aCaller(ISSUE, {}, undefined, { claims: '[{"name":"first"}]', subject: '{"sector":"unlicensed"}' });
		const input = (name: string) => caller.shadowRoot?.querySelector<HTMLInputElement>(`input[name="${name}"]`);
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
			method: "VariablesStepper-defineHypermediaDomain",
			stepperName: "VariablesStepper",
			stepName: "defineHypermediaDomain",
			pattern: "set of {domain} by {spec}",
			paramDomains: { domain: "string", spec: "string" },
			inputSchema: { type: "object", properties: { domain: { type: "string" }, spec: { type: "string" } }, required: ["domain", "spec"] },
		};
		const refused = { cause: REFUSAL_CAUSE.invalid, field: "spec", issue: "unparsed" };
		restore = siteAnswering(() => rpcAnswer({ error: "the declaration doesn't parse", refused, remedy: { do: REMEDY.edit, field: "spec" }, verdict: VERDICT.refuted }, 422));
		const caller = await aCaller(DECLARE);
		await called(caller, { domain: "Colour", spec: "with" });
		const spec = caller.shadowRoot?.querySelector<HTMLInputElement>('input[name="spec"]');
		expect([spec?.getAttribute("aria-invalid"), caller.shadowRoot?.activeElement === spec], "the input the remedy names").toEqual(["true", true]);
		expect(caller.shadowRoot?.querySelector('input[name="domain"]')?.getAttribute("aria-invalid"), "another input").toBe("false");
		expect(errorText(caller)).toContain("Correct spec");
	});

	it("draws a declared step the page may not call as the refusal of the action it lacks, with the request of that action as its remedy", async () => {
		declareRegistry(stepsShown([{ method: "Lists-open", stepperName: "Lists", stepName: "open", pattern: "open {list}", paramDomains: { list: "string" }, callable: false }]));
		const caller = document.createElement("shu-step-caller") as ShuStepCaller;
		caller.setAttribute("step", "Lists-open");
		document.body.appendChild(caller);
		await new Promise((resolve) => setTimeout(resolve, 0));
		await caller.updateComplete;
		const refusal = caller.shadowRoot?.querySelector("shu-refusal") as (Element & { refusal?: unknown }) | null;
		const action = requiredActionOf("Lists-open");
		expect(refusal?.refusal).toMatchObject({ refused: { cause: REFUSAL_CAUSE.lacksAction, action }, remedy: requestRemedy(action ?? "") });
	});

	it("refuses to draw a step that actuality doesn't declare", async () => {
		declareRegistry(stepsShown([]));
		const caller = document.createElement("shu-step-caller") as ShuStepCaller;
		caller.setAttribute("step", "Absent-step");
		document.body.appendChild(caller);
		await new Promise((resolve) => setTimeout(resolve, 0));
		await caller.updateComplete;
		const refusal = caller.shadowRoot?.querySelector("shu-refusal") as (Element & { updateComplete: Promise<unknown> }) | null;
		await refusal?.updateComplete;
		expect(refusal?.shadowRoot?.textContent).toContain("Absent-step, which actuality doesn't declare");
	});
});
