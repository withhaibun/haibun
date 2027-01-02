import { OPTION_CATEGORY } from "../domains/base-options.js";
import { MADE_HERE } from "../domains/record-identity.js";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { AStepper, keepsNothing, keepsPath, type IHasOptions, type IStepperCycles } from "../steps/domains/stepper.js";
import { OK } from "../domains/protocol.js";
import { stringOrError } from "../domains/util.js";
import { Access, LinkRelations } from "../domains/resources.js";
import { WRITE_VERB } from "../records/domains/unit.js";
import type { TList } from "../domains/lists.js";
import {
	ADDRESS_READ,
	addressReads,
	ACTUALITY_CONTRACT,
	actualityContracts,
	FIRST_SENTENCE_WORDS,
	LONG_FIRST_SENTENCE,
	longFirstSentences,
	COMPARATOR_NAME,
	DECLARED_STEPS,
	declaredSteps,
	LIST_OPERATION,
	listOperations,
	MODIFIER_DOMAIN,
	modifierRestatements,
	PROSE_COMMA,
	QUALIFIER_DOMAIN,
	qualifierRestatements,
	accessLevelRestatements,
	STATED_ACCESS_LEVEL,
	RESTATED_MODIFIER,
	RESTATED_QUALIFIER,
	RESTATED_TIME_LIMIT,
	REPOSITORY_FILE,
	RESERVED_OPERATOR,
	stepCount,
	UNDECLARED_EFFECT,
	undeclaredEffects,
	UNDECLARED_LIST,
	undeclaredLists,
	UNINDEXED_FILTER,
	unindexedFilters,
	checkAnswers,
	CHECK_ANSWER,
	recordTexts,
	RECORD_TEXT,
	UNUSED_SELECTION,
	misnamedWriters,
	OWN_PRODUCTS,
	ownProducts,
	UNDECLARED_WRITER,
	UNNAMED_WRITER,
	UNWRITING_WRITER,
	UNEXERCISED,
	unexercised,
	ungrammaticalPatterns,
	UNNAMED_DOMAIN,
	UNPHRASED_STEP,
	UNUSED_PHRASE,
	lexiconGaps,
	misstatedFiles,
	unstatedPathOptions,
	PATHLESS_FILES,
	UNSTATED_FILES,
	UNJUDGED_PATH,
	UNSTATED_PATH_OPTION,
} from "./step-rules.js";
import { CountedFields } from "../domains/counted-pages.js";
import { OUTSIDE_ACTION } from "../domains/vocabularies.js";
import { gitEnv } from "../adapters/listed-files.js";
import { STATEMENT_BINDING_PATTERN, VALUE_BINDING_PATTERN } from "../steps/domains/binding.js";
import { CONJUNCTION_PATTERN, DISJUNCTION_PATTERN, IMPLICATION_PATTERN } from "../steps/domains/connectives.js";
import { TEST_STEP } from "./test-step.js";
import { recordChange, relationChange } from "../steps/domains/contract.js";
import { declareSteps, READING } from "../steps/domains/stepper.js";
import { declareDomain } from "../domains/declared-at.js";
import { QUALIFIER, qualifierPattern } from "../domains/qualifiers.js";
import { MODIFIER_USE, withModifiers } from "../domains/modifiers.js";
import { DOMAIN_ACCESS_LEVEL, DOMAIN_FILE_PATH, DOMAIN_LINK, DOMAIN_STORE_NAME } from "../domains/domains.js";
import { READ_FILES_ACTION, WRITE_FILES_ACTION } from "../domains/storage-port.js";
import { EVERY_ACTION, READS_NOTHING_ITSELF } from "../domains/actions.js";

/** What each demo step needs: an action, which a test doesn't gate. */
const ACTS = { capability: "DemoStepper:act", description: TEST_STEP, action: () => OK };
const STEPPER_FILE = "modules/demo/src/demo-stepper.ts";

