import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { AStepper, type IStepperCycles } from "../steps/domains/stepper.js";
import { OK } from "../domains/protocol.js";
import { Access, LinkRelations } from "../domains/resources.js";
import { WRITE_VERB } from "../records/domains/unit.js";
import type { TList } from "../domains/lists.js";
import {
	ACTUALITY_CONTRACT,
	actualityContracts,
	COMPARATOR_NAME,
	DECLARED_STEPS,
	declaredSteps,
	LIST_OPERATION,
	listOperations,
	PREFIX_FORM,
	PROSE_COMMA,
	QUALIFIER_DOMAIN,
	qualifierRestatements,
	RESTATED_QUALIFIER,
	REPOSITORY_FILE,
	RESERVED_OPERATOR,
	stepCount,
	UNDECLARED_LIST,
	undeclaredLists,
	UNINDEXED_FILTER,
	unindexedFilters,
	UNUSED_SELECTION,
	OWN_PRODUCTS,
	ownProducts,
	UNEXERCISED,
	unexercised,
	ungrammaticalPatterns,
	UNNAMED_DOMAIN,
	UNPHRASED_STEP,
	UNUSED_PHRASE,
	lexiconGaps,
} from "./step-rules.js";
import { gitEnv } from "../adapters/listed-files.js";
import { TEST_STEP } from "./test-step.js";
import { recordChange, relationChange } from "../steps/domains/contract.js";
import { declareSteps } from "../steps/domains/stepper.js";
import { declareDomain } from "../domains/declared-at.js";
import { QUALIFIER, qualifierPattern } from "../domains/qualifiers.js";
import { DOMAIN_STORE_NAME } from "../domains/domains.js";

/** What each demo step needs: an action, which a test doesn't gate. */
const ACTS = { capability: "DemoStepper:act", description: TEST_STEP, action: () => OK };
const STEPPER_FILE = "modules/demo/src/demo-stepper.ts";

class DemoStepper extends AStepper {
	description = "Steps whose patterns the rules read";
	steps = declareSteps({
		openStore: { gwta: "open the store", ...ACTS },
		openKey: { gwta: "open a key", contract: { products: "key" }, ...ACTS },
		readStore: { description: TEST_STEP, gwta: "show the store", contract: {}, readsAt: Access.public, action: () => OK },
		watchEvery: { gwta: "watch every {seconds: number} seconds", ...ACTS },
		fetchPage: { gwta: "fetch page {page: string}", ...ACTS },
		fetchPageAgain: { gwta: "fetch page {page: string} again", ...ACTS },
		fetchAnyPage: { gwta: "fetch any page {page: string}", ...ACTS },
		fetchOther: { gwta: "fetch {page: string} {other: string}", ...ACTS },
		precluding: { gwta: "fetch page {page: string} twice", precludes: ["DemoStepper.fetchPage"], ...ACTS },
		blank: { exact: "", ...ACTS },
		quiet: { exact: "quiet", ...ACTS },
		heading: { gwta: "Heading: {title: string}", ...ACTS },
	});
}
class InheritingStepper extends DemoStepper {}

const keysOf = (found: { finding: string }[], rule: string) => found.filter(({ finding }) => finding.startsWith(rule)).map(({ finding }) => finding.slice(rule.length + 2));
const steps = () => declaredSteps([{ file: STEPPER_FILE, stepper: new DemoStepper() }]);

describe("the steps a stepper declares", () => {
	it("list a step a stepper inherits from another loaded stepper once, as the step of the stepper that declares it", () => {
		const declared = declaredSteps([
			{ file: STEPPER_FILE, stepper: new InheritingStepper() },
			{ file: STEPPER_FILE, stepper: new DemoStepper() },
		]);
		expect(new Set(declared.map(({ stepper }) => stepper))).toEqual(new Set(["DemoStepper"]));
		expect(declared).toHaveLength(Object.keys(new DemoStepper().steps).length);
	});
});

