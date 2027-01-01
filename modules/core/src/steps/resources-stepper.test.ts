import { beforeAll, describe, it, expect, beforeEach } from "vitest";
import ResourcesStepper, { anchorChangedRefusal, anchorSaid, citationsNoLongerResolveRefusal } from "./resources-stepper.js";
import Haibun from "./haibun-stepper.js";
import { getDefaultWorld, getTestWorldWithOptions, personCall, testWithWorld, warmPipeline } from "../lib/test/lib.js";
import { inTestCallOf, inTestStep } from "../lib/test/declared-types.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import {
	Access,
	AnnotationListSchema,
	BODY_LABEL,
	CONCEPT_LABEL,
	LinkRelations,
	NOTE_LABEL,
	READING_LABEL,
	SEQ_PATH_LABEL,
	SPECIFIC_RESOURCE_LABEL,
	TAGGING_LABEL,
} from "../lib/domains/resources.js";
import { MEDIA_TYPE } from "../lib/domains/media-types.js";
import { setPrincipal } from "../lib/pipelines/principal.js";
import { type TWorld } from "../lib/actuality/domains/world.js";
import { itemAt } from "../lib/domains/item-at.js";
import { HYPERMEDIA } from "../lib/domains/protocol.js";
import { registerDomains } from "../lib/domains/domains.js";
import { EARL_LABEL, EARL_MODE, earlDomainDefinitions } from "../lib/domains/earl.js";
import { callerAt, runAsInstance, runInCall } from "../lib/domains/capability-context.js";
import { EVERY_ACTION } from "../lib/domains/actions.js";
import { OA_TAGGING } from "../lib/domains/vocabularies.js";
import { referenceTo } from "../lib/records/domains/unit.js";
import { readUpTo, recordOf } from "../lib/records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "../lib/domains/hypermedia.js";
import { passageFoundInBodiesRefusal } from "../lib/records/pipelines/anchor-digests.js";
import { passageOfMissingRecordRefusal } from "../lib/records/pipelines/discourse-writes.js";
import { AccessQuery } from "../lib/domains/access-levels.js";
import { PRINCIPAL_LABEL } from "../lib/domains/record-labels.js";

beforeAll(warmPipeline);

describe("ResourcesStepper note (reply-threaded)", () => {
	let stepper: ResourcesStepper;
	let world: TWorld;

	beforeEach(async () => {
		stepper = new ResourcesStepper();
		world = getDefaultWorld() as TWorld;
		setPrincipal(world, "did:site:0");
		await stepper.setWorld(world, [stepper]);
		// The world declares the stepper's types, as a run does, so its store reads the records a note writes.
		registerDomains(world, [stepper.cycles.getConcerns?.().domains ?? []]);
	});

	it("note creates an individual and a narrate (reply) edge that grounds it", async () => {
		const store = world.shared.getStore();
		await store.merge({ "@type": "Letter", id: "letter-1", subject: "Test", accessLevel: Access.confidential });

		const result = await inTestStep("0.1", () => stepper.steps.note.action({ label: "Letter", id: "letter-1", text: "A note" }));
		expect(result.ok).toBe(true);
		const noteId = result.products?.noteId as string;
		expect(noteId).toBeTruthy();

		// narrate is a sub-property of inReplyTo: it grounds the note and threads it on its subject.
		const replyQuads = await store.query({ subject: noteId, predicate: LinkRelations.NARRATE.rel });
		expect(replyQuads.length).toBe(1);
		expect(itemAt(replyQuads, 0).object).toBe("letter-1");
	});

	it("a top-level note's conversation root is the subject it is about", async () => {
		const store = world.shared.getStore();
		await store.merge({ "@type": "Letter", id: "letter-1", subject: "Test", accessLevel: Access.confidential });

		const result = await inTestStep("0.1", () => stepper.steps.note.action({ label: "Letter", id: "letter-1", text: "A note" }));
		expect(result.products?.contextRoot).toBe("letter-1");
	});

	it("a reply's conversation root is walked up the reply chain", async () => {
		const store = world.shared.getStore();
		await store.merge({ "@type": "Letter", id: "root-letter", subject: "Root", accessLevel: Access.confidential });

		const first = await inTestStep("0.1", () => stepper.steps.note.action({ label: "Letter", id: "root-letter", text: "First" }));
		const reply = await inTestStep("0.2", () => stepper.steps.note.action({ label: "Note", id: first.products?.noteId as string, text: "A reply to the first" }));
		expect(reply.products?.contextRoot).toBe("root-letter");
	});
});