class DemoStepper extends AStepper {
	description = "Steps whose patterns the rules read";
	steps = declareSteps({
		openStore: { gwta: "open the store", ...ACTS },
		openKey: { gwta: "open a key", contract: { products: "key" }, ...ACTS },
		readStore: { description: TEST_STEP, gwta: "show the store", contract: {}, readsAt: Access.unrestricted, action: () => OK },
		watchEvery: { gwta: "watch every {seconds: number} seconds", ...ACTS },
		fetchPage: { gwta: "fetch page {page: string}", ...ACTS },
		fetchPageAgain: { gwta: "fetch page {page: string} again", ...ACTS },
		fetchAnyPage: { gwta: "fetch any page {page: string}", ...ACTS },
		fetchOther: { gwta: "fetch {page: string} {other: string}", ...ACTS },
		fetchPageTwice: { gwta: "fetch page {page: string} twice", ...ACTS },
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
			"DemoStepper.fetchPageTwice",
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
		firstRows: { description: TEST_STEP, gwta: "show the first {n: number} rows", readsAt: Access.unrestricted, contract: { products: "rows" }, action: () => OK },
		rowsMatching: { description: TEST_STEP, gwta: "show rows matching {text: string}", readsAt: Access.unrestricted, contract: { products: "counted" }, action: () => OK },
		rowsSince: { description: TEST_STEP, gwta: "show rows since {at: date}", readsAt: Access.unrestricted, contract: { products: "listed" }, action: () => OK },
		linesFromTo: {
			description: TEST_STEP,
			gwta: "show lines from {from: number} to {to: number}",
			readsAt: Access.unrestricted,
			contract: { products: "names" },
			action: () => OK,
		},
		showTally: { description: TEST_STEP, gwta: "show the tally", readsAt: Access.unrestricted, contract: { products: "tally" }, action: () => OK },
		showIndividual: { description: TEST_STEP, gwta: "show the individual", readsAt: Access.unrestricted, contract: { products: "individual" }, action: () => OK },
		showReport: { description: TEST_STEP, gwta: "show the report", readsAt: Access.unrestricted, contract: { products: "report" }, action: () => OK },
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

/** Declares checks whose products hold a boolean at some depth, one whose products hold a counted list, and a read whose products hold one. */
class CheckingStepper extends AStepper {
	description = "Steps that check";
	cycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({
					selectors: ["answered"],
					schema: z.object({ verified: z.boolean(), links: z.array(z.object({ signed: z.boolean().optional() })) }),
					description: "An answer as a field",
				}),
				declareDomain({ selectors: ["found"], schema: z.object({ rows: z.array(z.string()), ...CountedFields }), description: "What a check counted" }),
			],
		}),
	};
	steps = declareSteps({
		answers: { gwta: "it is verified", ...ACTS, contract: { actionType: OUTSIDE_ACTION.check, products: "answered" } },
		finds: { gwta: "it is counted", ...ACTS, contract: { actionType: OUTSIDE_ACTION.check, products: "found" } },
		reads: { gwta: "read whether it is", ...ACTS, contract: { products: "answered" } },
	});
}

describe("the steps that check", () => {
	it("are flagged for each boolean their products hold, at any depth, and not for a count that stopped at its ceiling", () => {
		const found = checkAnswers([{ file: "checking-stepper.ts", stepper: new CheckingStepper() }]);
		expect(found.map(({ finding }) => finding)).toEqual([`${CHECK_ANSWER}: CheckingStepper.answers (verified)`, `${CHECK_ANSWER}: CheckingStepper.answers (links.signed)`]);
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
					topology: { persistedAs: "Note", identity: MADE_HERE, accessLevel: Access.confidential, id: "id", properties: { id: LinkRelations.IDENTIFIER.rel } },
				}),
				declareDomain({ selectors: ["draft"], schema: z.object({ id: z.string() }), description: "A note that isn't stored" }),
			],
		}),
	};
	steps = declareSteps({
		writtenByDispatch: { gwta: "note {id: string} through dispatch", contract: { products: "note", written: WRITE_VERB.create }, ...ACTS },
		writtenItself: { gwta: "note {id: string} itself", contract: { products: "note" }, ...ACTS },
		readNote: { gwta: "read note {id: string}", readsRecordsAt: Access.unrestricted, contract: { products: "note" }, ...ACTS },
		draft: { gwta: "draft {id: string}", contract: { products: "draft" }, ...ACTS },
	});
}