describe("the steps a repository exercises", () => {
	let repository = "";
	const write = (file: string, text: string) => {
		mkdirSync(dirname(join(repository, file)), { recursive: true });
		writeFileSync(join(repository, file), text);
	};
	beforeEach(() => {
		repository = mkdtempSync(join(tmpdir(), "haibun-step-exercise-"));
		execFileSync("git", ["init", "-q"], { cwd: repository, env: gitEnv() });
	});
	afterEach(() => rmSync(repository, { recursive: true, force: true }));

	it("count a feature line, a kireji call, a waypoint's line and a unit test that states, calls or names a step, and flag a step that they don't run", () => {
		write(STEPPER_FILE, "// the stepper names its own steps: openStore, readStore");
		write("tests/features/a.feature", "Feature: A\n    watch every 30 seconds\n");
		write("tests/features/b.feature.ts", 'const { fetchPage: fetched } = withAction(new DemoStepper());\nexport const features = { B: [fetched({ page: "home" })] };\n');
		write("modules/demo/waypoints/backgrounds/demo.feature.ts", 'export const backgrounds = { Demo: ["waypoint store shown with show the store"] };\n');
		write("modules/demo/src/demo.test.ts", 'new DemoStepper().steps.openKey.action({}); call("DemoStepper-fetchAnyPage"); run("fetch page home again");\n');
		write("modules/demo/src/page.ts", 'call("DemoStepper-openStore");\n');
		write("modules/other/src/other.test.ts", 'other.steps.quiet.action({}); call("OtherStepper-heading");\n');
		const flagged = keysOf(unexercised(repository, steps()), UNEXERCISED);
		// A feature line, a kireji call and a waypoint's line count, and so does a unit test that names the stepper and its step,
		// calls it over RPC or states its line: watchEvery, fetchPage, readStore, openKey, fetchAnyPage, fetchPageAgain and
		// fetchOther, whose pattern the test's line matches too.
		expect(flagged, "code that calls a step isn't a test of it, a test that doesn't name the stepper doesn't count, and the empty line's step isn't flagged").toEqual([
			"DemoStepper.openStore",
			"DemoStepper.precluding",
			"DemoStepper.quiet",
			"DemoStepper.heading",
		]);
	});

	it("count a statement nested at a line's end, and a line whose first word a colon follows as its step's, as a heading states it", () => {
		write(STEPPER_FILE, "");
		write("tests/features/a.feature", "Feature: A\n    not fetch page home\nHeading: one\n");
		const flagged = keysOf(unexercised(repository, steps()), UNEXERCISED);
		expect(flagged, "a nested statement counts").not.toContain("DemoStepper.fetchPage");
		expect(flagged, "a heading counts").not.toContain("DemoStepper.heading");
	});
});

/** Steps whose patterns and products the list rules read. */
class ListingStepper extends AStepper {
	description = "Steps that read lists";
	cycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({ selectors: ["rows"], schema: z.object({ rows: z.array(z.object({ id: z.string() })) }), description: "Rows without a declared list" }),
				declareDomain({
					selectors: ["counted"],
					schema: z.object({ names: z.array(z.string()), total: z.number(), saturated: z.boolean() }),
					description: "Counted names without a declared list",
				}),
				declareDomain({ selectors: ["tally"], schema: z.object({ total: z.number(), saturated: z.boolean() }), description: "A count without items" }),
				declareDomain({
					selectors: ["individual"],
					schema: z.object({
						vertex: z.record(z.string(), z.unknown()),
						edges: z.array(z.object({ type: z.string() })),
						incoming: z.object({ total: z.number(), saturated: z.boolean() }),
					}),
					description: "A record with its edges and their count",
				}),
				declareDomain({
					selectors: ["report"],
					schema: z.object({ rows: z.array(z.object({ id: z.string() })), notes: z.array(z.object({ text: z.string() })) }),
					description: "A report of rows and notes",
				}),
				declareDomain({ selectors: ["listed"], schema: z.object({ rows: z.array(z.object({ id: z.string() })) }), list: { items: "rows" }, description: "Rows with their list" }),
				declareDomain({ selectors: ["names"], schema: z.object({ names: z.array(z.string()) }), description: "Names, which aren't records" }),
			],
		}),
	};
	steps = declareSteps({
		firstRows: { description: TEST_STEP, gwta: "show the first {n: number} rows", readsAt: Access.public, contract: { products: "rows" }, action: () => OK },
		rowsMatching: { description: TEST_STEP, gwta: "show rows matching {text: string}", readsAt: Access.public, contract: { products: "counted" }, action: () => OK },
		rowsSince: { description: TEST_STEP, gwta: "show rows since {at: date}", readsAt: Access.public, contract: { products: "listed" }, action: () => OK },
		linesFromTo: { description: TEST_STEP, gwta: "show lines from {from: number} to {to: number}", readsAt: Access.public, contract: { products: "names" }, action: () => OK },
		showTally: { description: TEST_STEP, gwta: "show the tally", readsAt: Access.public, contract: { products: "tally" }, action: () => OK },
		showIndividual: { description: TEST_STEP, gwta: "show the individual", readsAt: Access.public, contract: { products: "individual" }, action: () => OK },
		showReport: { description: TEST_STEP, gwta: "show the report", readsAt: Access.public, contract: { products: "report" }, action: () => OK },
		resize: { gwta: "resize to {width: number}", ...ACTS },
		delegate: { gwta: "delegate reading until {expires: date}", ...ACTS },
		combine: { gwta: "limited to {count: number}, {statement: statement}", transformsList: () => (list: TList) => list, ...ACTS },
		selected: { gwta: "run the tests matching {filter: string}", ...ACTS },
	});
}
const listing = () => declaredSteps([{ file: STEPPER_FILE, stepper: new ListingStepper() }]);

