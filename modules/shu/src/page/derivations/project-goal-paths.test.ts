import { describe, it, expect } from "vitest";
import type { TPlan } from "@haibun/core/lib/domains/goal-resolution.js";
import { pathId, projectGoalPaths } from "./project-goal-paths.js";
import { DomainKeySchema } from "@haibun/core/lib/domains/domains.js";
import { paneHref } from "./pane-kinds.js";
import { entryHref, nodeLinks } from "./project-domain-chain.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

/** The links of a graph's nodes where `customer` is a goal, each domain persists as a type named for it, and a step's record is a Step. */
const LINKS = nodeLinks(new Set(["customer"]), { typeOf: (domain) => `T-${domain}`, stepShownAs: () => "Step" });
/** A fact's id: the record of the step that produced it. */
const FACT_ID = "1790000000000-1.0.1.3.2";

/** A domain's key, as a reader states one. */
const d = (key: string) => DomainKeySchema.parse(key);

const planA: TPlan = {
	steps: [
		{ stepperName: "CustomerStepper", stepName: "createCustomer", gwta: "create customer", produces: "customer" },
		{ stepperName: "OrderStepper", stepName: "placeOrder", gwta: "place order", produces: "order" },
	],
	bindings: [{ kind: "argument", domain: d("buyer") }],
};
const planB: TPlan = { steps: [{ stepperName: "OrderStepper", stepName: "importOrder", gwta: "import order", produces: "order" }], bindings: [] };