/** A stepper of a stored type whose declaration names three steps as its writers, one of which it has under another name. */
class NamedWritersStepper extends AStepper {
	description = "A stepper of a type that names its writers";
	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({
					selectors: ["grant"],
					schema: z.object({ id: z.string() }),
					description: "A stored grant",
					topology: {
						persistedAs: "Grant",
						identity: MADE_HERE,
						writtenByEngine: ["NamedWritersStepper-make", "NamedWritersStepper-describe", "NamedWritersStepper-renamed"],
						accessLevel: Access.confidential,
						id: "id",
						properties: { id: LinkRelations.IDENTIFIER.rel },
					},
				}),
			],
		}),
	};
	steps = declareSteps({
		make: { gwta: "grant {id: string}", contract: { products: "grant", written: WRITE_VERB.create }, ...ACTS },
		describe: { gwta: "describe grant {id: string}", contract: { products: "grant", changes: [] }, ...ACTS },
		withdraw: { gwta: "withdraw grant {id: string}", contract: { changes: [{ persistedAs: "Grant", key: "revoked" }] }, ...ACTS },
		note: { gwta: "note {id: string}", contract: { changes: [recordChange("Note")] }, ...ACTS },
	});
}

describe("the steps that a type names as its writers", () => {
	it("are the steps whose contracts state that they write it", () => {
		const stepper = new NamedWritersStepper();
		const found = misnamedWriters([{ stepper }], declaredSteps([{ file: STEPPER_FILE, stepper }]));
		expect(found.map(({ finding }) => finding)).toEqual([
			`${UNWRITING_WRITER}: NamedWritersStepper-describe of Grant`,
			`${UNNAMED_WRITER}: NamedWritersStepper-withdraw of Grant`,
			`${UNDECLARED_WRITER}: NamedWritersStepper-renamed of Grant`,
		]);
	});
});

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
						identity: MADE_HERE,
						accessLevel: Access.confidential,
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
					topology: { persistedAs: "Note", identity: MADE_HERE, accessLevel: Access.confidential, id: "id", properties: { id: LinkRelations.IDENTIFIER.rel } },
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
	it("finds a step whose description begins with a sentence too long to choose the step by, and counts a code span as one word", () => {
		const described = (description: string) => {
			class DescribedStepper extends AStepper {
				description = "A stepper whose step has the description given";
				steps = declareSteps({ shown: { exact: "shown", description, contract: {}, readsAt: Access.unrestricted, action: () => OK } });
			}
			return longFirstSentences([{ file: STEPPER_FILE, stepper: new DescribedStepper() }]);
		};
		const most = Array(FIRST_SENTENCE_WORDS).fill("word").join(" ");
		expect(described(`${most}. ${most} more.`)).toEqual([]);
		expect(
			described(
				`Shows \`a b c d\` ${Array(FIRST_SENTENCE_WORDS - 2)
					.fill("word")
					.join(" ")}.`,
			),
		).toEqual([]);
		expect(described(`${most} more.`)).toEqual([{ file: STEPPER_FILE, finding: `${LONG_FIRST_SENTENCE}: DescribedStepper.shown` }]);
	});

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