describe("the lists steps read", () => {
	it("count each declared step under the repository", () => {
		expect(stepCount(listing())).toEqual(listing().map(() => ({ file: REPOSITORY_FILE, finding: DECLARED_STEPS })));
	});

	it("flag a pattern that filters, bounds, pages, orders or counts its own list, apart from a combinator, a selection with its reason and a step that acts until a time", () => {
		const selections = { "ListingStepper.selected": "matching names the tests a run runs", "ListingStepper.resize": "a width isn't a list's" };
		expect(keysOf(listOperations(listing(), selections), UNUSED_SELECTION), "a selection the rule doesn't flag").toEqual(["ListingStepper.resize"]);
		expect(keysOf(listOperations(listing(), selections), LIST_OPERATION)).toEqual([
			"ListingStepper.firstRows",
			"ListingStepper.rowsMatching",
			"ListingStepper.rowsSince",
			"ListingStepper.linesFromTo",
		]);
	});

	it("flag a domain of records or of a counted list that doesn't declare its list, apart from values that aren't records, a count without items, a record with counted edges and a report", () => {
		expect(keysOf(undeclaredLists([{ stepper: new ListingStepper() }], listing()), UNDECLARED_LIST)).toEqual([
			"ListingStepper.firstRows (rows)",
			"ListingStepper.rowsMatching (counted)",
		]);
	});
});

/** Returns records of a stored type: through dispatch, itself, or as a read. */
class StoringStepper extends AStepper {
	description = "Steps that return records of a stored type";
	cycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({
					selectors: ["note"],
					schema: z.object({ id: z.string() }),
					description: "A stored note",
					topology: { persistedAs: "Note", accessLevel: Access.private, id: "id", properties: { id: LinkRelations.IDENTIFIER.rel } },
				}),
				declareDomain({ selectors: ["draft"], schema: z.object({ id: z.string() }), description: "A note that isn't stored" }),
			],
		}),
	};
	steps = declareSteps({
		writtenByDispatch: { gwta: "note {id: string} through dispatch", contract: { products: "note", written: WRITE_VERB.create }, ...ACTS },
		writtenItself: { gwta: "note {id: string} itself", contract: { products: "note" }, ...ACTS },
		readNote: { gwta: "read note {id: string}", readsAt: Access.public, contract: { products: "note" }, ...ACTS },
		draft: { gwta: "draft {id: string}", contract: { products: "draft" }, ...ACTS },
	});
}

describe("the products a step writes", () => {
	it("flag a step that returns records of a stored type without contract.written, apart from a read of stored records and a type that isn't stored", () => {
		const stepper = new StoringStepper();
		expect(keysOf(ownProducts([{ stepper }], declaredSteps([{ file: STEPPER_FILE, stepper }])), OWN_PRODUCTS)).toEqual(["StoringStepper.writtenItself"]);
	});
});