describe("projectGoalPaths", () => {
	it("renders the goal as a single reachable node and connects every path to it", () => {
		const g = projectGoalPaths({ goal: "order", name: "order", verdict: "unknown", factIds: [], plans: [planA, planB] }, LINKS);
		const goalNode = g.nodes.find((n) => n.id === "goal:order");
		expect(goalNode?.kind).toBe("reachable");
		const incomingToGoal = g.edges.filter((e) => e.to === "goal:order");
		expect(incomingToGoal.length).toBeGreaterThanOrEqual(1);
	});

	it("tags each path's edges with its own pathId so consumers can highlight one path at a time", () => {
		const g = projectGoalPaths({ goal: "order", name: "order", verdict: "unknown", factIds: [], plans: [planA, planB] }, LINKS);
		const pathAEdges = g.edges.filter((e) => e.paths?.includes(pathId(0)));
		const pathBEdges = g.edges.filter((e) => e.paths?.includes(pathId(1)));
		expect(pathAEdges.length).toBeGreaterThan(0);
		expect(pathBEdges.length).toBeGreaterThan(0);
	});

	it("renders argument bindings as separate `argument`-kind nodes that share between paths if the domain matches", () => {
		const sharedArg: TPlan = { steps: [{ stepperName: "OrderStepper", stepName: "noteOrder", produces: "order" }], bindings: [{ kind: "argument", domain: d("buyer") }] };
		const g = projectGoalPaths({ goal: "order", name: "order", verdict: "unknown", factIds: [], plans: [planA, sharedArg] }, LINKS);
		const argNodes = g.nodes.filter((n) => n.kind === "argument" && n.label === "buyer");
		expect(argNodes.length).toBe(1);
	});

	it("flags a proved goal with the satisfied kind so it renders distinctly", () => {
		const g = projectGoalPaths({ goal: "order", name: "order", verdict: "proved", factIds: [], plans: [] }, LINKS);
		expect(g.nodes.find((n) => n.id === "goal:order")?.kind).toBe("satisfied");
	});

	it("draws a record the reader holds as what supplies a step or proves a goal, once, and links it to the record", () => {
		const record = { persistedAs: "T-buyer", id: "b1" };
		const held: TPlan = { steps: [{ stepperName: "OrderStepper", stepName: "placeOrder", produces: "order" }], bindings: [{ kind: "record", domain: d("buyer"), record }] };
		const field = { fieldName: "buyer", fieldDomain: d("buyer"), fieldType: "string", optional: false, kind: "record" as const, record };
		const inField: TPlan = { ...held, bindings: [{ kind: "composite", domain: d("order-form"), fields: [field] }] };
		const g = projectGoalPaths({ goal: "order", name: "order", verdict: "unknown", factIds: [], plans: [held, inField] }, LINKS);
		const [node, ...others] = g.nodes.filter(({ kind }) => kind === "satisfied");
		expect([node?.label, node?.link, others]).toEqual(["buyer: b1", { href: paneHref({ paneType: "entity", ...record }) }, []]);
		expect(g.edges.filter(({ from }) => from === node?.id).map(({ paths }) => paths)).toEqual([[pathId(0)], [pathId(1)]]);
		const proved = projectGoalPaths({ goal: "buyer", name: "buyer", verdict: "proved", factIds: [], record, plans: [] }, LINKS);
		expect(proved.edges.map(({ from, to }) => [from, to])).toEqual([[node?.id, "goal:buyer"]]);
	});

	it("renders composite bindings as a tree of field nodes connected through the composite to the step", () => {
		const compositePlan: TPlan = {
			steps: [{ stepperName: "OrderStepper", stepName: "placeOrder", produces: "order" }],
			bindings: [
				{
					kind: "composite",
					domain: d("order-input"),
					fields: [
						{ fieldName: "customer", fieldDomain: d("customer"), fieldType: "object", optional: false, kind: "fact", factId: FACT_ID },
						{ fieldName: "note", fieldDomain: "", fieldType: "string", optional: false, kind: "argument" },
					],
				},
			],
		};
		const g = projectGoalPaths({ goal: "order", name: "order", verdict: "unknown", factIds: [], plans: [compositePlan] }, LINKS);
		expect(g.nodes.some((n) => n.id === "composite:order-input")).toBe(true);
		expect(g.nodes.some((n) => n.id === "field:order-input#customer")).toBe(true);
		expect(g.nodes.some((n) => n.id === "field:order-input#note")).toBe(true);
		expect(g.nodes.some((n) => n.id === `fact:customer#${FACT_ID}`)).toBe(true);
		const customerEdge = g.edges.find((e) => e.from === `fact:customer#${FACT_ID}` && e.to === "field:order-input#customer");
		expect(customerEdge).toBeTruthy();
	});

	it("links a node of every kind to what it stands for: a step's and an argument's to the form that takes the reader's input", () => {
		const nested: TPlan = {
			steps: [
				{ stepperName: "CustomerStepper", stepName: "createCustomer", produces: "customer" },
				{ stepperName: "OrderStepper", stepName: "placeOrder", produces: "order" },
			],
			bindings: [
				{ kind: "argument", domain: d("buyer") },
				{
					kind: "composite",
					domain: d("order-input"),
					fields: [
						{ fieldName: "seller", fieldDomain: d("person"), fieldType: "object", optional: false, kind: "fact", factId: FACT_ID },
						{ fieldName: "note", fieldDomain: "", fieldType: "string", optional: false, kind: "argument" },
						{
							fieldName: "customer",
							fieldDomain: d("customer"),
							fieldType: "object",
							optional: false,
							kind: "composite",
							fields: [{ fieldName: "name", fieldDomain: "", fieldType: "string", optional: false, kind: "argument" }],
						},
					],
				},
			],
		};
		const g = projectGoalPaths({ goal: "order", name: "order", verdict: "unknown", factIds: [], plans: [nested] }, LINKS);
		const form = (stepper: string, step: string) => ({ method: stepMethodName(stepper, step) });
		const type = (domain: string) => ({ href: paneHref({ paneType: "type", persistedAs: `T-${domain}` }) });
		expect(Object.fromEntries(g.nodes.map(({ id, link }) => [id, link]))).toEqual({
			"goal:order": type("order"),
			"step:CustomerStepper.createCustomer": form("CustomerStepper", "createCustomer"),
			"step:OrderStepper.placeOrder": form("OrderStepper", "placeOrder"),
			"arg:buyer": form("OrderStepper", "placeOrder"),
			"composite:order-input": type("order-input"),
			"field:order-input#seller": type("person"),
			[`fact:person#${FACT_ID}`]: { href: paneHref({ paneType: "entity", persistedAs: "Step", id: FACT_ID }) },
			"field:order-input#note": form("OrderStepper", "placeOrder"),
			"field:order-input#customer": { href: entryHref("customer") },
			"field:customer#customer.name": form("CustomerStepper", "createCustomer"),
		});
	});
});
