/** A type asked for what its declaration states, a record asked with its type, and a catalog asked for what its types state together. */
import { MAKER } from "../../domains/domain-topology.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { resolveOrigin } from "../../adapters/source-files.js";
import { RECORDED_STATUS } from "../../domains/protocol.js";
import { declareDomain } from "../../domains/declared-at.js";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { buildConcernCatalog } from "../../domains/hypermedia.js";
import { namedByItself } from "../../domains/record-identity.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { AS_COLLECTION, AS_ORDERED_COLLECTION } from "../../domains/vocabularies.js";
import { Access, LinkRelations, RESOURCE_LABEL, type TDomainDefinition, type THypermediaTopology } from "../../domains/resources.js";
import { seqPathDomainDefinition } from "../../actuality/domains/seq-path.js";
import { ConcernCatalogModel, EMPTY_TYPE_REFUSAL, NO_RECORD_ID_REFUSAL, persistedTypeOf, RecordEntity, typeNotDeclaredRefusal } from "./concern-type.js";
import { recordIri } from "./record-iri.js";

const [TASK, WORKER, TOPIC, PERMIT, REVIEW] = ["Task", "Worker", "Topic", "Permit", "Review"];
const MADE = "2026-11-30T12:00:00Z";

/** Returns the declaration of a type `label` whose id field is `key`, with the properties and edges a case gives it. */
const typed = (label: string, { properties = {}, edges = {}, ...rest }: Partial<THypermediaTopology>): TDomainDefinition =>
	declareDomain({
		selectors: [label.toLowerCase()],
		description: label,
		schema: z.object(
			Object.fromEntries(
				[...new Set(["key", "generatedAtTime", ...Object.keys(properties), ...Object.keys(edges)])].map((field) => [
					field,
					field === "key" || field === "generatedAtTime" ? z.string() : z.string().optional(),
				]),
			),
		),
		topology: {
			persistedAs: label,
			identity: namedByItself("key"),
			accessLevel: Access.confidential,
			id: "key",
			properties: { key: LinkRelations.IDENTIFIER.rel, ...properties },
			edges,
			...rest,
		} as THypermediaTopology,
	});

const catalogOf = (...definitions: TDomainDefinition[]) => new ConcernCatalogModel(buildConcernCatalog(mapDefinitionsToDomains(definitions, resolveOrigin), []));
const catalog = catalogOf(
	typed(TASK, {
		properties: { title: LinkRelations.NAME.rel, begins: LinkRelations.START_TIME.rel, room: LinkRelations.CONTEXT.rel },
		edges: {
			worker: { rel: LinkRelations.ATTRIBUTED_TO.rel, range: WORKER, maker: MAKER.source },
			waitsFor: { rel: LinkRelations.REQUIRES.rel, range: TASK },
			about: { rel: LinkRelations.CONTEXT.rel, range: TOPIC },
			anything: { rel: LinkRelations.MENTIONS.rel, range: RESOURCE_LABEL },
		},
	}),
	typed(WORKER, { properties: { title: LinkRelations.NAME.rel } }),
	typed(TOPIC, { properties: { worker: LinkRelations.NAME.rel } }),
	typed(PERMIT, {
		edges: {
			issuedBy: { rel: LinkRelations.FROM_ACTOR.rel, range: WORKER, maker: MAKER.source },
			filedIn: { rel: LinkRelations.TO_ACTOR.rel, range: TOPIC, maker: MAKER.source },
			covers: { rel: LinkRelations.ATTACHMENT.rel, range: TASK },
		},
	}),
	typed(REVIEW, { edges: { checked: { rel: LinkRelations.CONTEXT.rel, range: TASK } }, displayLabel: "checked" }),
);

describe("a type", () => {
	const task = catalog.requireType(TASK);

	it("names its fields by the relation each declares, a property's apart from an edge's", () => {
		expect([task.idField, task.nameField, task.fieldOf(LinkRelations.CONTEXT.rel), task.edgeOf(LinkRelations.CONTEXT.rel)]).toEqual(["key", "title", "room", "about"]);
		expect(task.fields.worker).toBe(LinkRelations.ATTRIBUTED_TO.rel);
		expect(task.properties.worker, "an edge isn't a property").toBeUndefined();
	});

	it("names a field beneath a relation, whatever the field's name", () => {
		expect(task.fieldBeneath(LinkRelations.START_TIME.rel)).toBe("begins");
		expect(task.fieldBeneath(LinkRelations.END_TIME.rel)).toBeUndefined();
	});

	it("names the types along the edges beneath a relation, and the one type an edge reaches unless that is any record", () => {
		expect(task.typesAlong([LinkRelations.INTERVAL_AFTER.rel, LinkRelations.CONTEXT.rel])).toEqual([TASK, TOPIC]);
		expect([task.reachedBy("worker"), task.reachedBy("anything"), task.reachedBy("undeclared")]).toEqual([WORKER, undefined, undefined]);
	});

	it("is refused by its name where the catalog doesn't declare it", () => {
		expect(catalog.type("Ghost")).toBeUndefined();
		expect(() => catalog.requireType("Ghost")).toThrow(typeNotDeclaredRefusal("Ghost"));
		expect(catalog.type(undefined), "no type is stated").toBeUndefined();
		expect(() => catalog.type(""), "a caller without a type states undefined").toThrow(EMPTY_TYPE_REFUSAL);
	});
});