/** A step holding a contract line about each kind of type. */
class ContractingStepper extends AStepper {
	description = "Steps with contract lines about types";
	cycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({
					selectors: ["event"],
					schema: z.object({ id: z.string() }),
					description: "A record of what actuality did",
					topology: {
						persistedAs: "Event",
						accessLevel: Access.private,
						observesActuality: true,
						id: "id",
						properties: { id: LinkRelations.IDENTIFIER.rel },
						edges: { isPartOf: { rel: LinkRelations.PART_OF.rel, range: "note", observesActuality: true } },
					},
				}),
				declareDomain({
					selectors: ["note"],
					schema: z.object({ id: z.string() }),
					description: "A stored note",
					topology: { persistedAs: "Note", accessLevel: Access.private, id: "id", properties: { id: LinkRelations.IDENTIFIER.rel } },
				}),
			],
		}),
	};
	steps = declareSteps({
		aboutActuality: { gwta: "log {id: string}", contract: { products: "note", changes: [recordChange("Event")] }, ...ACTS },
		aboutEdge: { gwta: "log {id: string} beside", contract: { products: "note", changes: [relationChange(LinkRelations.PART_OF.rel)] }, ...ACTS },
		aboutNote: { gwta: "note {id: string} whole", contract: { products: "note", changes: [recordChange("Note")] }, ...ACTS },
	});
}

describe("the contract lines about types of actuality", () => {
	it("flag a step holding a line about a type that observes actuality, apart from a line about a type that doesn't", () => {
		const stepper = new ContractingStepper();
		expect(keysOf(actualityContracts([{ stepper }], declaredSteps([{ file: STEPPER_FILE, stepper }])), ACTUALITY_CONTRACT)).toEqual([
			"ContractingStepper.aboutActuality",
			"ContractingStepper.aboutEdge",
		]);
	});
});

describe("a quantifier's filter", () => {
	let repository = "";
	beforeEach(() => {
		repository = mkdtempSync(join(tmpdir(), "haibun-step-indexed-"));
		execFileSync("git", ["init", "-q"], { cwd: repository, env: gitEnv() });
	});
	afterEach(() => rmSync(repository, { recursive: true, force: true }));

	/** A stepper that declares a domain whose members its store reads by `called`, and a domain whose members aren't indexed. */
	class MembersStepper extends AStepper {
		description = "Domains a quantifier ranges over";
		cycles = {
			getConcerns: () => ({
				domains: [
					declareDomain({ selectors: ["records"], schema: z.string(), description: "Indexed members", members: { indexed: ["id", "called"], read: () => Promise.resolve([]) } }),
					declareDomain({ selectors: ["recent"], schema: z.string(), description: "Members a read returns whole", members: { read: () => Promise.resolve([]) } }),
				],
			}),
		};
		steps = declareSteps({});
	}

	it("is flagged where it names a field the domain doesn't index, and not where the domain indexes it or doesn't index its members", () => {
		mkdirSync(join(repository, "tests/features"), { recursive: true });
		const lines = [
			'whose "called" is "X", ordered by "id", every r in records is passes',
			'whose "stepText" is "X", some r in records is passes',
			'whose "stepText" is "X", every r in recent is passes',
			'every r in records is whose "verdict" is "proved", some q in records is passes',
		];
		writeFileSync(join(repository, "tests/features/a.feature"), `Feature: A\n${lines.join("\n")}\n`);
		const found = unindexedFilters(repository, [{ stepper: new MembersStepper() }]);
		expect(found.map(({ finding }) => finding)).toEqual([`${UNINDEXED_FILTER}: records.stepText`, `${UNINDEXED_FILTER}: records.verdict`]);
	});
});

/** Core's stepper, whose `atStore` is the qualifier's own step, with steps beside it: one that takes a qualifier's domain, one that begins with its phrase, and one that does neither. */
class Haibun extends AStepper {
	description = "Steps that take a qualifier's domain or state its phrase";
	steps = declareSteps({
		atStore: { gwta: qualifierPattern(QUALIFIER.atStore), ...ACTS, contract: { changes: [] } },
		pickStore: { gwta: `pick the store {store: ${DOMAIN_STORE_NAME}}`, ...ACTS },
		atStoreAgain: { gwta: "at store {name: text}, read it", ...ACTS },
		pickText: { gwta: "pick the text {text: text}", ...ACTS },
	});
}