describe("a waypoint about a record", () => {
	it("is flagged where it finds the record by its own text parameter, and not where the parameter is a reference or names another field", () => {
		const repository = mkdtempSync(join(tmpdir(), "haibun-step-record-text-"));
		try {
			execFileSync("git", ["init", "-q"], { cwd: repository, env: gitEnv() });
			mkdirSync(join(repository, "tests/features"), { recursive: true });
			const lines = [
				'waypoint {call: text} is open with whose "id" is "{call}", some c in calls is passes',
				"waypoint {call} is closed with whose id is {call}, some c in calls is passes",
				'waypoint {call: call-ref} is held with whose "id" is "{call}", some c in calls is passes',
				'waypoint {name: text} is called with whose "called" is "{name}", some c in calls is passes',
			];
			writeFileSync(join(repository, "tests/features/a.feature"), `Feature: A\n${lines.join("\n")}\n`);
			expect(recordTexts(repository).map(({ finding }) => finding)).toEqual([`${RECORD_TEXT}: {call: text} is open`, `${RECORD_TEXT}: {call} is closed`]);
		} finally {
			rmSync(repository, { recursive: true, force: true });
		}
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

/** Steps that take a level in a slot of their own, in a domain core declares and in a domain of this stepper, beside the qualifier's own step and steps that take no level. */
class LevelStepper extends AStepper {
	description = "Steps that take an access level";
	cycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({ selectors: ["read-level"], schema: z.enum([Access.confidential, Access.unrestricted, "all"]), description: "The level of a read" }),
				declareDomain({ selectors: ["group-level"], schema: z.enum([Access.unrestricted, Access.confidential]), description: "The level of a group's records" }),
				declareDomain({ selectors: ["thinking-level"], schema: z.enum(["low", "high"]), description: "A level that isn't an access level" }),
				declareDomain({ selectors: ["visibility"], schema: z.enum([Access.unrestricted, "hidden"]), description: "Values of which one isn't an access level" }),
			],
		}),
	};
	steps = declareSteps({
		atAccess: { gwta: qualifierPattern(QUALIFIER.atAccess), ...ACTS, contract: { changes: [] } },
		readAt: { gwta: "read {id: text} with access {accessLevel: read-level}", ...ACTS },
		exportAt: { gwta: `export to {path: text} with access {accessLevel: ${DOMAIN_ACCESS_LEVEL}}`, ...ACTS },
		createGroup: { gwta: "create group {name: text} at {level: group-level}", ...ACTS },
		think: { gwta: "think at {thinking: thinking-level}", ...ACTS },
		show: { gwta: "show {id: text} with {visibility: visibility}", ...ACTS },
		writeAt: { gwta: `write {id: text} at {level: ${QUALIFIER.atAccess.domain}}`, ...ACTS },
	});
}

describe("an access level", () => {
	it("is flagged in a slot of a step that isn't a qualifier's, in core's domain of a read's level and in each declared domain whose values are all access levels, and not where a qualifier's domain is already flagged", () => {
		const steppers = [{ file: STEPPER_FILE, stepper: new LevelStepper() }];
		const found = accessLevelRestatements(steppers, declaredSteps(steppers));
		expect(keysOf(found, STATED_ACCESS_LEVEL)).toEqual(["LevelStepper.readAt (read-level)", "LevelStepper.exportAt (access-level)", "LevelStepper.createGroup (group-level)"]);
	});
});

/** Steps that take a path of the host or require an action of its files: some take and require both, and the others one alone. Its options name paths. */
class PathStepper extends AStepper implements IHasOptions {
	description = "Steps that take a path of the host";
	options = {
		KEY_DIRECTORY: { base: OPTION_CATEGORY.run, desc: "where the keys are kept", parse: stringOrError, keeps: keepsPath },
		SEEDS: { base: OPTION_CATEGORY.run, desc: "a directory of records", parse: stringOrError, keeps: keepsNothing },
		CACHE_DIR: { base: OPTION_CATEGORY.run, desc: "what is kept between runs", parse: stringOrError },
		STORE: { base: OPTION_CATEGORY.run, desc: "the directory of the store", parse: stringOrError },
		PORT: { base: OPTION_CATEGORY.run, desc: "the port", parse: stringOrError },
	};
	steps = declareSteps({
		list: { gwta: `list {where: ${DOMAIN_FILE_PATH}}`, ...ACTS, capability: READ_FILES_ACTION },
		copy: { gwta: `copy {what: text} to {where: ${DOMAIN_FILE_PATH}}`, ...ACTS, alsoRequires: [WRITE_FILES_ACTION] },
		hold: { gwta: `hold the key in {where: ${DOMAIN_FILE_PATH}}`, ...ACTS, capability: EVERY_ACTION },
		remove: { gwta: `remove( the file at {where: ${DOMAIN_FILE_PATH}})?`, ...ACTS },
		open: { gwta: `open {what: ${DOMAIN_FILE_PATH} | text}`, ...ACTS, alsoRequires: [READ_FILES_ACTION] },
		read: { gwta: "read the log {where: text}", ...ACTS, alsoRequires: [READ_FILES_ACTION] },
		name: { gwta: "name {what: text}", ...ACTS },
	});
}

