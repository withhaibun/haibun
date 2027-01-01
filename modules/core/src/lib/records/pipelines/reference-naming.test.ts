/**
 * The read of what names a record the store holds as a reference: the records that reach it with their relation, the document the link that
 * named it names, whether the store holds that document, and whether the feature that read the link still runs. A plan is read as a document
 * is, so the references and the Readings are the ones a reading writes.
 */
import { MADE_HERE } from "../../domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { declareDomain } from "../../domains/declared-at.js";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { OPEN_TEST_LEVELS, storeOfDomains } from "../../test/declared-types.js";
import { Access, ACCESS_BROADEST_FIRST, LinkRelations, PersistedVertexSchema } from "../../domains/resources.js";
import { readingDomainDefinition } from "../../domains/resource-domains.js";
import { seqPathDomainDefinition } from "../../actuality/domains/seq-path.js";
import { EVENT_TYPE, RECORDED_STATUS } from "../../domains/protocol.js";
import { writeStepRecord } from "../../test/actuality-records.js";
import { REFUSAL_CAUSE, causeSaid } from "../../domains/refusal.js";
import { SCHEMA_DESCRIPTION } from "../../domains/vocabularies.js";
import type { TLinkVocabulary } from "../../mdld/domains/typed-links.js";
import { readTypedLinks } from "./discourse-writes.js";
import { readTaskStates, type TTaskStatesPorts } from "./task-states.js";
import { directStaleRecordsPorts } from "../../test/stale-records-ports.js";

const TASK = "Task";
const DOCUMENT = "Document";
const AT = "2026-12-18T00:00:00.000Z";
const PLAN = { label: DOCUMENT, id: "docs/plan.md" };
const LANES = { persistedAs: DOCUMENT, id: "docs/completed/lanes.md" };
/** The record of the feature that reads the plan, and of the step of it that reads it. */
const FEATURE = "1700000000000-1.0.1.0";
const STEP = "1700000000000-1.0.1.1.2";
const Identified = PersistedVertexSchema.extend({ id: z.string() });
const TASK_FIELDS: Record<string, string> = {
	[LinkRelations.NAME.rel]: "name",
	[SCHEMA_DESCRIPTION]: "description",
	[LinkRelations.ACTION_STATUS.rel]: "actionStatus",
	[LinkRelations.PART_OF.rel]: LinkRelations.PART_OF.rel,
};
const DOMAINS = [
	declareDomain({
		selectors: ["task"],
		schema: Identified.extend({ name: z.string(), description: z.string().optional(), actionStatus: z.string(), generatedAtTime: z.string() }),
		description: "A task a plan's row declares.",
		topology: {
			persistedAs: TASK,
			identity: MADE_HERE,
			id: "id",
			accessLevel: [Access.confidential, Access.unrestricted],
			properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel, actionStatus: LinkRelations.ACTION_STATUS.rel },
			edges: {
				[LinkRelations.REQUIRES.rel]: { rel: LinkRelations.REQUIRES.rel, range: TASK, reference: true },
				[LinkRelations.PART_OF.rel]: { rel: LinkRelations.PART_OF.rel, range: TASK, reference: true },
			},
		},
	}),
	declareDomain({
		selectors: ["document"],
		schema: Identified.extend({ text: z.string(), generatedAtTime: z.string() }),
		description: "A document, whose id is its path.",
		topology: { persistedAs: DOCUMENT, identity: MADE_HERE, id: "id", accessLevel: [Access.confidential, Access.unrestricted], properties: { id: LinkRelations.IDENTIFIER.rel } },
	}),
	readingDomainDefinition,
	seqPathDomainDefinition,
];
const TYPES = new Set([TASK, DOCUMENT]);
const vocab: TLinkVocabulary = {
	relRange: (rel) => Object.values(LinkRelations).find((e) => e.rel === rel && !(e as { abstract?: boolean }).abstract)?.range,
	isType: (name) => TYPES.has(name),
	types: () => [...TYPES],
	typeOf: (name) =>
		TYPES.has(name)
			? { levels: ACCESS_BROADEST_FIRST, id: "id", instrumentation: false, fieldOf: (term) => (name === TASK ? TASK_FIELDS[term] : undefined), rangeOf: () => undefined }
			: undefined,
	locatedAt: (location) => ({ persistedAs: DOCUMENT, id: location }),
};
/** A plan of three rows: a parent and the row it holds, and another row, where the parent and the other row each require a row of another
 *  document that the store doesn't hold. */