describe("the qualifiers", () => {
	it("flag a step that takes a qualifier's domain and a step that restates a qualifier's phrase, and not the qualifier's own step", () => {
		const found = qualifierRestatements(declaredSteps([{ file: STEPPER_FILE, stepper: new Haibun() }]));
		expect(keysOf(found, QUALIFIER_DOMAIN)).toEqual(["Haibun.pickStore (store-name)"]);
		expect(keysOf(found, RESTATED_QUALIFIER)).toEqual(["Haibun.atStoreAgain (at store)"]);
	});
});

/** Steps whose patterns the flat grammar reads: two that hold a construct the grammar keeps for itself, the patterns whose
 *  comma separates two of the pattern's arguments, which is where a qualifier's phrase writes one, and the six prefix forms the
 *  grammar's connectives, bindings and comparators replace. */
class GrammarStepper extends AStepper {
	description = "Patterns read against the flat grammar";
	steps = declareSteps({
		notProved: { gwta: "not proved that {thing: text} holds", ...ACTS },
		proseClause: { gwta: "probe {thing: text}, since its run was revoked", ...ACTS },
		atMost: { gwta: "show the thing {thing: text} is at most {count: number}", ...ACTS },
		qualifierAtStore: { gwta: qualifierPattern(QUALIFIER.atStore), ...ACTS },
		rolledWheel: { gwta: "wheel {deltaY: number} over {target: text} at {across: text},{down: text}", ...ACTS },
		lessThan: { gwta: "variable {thing: text} is less than {value: text}", compares: { part: "value", operator: "lt" }, ...ACTS },
		conjunction: { gwta: "all of {statements: text}", ...ACTS },
		disjunction: { gwta: "any of {alternatives: text}", ...ACTS },
		condition: { gwta: "where {condition: text}, {action: text}", ...ACTS },
		repetition: { gwta: "whenever {condition: text}, {action: text}", ...ACTS },
		mutation: { gwta: "set {what: text} to {value: text}", ...ACTS },
		declaredSet: { gwta: "(ordered )?set of {domain: text} is {values: text}", ...ACTS },
		composition: { gwta: "compose {what: text} with {template: text}", ...ACTS },
	});
}
const grammar = () => declaredSteps([{ file: STEPPER_FILE, stepper: new GrammarStepper() }]);

describe("a pattern read against the flat grammar", () => {
	it("flags a pattern that holds an operator the grammar reserves, a comma between words, and a comparator name it evaluates itself", () => {
		const found = ungrammaticalPatterns(grammar());
		expect(keysOf(found, RESERVED_OPERATOR), "the negation of an unproved clause is the grammar's own construct").toEqual(["GrammarStepper.notProved (not proved that)"]);
		expect(keysOf(found, PROSE_COMMA), "a comma before a word punctuates prose, which an evaluable fragment holds none of").toEqual([
			'GrammarStepper.proseClause (before "since")',
		]);
		expect(keysOf(found, COMPARATOR_NAME), "`is at most` is a comparison the grammar reads, and the step declares no comparison").toEqual(["GrammarStepper.atMost (is at most)"]);
		expect(
			found.filter(({ finding }) => !finding.startsWith(PREFIX_FORM)),
			"a qualifier's phrase and a control's argument commas, and a step that declares the comparison its pattern states are each read",
		).toHaveLength(3);
	});

	it("refuses a pattern that begins with a prefix form the grammar's connectives, bindings and comparators replace", () => {
		const found = ungrammaticalPatterns(grammar());
		expect(
			keysOf(found, PREFIX_FORM),
			"`A and B`, `A or B` and `if A then B` state the readings between their clauses, and `given <name> as …` binds a name to a term, a composition or a statement's products, so no step states a prefix of its own",
		).toEqual([
			"GrammarStepper.conjunction (all of)",
			"GrammarStepper.disjunction (any of)",
			"GrammarStepper.condition (where)",
			"GrammarStepper.repetition (whenever)",
			"GrammarStepper.mutation (set)",
			"GrammarStepper.declaredSet (set)",
			"GrammarStepper.composition (compose)",
		]);
		expect(found, "each of the six prefix forms is refused, the ordered set's optional word and all").toHaveLength(10);
	});
});