describe("a path of the host", () => {
	const steppers = [{ file: STEPPER_FILE, stepper: new PathStepper() }];
	it("is flagged in a step that requires no action of the host's files itself, in one that requires an action and takes no path, and in one that takes it as one of several domains", () => {
		const found = misstatedFiles(steppers);
		expect(keysOf(found, UNSTATED_FILES)).toEqual(["PathStepper.hold", "PathStepper.remove"]);
		expect(keysOf(found, PATHLESS_FILES)).toEqual(["PathStepper.read"]);
		expect(keysOf(found, UNJUDGED_PATH)).toEqual(["PathStepper.open {what}"]);
	});

	it("is flagged in an option, by its name or its description, that doesn't state what the instance keeps there", () => {
		expect(keysOf(unstatedPathOptions(steppers), UNSTATED_PATH_OPTION)).toEqual(["PathStepper.CACHE_DIR", "PathStepper.STORE"]);
	});
});

/** Steps that take an address: a check and a read. */
class AddressStepper extends AStepper {
	description = "Steps that take an address";
	steps = declareSteps({
		check: { gwta: `the site at {address: ${DOMAIN_LINK}} responds`, ...ACTS, contract: { actionType: OUTSIDE_ACTION.check, changes: [] } },
		show: { gwta: `the site at {address: ${DOMAIN_LINK}} shows {what: text}`, description: TEST_STEP, readsAt: Access.unrestricted, contract: {}, action: () => OK },
		list: { gwta: "the sites", description: TEST_STEP, readsAt: Access.unrestricted, contract: {}, action: () => OK },
	});
}

describe("a step that takes an address", () => {
	let repository = "";
	const write = (file: string, text: string) => {
		mkdirSync(dirname(join(repository, file)), { recursive: true });
		writeFileSync(join(repository, file), text);
	};
	beforeEach(() => {
		repository = mkdtempSync(join(tmpdir(), "haibun-step-address-"));
	});
	afterEach(() => rmSync(repository, { recursive: true, force: true }));

	it("isn't a read where a module its stepper's composition root imports opens a connection, and may be one where none does", () => {
		const flagged = () => keysOf(addressReads(repository, [{ file: STEPPER_FILE, stepper: new AddressStepper() }]), ADDRESS_READ);
		write(STEPPER_FILE, 'import { sites } from "./root.js";\n');
		write("modules/demo/src/root.ts", 'export { sites } from "./adapters/sites.js";\n');
		write("modules/demo/src/adapters/sites.ts", 'import { readFileSync } from "node:fs";\n');
		expect(flagged()).toEqual([]);
		write("modules/demo/src/adapters/sites.ts", 'import { statedFetch } from "@haibun/core/lib/transport/adapters/endpoint-fetch.js";\n');
		expect(flagged()).toEqual(["AddressStepper.show"]);
	});

	it("states the Action type of what it does outside the store, whether it reads or writes, where its stepper's file reaches outside", () => {
		class Moving extends AddressStepper {
			override steps = { ...new AddressStepper().steps, ...declareSteps({ move: { gwta: "move the site", ...ACTS, contract: { changes: [recordChange("Site")] } } }) };
		}
		const flagged = () => keysOf(undeclaredEffects(repository, [{ file: STEPPER_FILE, stepper: new Moving() }]), UNDECLARED_EFFECT);
		write(STEPPER_FILE, 'import { readFileSync } from "node:fs";\n');
		expect(flagged()).toEqual([]);
		write(STEPPER_FILE, 'import { request } from "node:https";\n');
		expect(flagged()).toEqual(["Moving.show", "Moving.list", "Moving.move"]);
	});
});