describe("ResourcesStepper typed links in a feature's prose", () => {
	const PASSAGE = "Boatbuilding, dye preparation and knot work are practiced ways of doing.";
	/** A world whose store holds the passage as the Body `practice`, which a prose link cites. */
	const PRACTICE = {
		"@type": BODY_LABEL,
		id: "practice",
		content: PASSAGE,
		mediaType: MEDIA_TYPE.markdown,
		generatedAtTime: new Date(0).toISOString(),
		accessLevel: Access.unrestricted,
	};
	const worldHoldingPassage = async () => {
		const world = getTestWorldWithOptions();
		await world.shared.getStore().merge(PRACTICE);
		return world;
	};

	it("states a prose link as a fact about its step, checks that the quoted passage resolves, and reads the statement with its reading", async () => {
		const world = await worldHoldingPassage();
		const feature = ["This scenario demonstrates [a passage:citesAsEvidence](#Body:practice:~:text=Boatbuilding).", "check citations resolve", 'statements with "citesAsEvidence"'];
		const ran = await testWithWorld(world, feature.join("\n"), [Haibun, ResourcesStepper, LogicStepper]);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
		const read = itemAt(ran.featureResults, 0).stepResults.at(-1)?.products;
		expect(read).toMatchObject({
			total: 1,
			statements: [{ subject: { "@type": SEQ_PATH_LABEL }, object: { "@type": SPECIFIC_RESOURCE_LABEL }, reading: { "@type": READING_LABEL } }],
		});
	});

	it("refuses a citation whose quoted passage its source no longer states, once the source is edited", async () => {
		const world = await worldHoldingPassage();
		const cited = await testWithWorld(world, "This scenario demonstrates [a passage:citesAsEvidence](#Body:practice:~:text=Boatbuilding).\ncheck citations resolve", [
			Haibun,
			ResourcesStepper,
			LogicStepper,
		]);
		expect(cited.ok, JSON.stringify(cited.failure)).toBe(true);
		await world.shared.getStore().merge({ ...PRACTICE, content: "Shipwrighting and dye preparation are practiced ways of doing." });
		const stepper = new ResourcesStepper();
		await stepper.setWorld(world, [stepper]);
		const checked = await inTestStep("0.9", () => stepper.steps.checkCitations.action());
		const [anchor] = await readUpTo(world.shared.getStore(), { accessLevel: AccessQuery.all, label: SPECIFIC_RESOURCE_LABEL }, MAX_PAGE_ROWS);
		const said = anchorSaid({ exact: "Boatbuilding" }, String(anchor?.id));
		expect(checked.ok ? undefined : checked.errorMessage).toMatch(citationsNoLongerResolveRefusal([anchorChangedRefusal("practice", said)], 1));
	});

	it("refuses a citation of a passage its source doesn't state, as the citation is read", async () => {
		const world = await worldHoldingPassage();
		const ran = await testWithWorld(world, "This scenario demonstrates [a passage:citesAsEvidence](#Body:practice:~:text=Shipwrighting).\ncheck citations resolve", [
			Haibun,
			ResourcesStepper,
			LogicStepper,
		]);
		expect(ran.failure?.error.message).toMatch(passageFoundInBodiesRefusal({ exact: "Shipwrighting" }, 0, { label: BODY_LABEL, id: "practice" }));
	});

	it("anchors a note to a passage of a record, linking another passage, and as one value dated at its time, and reads each back", async () => {
		const world = await worldHoldingPassage();
		const note = JSON.stringify({ label: BODY_LABEL, id: "practice", exact: "Boatbuilding", text: "Dated.", at: new Date(0).toISOString() });
		const feature = [
			`annotate ${BODY_LABEL} "practice" quoting "Boatbuilding" with "A craft."`,
			`annotate ${BODY_LABEL} "practice" linking "Boatbuilding" to "Boatbuilding" with "The same passage."`,
			`annotate note ${note}`,
			`get annotations for ${BODY_LABEL} "practice"`,
		];
		const ran = await testWithWorld(world, feature.join("\n"), [Haibun, ResourcesStepper, LogicStepper]);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
		const products = itemAt(ran.featureResults, 0).stepResults.at(-1)?.products;
		expect(products?.[HYPERMEDIA.ABOUT], "the record the annotations are about, whose view presents them").toEqual({ persistedAs: BODY_LABEL, id: "practice" });
		const read = AnnotationListSchema.parse(products);
		const targeting = read.annotations.filter(({ rel }) => rel === LinkRelations.TARGET.rel);
		expect(targeting.map(({ body }) => body).sort()).toEqual(["A craft.", "Dated.", "The same passage."]);
		expect(targeting.find(({ body }) => body === "The same passage.")?.links, "the linking note links the other passage").toHaveLength(1);
		// The linking note also links to the passage it links, which is in the same Body.
		expect(read.kinds).toEqual([
			{ type: NOTE_LABEL, rel: LinkRelations.TARGET.rel, total: 3 },
			{ type: NOTE_LABEL, rel: LinkRelations.LINKS_TO.rel, total: 1 },
		]);
	});

	it("tags a passage with a concept at the record's level, attributed to the caller, and reads the tagging back with the passage it quotes", async () => {
		const world = await worldHoldingPassage();
		setPrincipal(world, "did:site:0");
		await world.shared.getStore().merge({ "@type": CONCEPT_LABEL, id: "craft", prefLabel: "craft", accessLevel: Access.unrestricted });
		const tagging = JSON.stringify({ label: BODY_LABEL, id: "practice", exact: "Boatbuilding", concept: "craft" });
		const held = `at least 1, whose "type" is "${TAGGING_LABEL}", whose "exact" is "Boatbuilding", whose "record.hasBody" is "craft", whose "record.attributedTo" is the caller`;
		const feature = [`annotate note ${tagging}`, `annotate note ${tagging}`, `${held}, get annotations for ${BODY_LABEL} "practice"`];
		const ran = await testWithWorld(world, feature.join("\n"), [Haibun, ResourcesStepper, LogicStepper]);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
		const [written, again] = itemAt(ran.featureResults, 0).stepResults.map(({ products }) => products);
		expect(written).toMatchObject({ taggingId: expect.any(String), specificResourceId: expect.any(String) });
		expect(again?.taggingId, "a reader tags a passage with a concept once").toBe(written?.taggingId);
		const read = AnnotationListSchema.parse(itemAt(ran.featureResults, 0).stepResults.at(-1)?.products);
		expect(read.annotations.map(({ type, rel, record }) => ({ type, rel, level: record.accessLevel }))).toEqual([
			{ type: TAGGING_LABEL, rel: LinkRelations.TARGET.rel, level: Access.unrestricted },
		]);
	});

	it("recalls the caller's own tagging by removing it, and keeps another's, which only a person's recall corrects with its invalidatedAtTime", async () => {
		const world = await worldHoldingPassage();
		const [caller, other, third] = ["did:site:0", "did:example:other", "did:example:third"];
		setPrincipal(world, caller);
		// The world declares the stepper's types and the EARL types, as a run does, so its store derives each tagging's id from its key.
		const stepper = new ResourcesStepper();
		await stepper.setWorld(world, [stepper]);
		registerDomains(world, [stepper.cycles.getConcerns?.().domains ?? [], earlDomainDefinitions]);
		const store = world.shared.getStore();
		await store.merge({ "@type": CONCEPT_LABEL, id: "craft", prefLabel: "craft", generatedAtTime: new Date(0).toISOString(), accessLevel: Access.unrestricted });
		const tagged = (tagger: string) =>
			inTestCallOf(callerAt({ held: [EVERY_ACTION], principal: tagger }), () =>
				store.create({
					"@type": TAGGING_LABEL,
					motivatedBy: OA_TAGGING,
					generatedAtTime: new Date(0).toISOString(),
					accessLevel: Access.unrestricted,
					[LinkRelations.TARGET.rel]: referenceTo(BODY_LABEL, "practice"),
					[LinkRelations.HAS_BODY.rel]: referenceTo(CONCEPT_LABEL, "craft"),
					[LinkRelations.ATTRIBUTED_TO.rel]: referenceTo(PRINCIPAL_LABEL, tagger),
				}),
			);
		const [own, another, byPerson] = [await tagged(caller), await tagged(other), await tagged(third)];
		const recallIn = (run: <T>(act: () => Promise<T>) => Promise<T>) => (id: string, seqPath: string) =>
			run(() => inTestStep(seqPath, () => stepper.steps.recallClaim.action({ record: { persistedAs: TAGGING_LABEL, id }, reason: "the passage isn't a craft" })));
		const recall = recallIn(runAsInstance);
		const [removed, asserted] = [(await recall(own, "0.1")).products, (await recall(another, "0.2")).products];
		expect(removed).toEqual({ persistedAs: TAGGING_LABEL, id: own });
		expect(asserted).toMatchObject({ persistedAs: EARL_LABEL.assertion });
		expect(await recordOf(store, TAGGING_LABEL, own, AccessQuery.all)).toBeUndefined();
		expect(await recordOf(store, TAGGING_LABEL, another, AccessQuery.all), "the instance's recall doesn't mark it").not.toHaveProperty("invalidatedAtTime");
		expect(await recordOf(store, EARL_LABEL.assertion, String(asserted?.id), AccessQuery.all), "the instance acting as itself asserts automatically").toMatchObject({
			mode: EARL_MODE.automatic,
		});
		const corrected = (await recallIn((act) => runInCall(personCall(caller, [EVERY_ACTION]), act))(byPerson, "0.3")).products;
		expect(await recordOf(store, TAGGING_LABEL, byPerson, AccessQuery.all)).toMatchObject({ invalidatedAtTime: expect.any(String) });
		expect(await recordOf(store, EARL_LABEL.assertion, String(corrected?.id), AccessQuery.all), "a person's own call asserts manually").toMatchObject({ mode: EARL_MODE.manual });
	});

	it("refuses a tag of a passage of a record the store doesn't hold", async () => {
		const world = await worldHoldingPassage();
		const tagging = JSON.stringify({ label: BODY_LABEL, id: "elsewhere", exact: "Boatbuilding", concept: "craft" });
		const ran = await testWithWorld(world, `annotate note ${tagging}`, [Haibun, ResourcesStepper, LogicStepper]);
		expect(ran.failure?.error.message).toMatch(passageOfMissingRecordRefusal(BODY_LABEL, "elsewhere"));
	});

	it("reads each record that links to a passage by a relation its type declares, a step's citation beside a note, with each kind", async () => {
		const world = await worldHoldingPassage();
		const feature = [
			"This scenario demonstrates [a passage:citesAsEvidence](#Body:practice:~:text=Boatbuilding).",
			`annotate ${BODY_LABEL} "practice" quoting "Boatbuilding" with "A craft."`,
			`get annotations for ${BODY_LABEL} "practice"`,
		];
		const ran = await testWithWorld(world, feature.join("\n"), [Haibun, ResourcesStepper, LogicStepper]);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
		const read = AnnotationListSchema.parse(itemAt(ran.featureResults, 0).stepResults.at(-1)?.products);
		expect(read.kinds.toSorted((a, b) => a.type.localeCompare(b.type))).toEqual([
			{ type: NOTE_LABEL, rel: LinkRelations.TARGET.rel, total: 1 },
			{ type: SEQ_PATH_LABEL, rel: LinkRelations.CITES_AS_EVIDENCE.rel, total: 1 },
		]);
		const cited = read.annotations.find(({ type }) => type === SEQ_PATH_LABEL);
		expect(cited, "the step that cites the passage is read with the passage's quote").toMatchObject({ exact: "Boatbuilding", source: "practice" });
		expect(cited?.body, "a step doesn't state a text of its own").toBeUndefined();
	});
});