/** A persisted domain whose concerns state no common noun, registered by two steppers. */
const QUEUE_DOMAIN = declareDomain({
	selectors: ["queue"],
	schema: z.object({ id: z.string() }),
	description: "A stored queue",
	topology: { persistedAs: "Queue", accessLevel: Access.private, id: "id", properties: { id: LinkRelations.IDENTIFIER.rel } },
});

/** A stepper whose concerns persist two domains, one of which states its common noun, hold a domain it doesn't persist, and state
 *  the action phrase of each step it declares apart from one. */
class LexiconStepper extends AStepper {
	description = "Domains and steps whose lexicon the rules read";
	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({
					selectors: ["ticket"],
					schema: z.object({ id: z.string() }),
					description: "A stored ticket",
					noun: { singular: "ticket", plural: "tickets" },
					topology: { persistedAs: "Ticket", accessLevel: Access.private, id: "id", properties: { id: LinkRelations.IDENTIFIER.rel } },
				}),
				QUEUE_DOMAIN,
				declareDomain({ selectors: ["label"], schema: z.string(), description: "A written label" }),
			],
			phrases: { openTicket: "open the ticket", showTickets: "show the tickets", clearTickets: "", heldFor: "hold for" },
		}),
	};
	steps = declareSteps({
		openTicket: { gwta: "open the ticket {id: string}", ...ACTS },
		showTickets: { gwta: "show the tickets", ...ACTS },
		clearTickets: { gwta: "clear the tickets", ...ACTS },
		closeTicket: { gwta: "close the ticket {id: string}", ...ACTS },
	});
}

/** A stepper that registers another's persisted domain, whose own concerns state no noun for it. */
class SharingStepper extends AStepper {
	description = "A domain this stepper registers beside its owner";
	cycles = { getConcerns: () => ({ domains: [QUEUE_DOMAIN] }) };
	steps = declareSteps({});
}

describe("the lexicon of a stepper's concerns", () => {
	it("holds the singular and plural noun of each persisted domain, and refuses a persisted domain that states none, not a domain it doesn't persist", () => {
		const stepper = new LexiconStepper();
		expect(keysOf(lexiconGaps([{ file: STEPPER_FILE, stepper }], declaredSteps([{ file: STEPPER_FILE, stepper }])), UNNAMED_DOMAIN)).toEqual(["Queue"]);
	});

	it("reads the noun another loaded stepper registers with the same domain", () => {
		const steppers = [
			{ file: STEPPER_FILE, stepper: new LexiconStepper() },
			{ file: STEPPER_FILE, stepper: new SharingStepper() },
		];
		expect(keysOf(lexiconGaps(steppers, declaredSteps(steppers)), UNNAMED_DOMAIN)).toEqual(["Queue"]);
	});

	it("refuses a step without an action phrase, one whose phrase is blank, and a phrase of its own that names no step", () => {
		const stepper = new LexiconStepper();
		const found = lexiconGaps([{ file: STEPPER_FILE, stepper }], declaredSteps([{ file: STEPPER_FILE, stepper }]));
		expect(keysOf(found, UNPHRASED_STEP)).toEqual(["LexiconStepper.clearTickets", "LexiconStepper.closeTicket"]);
		expect(keysOf(found, UNUSED_PHRASE)).toEqual(["LexiconStepper.heldFor"]);
	});

	it("reads the phrase held by the concerns of the stepper that declares the step, so a stepper that inherits the step states no phrase of its own", () => {
		/** A stepper that inherits every step, whose own concerns state no domain and no phrase. */
		class InheritingLexicon extends LexiconStepper {
			override cycles: IStepperCycles = { getConcerns: () => ({ phrases: {} }) };
		}
		const stepper = new InheritingLexicon();
		const found = lexiconGaps([{ file: STEPPER_FILE, stepper }], declaredSteps([{ file: STEPPER_FILE, stepper }]));
		expect(found.map(({ finding }) => finding)).toEqual([`${UNPHRASED_STEP}: LexiconStepper.clearTickets`, `${UNPHRASED_STEP}: LexiconStepper.closeTicket`]);
	});
});