describe("a record with its type", () => {
	const task = { "@type": TASK, key: "t-1", title: "Oil the hinge", generatedAtTime: MADE };

	it("is identified, titled and dated by the fields its type declares", () => {
		const { id, madeAt, name } = catalog.record(task);
		expect([id, madeAt, name]).toEqual(["t-1", Date.parse(MADE), { label: TASK, id: "t-1" }]);
		expect(catalog.record(task).titled()).toBe("Oil the hinge");
	});

	it("is identified by its record IRI where it carries one, before a catalog is held, and its title then isn't read", () => {
		const unread = new RecordEntity(
			() => {
				throw new Error("no catalog is held");
			},
			{ ...task, "@id": recordIri(TASK, "urn:uuid:a/b") },
		);
		expect(unread.id).toBe("urn:uuid:a/b");
		expect(() => unread.titled()).toThrow("no catalog is held");
	});

	it("is refused an id where it states neither, or states an @id that isn't a record IRI", () => {
		expect(() => catalog.record({ "@type": TASK }).id).toThrow(NO_RECORD_ID_REFUSAL);
		expect(() => catalog.record({ "@id": "urn:uuid:a" }).id).toThrow(NO_RECORD_ID_REFUSAL);
		expect(catalog.record({ "@type": TASK }).statedId).toBeUndefined();
	});

	it("takes the type its reader names where the row states none, and is no record where neither does", () => {
		expect(catalog.record({ key: "t-2" }, TASK).name).toEqual({ label: TASK, id: "t-2" });
		expect(catalog.record({ key: "t-2" }).name).toBeUndefined();
		expect([persistedTypeOf({ "@type": TASK }), persistedTypeOf({}), persistedTypeOf({ "@type": "" })]).toEqual([TASK, undefined, undefined]);
	});

	it("is titled by the record its declared edge reaches, and by its id where that record isn't read", () => {
		const review = catalog.record({ "@type": REVIEW, key: "r-1", generatedAtTime: MADE });
		expect(review.titled((edge) => (edge === "checked" ? "Oil the hinge" : undefined))).toBe("Oil the hinge");
		expect(review.titled()).toBe("r-1");
	});

	it("is named as its source writes it where its type declares its name markdown, and titled by the words", () => {
		const page = catalogOf(typed("Page", { properties: { title: { rel: LinkRelations.NAME.rel, mediaType: MEDIA_TYPE.markdown } } }));
		const row = page.record({ "@type": "Page", key: "p-1", title: "The *back* door", generatedAtTime: MADE });
		expect([row.named(), row.titled()]).toEqual(["The *back* door", "The back door"]);
	});

	it("isn't dated where its type or the record states no time", () => {
		expect(catalog.record({ "@type": "Ghost", generatedAtTime: MADE }).madeAt).toBeNull();
		expect(catalog.record({ "@type": TASK }).madeAt).toBeNull();
	});
});

describe("the types of a class", () => {
	it("are those whose own class it is and those declared beneath it, as a class is a kind of itself", () => {
		const classed = catalogOf(typed("Folder", { type: AS_COLLECTION }), typed("Album", { type: AS_ORDERED_COLLECTION, subClassOf: [AS_COLLECTION] }), typed(TOPIC, {}));
		expect(classed.typesOfClass(AS_COLLECTION).sort()).toEqual(["Album", "Folder"]);
	});
});

describe("what the types of a catalog state together", () => {
	it("reads a name its source type declares a property as no edge, though another type declares an edge of that name", () => {
		expect(catalog.targetsOf("worker", TASK)).toEqual([WORKER]);
		expect(catalog.targetsOf("worker", TOPIC)).toBeUndefined();
		expect(catalog.targetsOf("worker"), "a name read without its source type").toEqual([WORKER]);
	});

	// A hidden type isn't read, so the quads don't state its edges point at it. The declaration states so regardless.
	it("names the types an exchange is between from the declared edges, and none of no type", () => {
		expect(catalog.actorTypes([PERMIT]).sort()).toEqual([TOPIC, WORKER]);
		expect(catalog.actorTypes([])).toEqual([]);
	});

	it("offers each edge to one declared type as a category, by the type it reaches and the field that names its records, and none that reaches any record", () => {
		expect(catalog.subSearchRanges(TASK)).toEqual({
			worker: { range: WORKER, idField: "key", nameField: "title" },
			waitsFor: { range: TASK, idField: "key", nameField: "title" },
			about: { range: TOPIC, idField: "key", nameField: "worker" },
		});
		expect(catalog.categoryFieldsOf(TASK)).toEqual(["about", "room", "waitsFor", "worker"]);
		expect(catalog.categoryFields, "each category field of every type, once").toEqual(["about", "checked", "covers", "filedIn", "issuedBy", "room", "waitsFor", "worker"]);
	});

	it("offers a field a schema states as an enum as a category, beside the fields related as context", () => {
		const steps = catalogOf(seqPathDomainDefinition);
		expect(steps.categoryFieldsOf("SeqPath")).toEqual(expect.arrayContaining(["actionStatus", "actuality"]));
		expect(steps.requireType("SeqPath").declared.enums.actionStatus).toEqual(Object.values(RECORDED_STATUS));
		expect(steps.requireType("SeqPath").declared.enums.actuality, "a context field holds the values the records hold").toBeUndefined();
	});
});