const PLAN_TEXT = [
	'- [ ] <a id="Task:parent"></a> **Parent** [Starts when:requires](completed/lanes.md#Task:lane-mdld)',
	'  - [ ] <a id="Task:child"></a> **Child**',
	'- [ ] <a id="Task:other"></a> **Other** [Starts when:requires](completed/lanes.md#Task:lane-mdld)',
].join("\n");

/** A store that holds the plan and the record of the feature reading it at `status`, with the plan read by the feature's step. */
async function planRead(status: string, held: { lanes: boolean } = { lanes: false }) {
	const store = storeOfDomains(DOMAINS, OPEN_TEST_LEVELS);
	if (held.lanes) await store.merge({ "@type": DOCUMENT, id: LANES.id, text: "The lanes.", generatedAtTime: AT, accessLevel: Access.unrestricted });
	await store.merge({ "@type": DOCUMENT, id: PLAN.id, text: PLAN_TEXT, generatedAtTime: AT, accessLevel: Access.unrestricted });
	await writeStepRecord(store, FEATURE, Date.parse(AT), { stepText: "the plan", actionStatus: status, actualityLevel: EVENT_TYPE.feature, accessLevel: Access.unrestricted });
	await readTypedLinks(store, vocab, PLAN, PLAN_TEXT, AT, { document: { path: PLAN.id }, seqPath: STEP });
	const ports: TTaskStatesPorts = directStaleRecordsPorts(store, mapDefinitionsToDomains(DOMAINS, resolveOrigin));
	return ports;
}

const task = (id: string) => ({ persistedAs: TASK, id });
const LANE = task("lane-mdld");
const NAMED_BY = [
	{ record: task("parent"), rel: LinkRelations.REQUIRES.rel },
	{ record: task("other"), rel: LinkRelations.REQUIRES.rel },
];

describe("what names a reference", () => {
	it("states each record that names a reference, one through a parent's prerequisite, its document, that it isn't held, and that its feature still runs", async () => {
		const read = await readTaskStates(await planRead(RECORDED_STATUS.running), [task("child"), task("other")]);
		if ("refused" in read) throw new Error(`the read was refused: ${causeSaid(read.refused)}`);
		const cause = { cause: REFUSAL_CAUSE.unheld, ref: LANE, namedBy: NAMED_BY, definedBy: { record: LANES, held: false, featureRuns: true } };
		expect(read.tasks.map(({ id, unresolved }) => [id, unresolved])).toEqual([
			["child", [cause]],
			["other", [cause]],
		]);
		expect(causeSaid(cause)).toBe(
			"this instance has no record Task:lane-mdld, which Task:parent refers to through requires and Task:other refers to through requires; it is declared in Document:docs/completed/lanes.md, and this instance has no record of Document:docs/completed/lanes.md either. The feature that read the link is still running, so one of its later steps may read Document:docs/completed/lanes.md",
		);
	});

	it("states that the feature that read the link no longer runs once it has ended", async () => {
		const read = await readTaskStates(await planRead(RECORDED_STATUS.completed), [task("other")]);
		if ("refused" in read) throw new Error(`the read was refused: ${causeSaid(read.refused)}`);
		expect(read.tasks[0]?.unresolved[0]?.definedBy).toEqual({ record: LANES, held: false, featureRuns: false });
	});

	it("states that the store holds the document that declares the reference, where it holds it", async () => {
		const read = await readTaskStates(await planRead(RECORDED_STATUS.running, { lanes: true }), [task("other")]);
		if ("refused" in read) throw new Error(`the read was refused: ${causeSaid(read.refused)}`);
		expect(read.tasks[0]?.unresolved[0]?.definedBy).toEqual({ record: LANES, held: true, featureRuns: true });
	});
});