/** Steps that end with a modifier's own group, and steps that state a modifier's condition, or a time limit, in another form. */
class ModifierStepper extends AStepper {
	description = "Steps that state a modifier's condition";
	steps = declareSteps({
		recall: { gwta: withModifiers("recall {record: text}", { because: MODIFIER_USE.required }), ...ACTS },
		delegate: { gwta: withModifiers("delegate to {controller: text}", { until: MODIFIER_USE.required, allowing: MODIFIER_USE.required }), ...ACTS },
		fetch: { gwta: withModifiers("fetch {id: text}", { as: MODIFIER_USE.optional, at: MODIFIER_USE.optional }), ...ACTS },
		stopNow: { gwta: "stop because {reason: reason} now", ...ACTS },
		outOfOrder: { gwta: "share {id: text} until {expires: expiry} allowing {actions: allowed-actions}", ...ACTS },
		expiring: { gwta: "invite {who: text} expiring {expires: expiry}", ...ACTS },
		propose: { gwta: "propose {what: text} because {rationale: text}", ...ACTS },
		deny: { gwta: "deny {what: text} with reason {reason: text}", ...ACTS },
		count: { gwta: "count {reason: number} of {what: text}", ...ACTS },
		optionalFormat: { gwta: "list {what: text}( as {format: text})?", ...ACTS },
		connect: { gwta: "connect to {what: text} at {endpoint: link}", ...ACTS },
		serve: { gwta: "serve files at {where: route}", ...ACTS },
		untilGone: { gwta: "until {when: date} is past", ...ACTS },
		waitWithin: { gwta: "wait for {what: text} within {seconds: number} seconds", ...ACTS },
		endWithin: { gwta: "end {what: text} within {limit: duration}", ...ACTS },
		until: {
			capability: READS_NOTHING_ITSELF,
			gwta: "until {statements: statement} within {duration: duration}",
			reading: READING.until,
			description: TEST_STEP,
			contract: { changes: [] },
		},
		withinHops: { gwta: "relate {what: text} within {depth: number} hops", ...ACTS },
	});
}

describe("the modifiers", () => {
	const found = modifierRestatements(declaredSteps([{ file: STEPPER_FILE, stepper: new ModifierStepper() }]));

	it("flag a slot that takes a modifier's domain in the middle of a pattern, out of the registry's order, or under another phrase", () => {
		expect(keysOf(found, MODIFIER_DOMAIN)).toEqual(["ModifierStepper.stopNow (reason)", "ModifierStepper.outOfOrder (expiry)", "ModifierStepper.expiring (expiry)"]);
	});

	it("flag a modifier's phrase before a slot that has its slot's name or takes the domain its own narrows, a slot under any words that has its slot's name and takes that domain, and not a pattern's opening word or a slot of an unrelated domain", () => {
		expect(keysOf(found, RESTATED_MODIFIER)).toEqual([
			"ModifierStepper.propose (because)",
			"ModifierStepper.deny (because)",
			"ModifierStepper.optionalFormat (as)",
			"ModifierStepper.connect (at)",
		]);
	});

	it("flag a time limit outside the step that reads until, and not a limit that isn't a length of time", () => {
		expect(keysOf(found, RESTATED_TIME_LIMIT)).toEqual(["ModifierStepper.waitWithin", "ModifierStepper.endWithin"]);
	});

	it("admit each modifier's own group at a pattern's end in the registry's order", () => {
		expect(found, "recall, delegate and fetch end with their modifiers' groups").toHaveLength(9);
	});
});

/** Steps whose patterns the flat grammar reads: those that hold a construct the grammar keeps for itself, those that state a connective, and the patterns whose
 *  comma separates two of the pattern's arguments, which is where a qualifier's phrase writes one. */
class GrammarStepper extends AStepper {
	description = "Patterns read against the flat grammar";
	steps = declareSteps({
		givenName: { gwta: "given {name: text} as {value: text}", ...ACTS },
		proseClause: { gwta: "probe {thing: text}, since its run was revoked", ...ACTS },
		atMost: { gwta: "show the thing {thing: text} is at most {count: number}", ...ACTS },
		qualifierAtStore: { gwta: qualifierPattern(QUALIFIER.atStore), ...ACTS },
		whereAction: { gwta: "where {condition: text}, {action: text}", ...ACTS },
		wheneverAction: { gwta: "whenever {condition: text}, {action: text}", ...ACTS },
		allOf: { gwta: "all of {statements: text}", ...ACTS },
		anyOf: { gwta: "any of {statements: text}", ...ACTS },
		setName: { gwta: "set {name: text} to {value: text}", ...ACTS },
		composeName: { gwta: "compose {name: text} with {value: text}", ...ACTS },
		valueBinding: { gwta: VALUE_BINDING_PATTERN, ...ACTS },
		statementBinding: { gwta: STATEMENT_BINDING_PATTERN, ...ACTS },
		ifPresent: { gwta: "if present, {action: text}", ...ACTS },
		sendBoth: { gwta: "send {subject: text} and {body: text}", ...ACTS },
		sendEither: { gwta: "send {subject: text} or else {body: text}", ...ACTS },
		sendThen: { gwta: "send {subject: text} then {body: text}", ...ACTS },
		orderly: { gwta: "show the land of {thing: text}", ...ACTS },
		conjunction: { capability: READS_NOTHING_ITSELF, gwta: CONJUNCTION_PATTERN, reading: READING.allOf, description: TEST_STEP, contract: { changes: [] } },
		disjunction: { capability: READS_NOTHING_ITSELF, gwta: DISJUNCTION_PATTERN, reading: READING.anyOf, description: TEST_STEP, contract: { changes: [] } },
		implication: { capability: READS_NOTHING_ITSELF, gwta: IMPLICATION_PATTERN, reading: READING.ifThen, description: TEST_STEP, contract: { changes: [] } },
		rolledWheel: { gwta: "wheel {deltaY: number} over {target: text} at {across: text},{down: text}", ...ACTS },
		lessThan: { gwta: "variable {thing: text} is less than {value: text}", compares: { part: "value", operator: "lt" }, ...ACTS },
		refused: {
			capability: READS_NOTHING_ITSELF,
			gwta: "{statements: statement} is refused( lacking {action: step-action})?",
			reading: READING.refused,
			description: TEST_STEP,
			contract: { changes: [] },
		},
		refusedProbe: { gwta: "probe {thing: text} is refused", ...ACTS },
	});
}
const grammar = () => declaredSteps([{ file: STEPPER_FILE, stepper: new GrammarStepper() }]);

describe("a pattern read against the flat grammar", () => {
	it("flags a pattern that holds an operator the grammar reserves, a connective, a comma between words, and a comparator name it evaluates itself", () => {
		const found = ungrammaticalPatterns(grammar());
		expect(
			keysOf(found, RESERVED_OPERATOR),
			"the binding, the refused clause and the connectives are the grammar's own constructs, and the step that reads each states it",
		).toEqual([
			"GrammarStepper.givenName (given)",
			"GrammarStepper.whereAction (where, which `if … then` states)",
			"GrammarStepper.wheneverAction (whenever, which `if … then` states)",
			"GrammarStepper.allOf (all of, which `and` states)",
			"GrammarStepper.anyOf (any of, which `or` states)",
			"GrammarStepper.setName (set, which `given … as` states)",
			"GrammarStepper.composeName (compose, which `given … as` states)",
			"GrammarStepper.ifPresent (if, which `if … then` states)",
			"GrammarStepper.sendBoth (and)",
			"GrammarStepper.sendEither (or)",
			"GrammarStepper.sendThen (then)",
			"GrammarStepper.refusedProbe (is refused)",
		]);
		expect(keysOf(found, PROSE_COMMA), "a comma before a word punctuates prose, which an evaluable fragment holds none of").toEqual([
			'GrammarStepper.proseClause (before "since")',
		]);
		expect(keysOf(found, COMPARATOR_NAME), "`is at most` is a comparison the grammar reads, and the step declares no comparison").toEqual(["GrammarStepper.atMost (is at most)"]);
		expect(found, "a qualifier's phrase, a control's argument comma, and a step that declares the comparison its pattern states are each read").toHaveLength(14);
	});
});

/** A persisted domain whose concerns state no common noun, registered by two steppers. */
const QUEUE_DOMAIN = declareDomain({
	selectors: ["queue"],
	schema: z.object({ id: z.string() }),
	description: "A stored queue",
	topology: { persistedAs: "Queue", identity: MADE_HERE, accessLevel: Access.confidential, id: "id", properties: { id: LinkRelations.IDENTIFIER.rel } },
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
					topology: { persistedAs: "Ticket", identity: MADE_HERE, accessLevel: Access.confidential, id: "id", properties: { id: LinkRelations.IDENTIFIER.rel } },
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
