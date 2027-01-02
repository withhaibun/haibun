import { MAKER } from "./domain-topology.js";
import { MADE_HERE } from "./record-identity.js";
import { describe, it, expect } from "vitest";
import * as z from "zod";
import { cardReadsOf, cardSlotsOf, invokeOf, primaryFieldsOf } from "./hypermedia.js";
import {
	buildConcernCatalog,
	composeDisplayLabel,
	composeTitle,
	digestedFilters,
	indexedFields,
	MAX_DISPLAY_LABEL_LEN,
	queryableFields,
	REPLIES_TALLY_LABEL,
	talliesOf,
	threadEdgesOf,
	displayLabelUnknownRefusal,
	generatedAtDerivedRefusal,
	generatedAtOptionalRefusal,
	holderUnknownRefusal,
	instrumentationAndConfigurationRefusal,
	startTimeAmbiguousRefusal,
} from "./hypermedia.js";
import { digestedFilterRefusal } from "./type-fields.js";
import {
	cardSlotUnknownRefusal,
	recordFieldTwiceRefusal,
	inputTypeUndeclaredRefusal,
	linkedFromRefusal,
	recordPaneUnknownRefusal,
	threadDefaultWithoutEdgeRefusal,
	threadNotReachingRefusal,
	threadUnknownEdgeRefusal,
	tallyActLinkWithoutValueRefusal,
	tallyActorEdgeRefusal,
	tallyGroupByRefusal,
	tallyIdUsedTwiceRefusal,
	tallyNoEdgeRefusal,
	tallyTypeUndeclaredRefusal,
	tallyUnofferedLinkRefusal,
	tallyWhere,
	waypointValueRefusal,
} from "./concern-tallies.js";
import { ACTOR_BY_NEEDS_ACTOR_EDGE, ACTOR_EDGE_NEEDS_ACTOR_BY, IncomingTallySchema } from "./index-view.js";
import { inlineInputRefusal, runsImmediatelyRefusal } from "./call-links.js";
import { declaredFieldIri, fieldsUnnamedRefusal, prefixUnboundRefusal, tagUnclaimedRefusal, termSharedRefusal } from "./context-terms.js";
import { HOLDING, type THolding } from "./holding.js";
import { itemAt } from "./item-at.js";
import { RESOURCE_LABEL } from "./resource-identity.js";
import { contentHash } from "./content-address.js";
import type { TDomainDefinition, THypermediaTopology, TIncomingTally } from "./resources.js";
import { mapDefinitionsToDomains } from "./domains.js";
import {
	Access,
	CLASS_LABEL,
	GeneratedAtTimeSchema,
	GeneratedAtTimeTextSchema,
	isPersisted,
	LinkRelations,
	MAX_CARD_PREVIEW_CHARS,
	noteDomainDefinition,
	PRINCIPAL_LABEL,
} from "./resources.js";
import { specificResourceDomainDefinition, textQuoteSelectorDomainDefinition, principalDomainDefinition } from "./resource-domains.js";
import { CRED_VERIFIABLE_CREDENTIAL, OA_SPECIFIC_RESOURCE, PROV_AGENT, PROV_USED } from "./vocabularies.js";
import { resolveOrigin } from "../adapters/source-files.js";
import { declareDomain } from "./declared-at.js";
import { classDomainDefinition } from "../records/domains/ontology.js";
import { MEDIA_TYPE } from "./media-types.js";
import { textFieldsOf } from "../test/declared-types.js";
import { unwrapToShape } from "./zod-unwrap.js";

const props = (o: Record<string, unknown>) => (f: string) => o[f];

describe("a record whose media type is JSON is titled by its document's name, type and id", () => {
	const rels = { content: LinkRelations.CONTENT.rel, mediaType: LinkRelations.MEDIA_TYPE.rel };
	const titled = (content: string, mediaType: string) => composeDisplayLabel({ rels, getProperty: props({ content, mediaType }), id: "body-1" });

	it("titles a JSON document by its name, else by its type and id", () => {
		expect(titled(JSON.stringify({ "@context": ["https://w3id.org/zcap/v1"], name: "Read the pantry" }), "application/json")).toBe("Read the pantry");
		expect(titled(JSON.stringify({ "@context": ["x"], type: ["VerifiableCredential", "Permit"], id: "urn:uuid:1" }), "application/ld+json")).toBe(
			"VerifiableCredential Permit urn:uuid:1",
		);
		expect(titled(JSON.stringify({ "@context": ["x"], "@type": "Capability", "@id": "urn:zcap:1" }), "application/ld+json")).toBe("Capability urn:zcap:1");
	});

	it("titles a JSON document that doesn't state a name, type or id by the record's id, and never by its text", () => {
		expect(titled(JSON.stringify({ "@context": ["https://w3id.org/zcap/v1"], controller: "did:key:z" }), "application/json")).toBe("body-1");
	});

	it("keeps a text title for a record whose media type isn't JSON, and for JSON media whose content isn't a JSON object", () => {
		expect(titled('{"name":"not read as JSON"}', "text/plain")).toBe('{"name":"not read as JSON"}');
		expect(titled("plain words", "application/json")).toBe("plain words");
	});
});

describe("composeDisplayLabel priority: headline → body → weak → id", () => {
	it("uses NAME when present, over a body and a seqPath", () => {
		const rels = { subject: LinkRelations.NAME.rel, seqPath: LinkRelations.SEQ_PATH.rel };
		expect(composeDisplayLabel({ rels, getProperty: props({ subject: "RE: Meeting", seqPath: "0.1" }), bodyContents: ["the body"], id: "e1" })).toBe("RE: Meeting");
	});

	it("uses rdfs:label over the entity's NAME, since an explicit display label takes precedence", () => {
		const rels = { label: LinkRelations.LABEL.rel, name: LinkRelations.NAME.rel };
		expect(composeDisplayLabel({ rels, getProperty: props({ label: "Coastal Fisheries Authority", name: "should-not-win" }), bodyContents: [], id: "did:web:x" })).toBe(
			"Coastal Fisheries Authority",
		);
	});

	it("titles a node without a name, such as a Principal, by its rdfs:label instead of its id", () => {
		const rels = { label: LinkRelations.LABEL.rel, controller: LinkRelations.CONTROLLER.rel };
		expect(composeDisplayLabel({ rels, getProperty: props({ label: "Importer Co.", controller: "did:web:x" }), bodyContents: [], id: "did:web:x" })).toBe("Importer Co.");
	});

	it("uses an inline CONTENT field when the node doesn't have a name", () => {
		const rels = { text: LinkRelations.CONTENT.rel };
		expect(composeDisplayLabel({ rels, getProperty: props({ text: "inline note" }), bodyContents: [], id: "n1" })).toBe("inline note");
	});

	it("uses the linked-body preview over a seqPath, as a Note carries both", () => {
		const rels = { seqPath: LinkRelations.SEQ_PATH.rel, author: LinkRelations.ATTRIBUTED_TO.rel };
		const label = composeDisplayLabel({ rels, getProperty: props({ seqPath: "0.-1.26", author: "did:x" }), bodyContents: ["Lawrence vouches for this"], id: "response-0.-1.26" });
		expect(label).toBe("Lawrence vouches for this");
		expect(label).not.toContain("seqPath");
	});

	it("falls to a weak provenance pointer only when the node doesn't have a headline or body", () => {
		const rels = { seqPath: LinkRelations.SEQ_PATH.rel };
		expect(composeDisplayLabel({ rels, getProperty: props({ seqPath: "0.1" }), bodyContents: [], id: "x" })).toBe("seqPath: 0.1");
	});

	it("falls to the subject id when a title doesn't resolve", () => {
		expect(composeDisplayLabel({ rels: {}, getProperty: () => undefined, bodyContents: [], id: "n1" })).toBe("n1");
		expect(composeDisplayLabel({ rels: undefined, getProperty: () => undefined, id: "n2" })).toBe("n2");
	});

	it("titles a type by the labeling property its own vocabulary declares, when it doesn't have a shared headline", () => {
		// oa:exact is a property, so the selector's title is the value the node holds.
		const rels = { exact: LinkRelations.EXACT.rel, id: LinkRelations.IDENTIFIER.rel };
		const label = composeDisplayLabel({
			rels,
			getProperty: props({ exact: "a passage inside the document", id: "sel-1" }),
			displayLabel: { key: "exact", through: false },
			id: "sel-1",
		});
		expect(label).toBe("a passage inside the document");
	});

	it("titles a proxy through its declared edge with the title of the edge's target", () => {
		// oa:hasSelector is an edge. The SpecificResource doesn't have text of its own, so its title is its selector's title.
		const rels = { id: LinkRelations.IDENTIFIER.rel };
		const args = { rels, getProperty: props({ id: "sr-1" }), id: "sr-1" };
		expect(composeDisplayLabel({ ...args, displayLabel: { key: "hasSelector", through: true, linkedLabel: "a passage inside the document" } })).toBe(
			"a passage inside the document",
		);
		// An unresolved or access-filtered edge target doesn't have a title, so the label is the id and not a blank title.
		expect(composeDisplayLabel({ ...args, displayLabel: { key: "hasSelector", through: true } })).toBe("sr-1");
		expect(composeDisplayLabel({ ...args, displayLabel: { key: "hasSelector", through: true, linkedLabel: "  " } })).toBe("sr-1");
	});

	it("an explicit rdfs:label takes precedence over the type's declared labeling property", () => {
		const rels = { exact: LinkRelations.EXACT.rel, label: LinkRelations.LABEL.rel };
		const label = composeDisplayLabel({ rels, getProperty: props({ exact: "the quote", label: "What this marks" }), displayLabel: { key: "exact", through: false }, id: "sel-1" });
		expect(label).toBe("What this marks");
	});

	it("a declared labeling property takes precedence over the shared headline, since the type's own vocabulary is more specific", () => {
		const rels = { exact: LinkRelations.EXACT.rel, name: LinkRelations.NAME.rel };
		expect(composeDisplayLabel({ rels, getProperty: props({ exact: "the quote", name: "generic name" }), displayLabel: { key: "exact", through: false }, id: "x" })).toBe(
			"the quote",
		);
	});

	it("titles by a list property's members, and by the title of an edge's target record", () => {
		const kinds = ["EmployeeRecord", "BadgeRecord"];
		expect(composeDisplayLabel({ rels: {}, getProperty: props({ type: kinds }), displayLabel: { key: "type", through: false }, id: "x" })).toBe(kinds.join(", "));
		expect(composeDisplayLabel({ rels: {}, getProperty: props({}), displayLabel: { key: "checkedRecord", through: true, linkedLabel: kinds[0] }, id: "x" })).toBe(kinds[0]);
	});

	it("core types declare a labeling property only where the shared headline can't title them", () => {
		const topologyOf = ({ selectors, topology }: TDomainDefinition) => {
			if (!isPersisted(topology)) throw new Error(`${selectors.join()} doesn't declare a persisted topology`);
			return topology;
		};
		expect(topologyOf(textQuoteSelectorDomainDefinition).displayLabel).toBe("exact");
		expect(topologyOf(specificResourceDomainDefinition).displayLabel).toBe("hasSelector");
		// A Note is titled by its own note text (as:name or content), so it doesn't declare a vocabulary-specific title.
		expect(topologyOf(noteDomainDefinition).displayLabel).toBeUndefined();
		expect(topologyOf(principalDomainDefinition).displayLabel).toBeUndefined();
	});

	it("Principal declares actedOnBehalfOf as a thread edge and kind as a sortable column", () => {
		const domains = mapDefinitionsToDomains([principalDomainDefinition], resolveOrigin);
		const concern = buildConcernCatalog(domains, []).persisted[PRINCIPAL_LABEL];
		if (concern === undefined) throw new Error(`${PRINCIPAL_LABEL} concern missing`);
		expect(threadEdgesOf(concern)).toEqual([LinkRelations.ACTED_ON_BEHALF_OF.rel]);
		expect(concern.sortable).toContain("kind");
	});

	it("rejects a declared labeling property that the type doesn't carry, since the record would display without a title and without an error", () => {
		const topology: THypermediaTopology = {
			persistedAs: "Thing",
			identity: MADE_HERE,
			accessLevel: Access.confidential,
			id: "id",
			properties: { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel },
			displayLabel: "exact",
		};
		const domains = mapDefinitionsToDomains(
			[declareDomain({ selectors: ["thing"], description: "d", schema: z.object({ id: z.string(), generatedAtTime: z.string() }), topology })],
			resolveOrigin,
		);
		expect(() => buildConcernCatalog(domains, [])).toThrow(displayLabelUnknownRefusal("Thing", "thing", "exact"));
	});

	it("rejects a holding whose holder is neither an edge of the type nor its id, since nobody would hold a record of it", () => {
		const heldBy = (by: string) => {
			const topology: THypermediaTopology = {
				persistedAs: "Thing",
				identity: MADE_HERE,
				accessLevel: Access.confidential,
				id: "id",
				holding: { category: HOLDING.credential, by },
				properties: { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel },
				edges: { holder: { rel: LinkRelations.CONTROLLER.rel, range: PRINCIPAL_LABEL, reference: true, maker: MAKER.source } },
			};
			const schema = z.object({ id: z.string(), generatedAtTime: z.string() });
			return () =>
				buildConcernCatalog(mapDefinitionsToDomains([principalDomainDefinition, declareDomain({ selectors: ["thing"], description: "d", schema, topology })], resolveOrigin), []);
		};
		expect(heldBy("keeper")).toThrow(holderUnknownRefusal("Thing", "thing", "keeper"));
		for (const by of ["holder", "id"]) expect(heldBy(by)().persisted.Thing?.holding).toBe(HOLDING.credential);
		// @ts-expect-error a type whose records are a caller's credentials states who holds each
		const unheld: THolding = { category: HOLDING.credential };
		expect(unheld.by).toBeUndefined();
	});

	it("picks the shortest non-empty body as the concise summary", () => {
		expect(composeDisplayLabel({ rels: undefined, getProperty: () => undefined, bodyContents: ["x".repeat(300), "short", ""], id: "a" })).toBe("short");
	});

	it("clamps to MAX_DISPLAY_LABEL_LEN with an ellipsis", () => {
		const label = composeDisplayLabel({ rels: undefined, getProperty: () => undefined, bodyContents: ["y".repeat(200)], id: "a" });
		expect(label.length).toBe(MAX_DISPLAY_LABEL_LEN);
		expect(label.endsWith("…")).toBe(true);
	});

	it("composes the same title without the label's bound, so a caller bounds it to its own length", () => {
		const subject = `RE: ${"the estuary tide table ".repeat(8)}`;
		const args = { rels: { subject: LinkRelations.NAME.rel }, getProperty: props({ subject: `  ${subject}  ` }), id: "e1" };
		expect(composeTitle(args)).toBe(subject.trim());
		expect(composeDisplayLabel(args)).toHaveLength(MAX_DISPLAY_LABEL_LEN);
	});
});

describe("queryableFields: the one declaration-side derivation of a type's queryable surface", () => {
	const schema = z.object({
		messageId: z.string(),
		subject: z.string(),
		folder: z.string(),
		size: z.number(),
		flagged: z.boolean().optional(),
		generatedAtTime: z.coerce.date().default(() => new Date()),
		attachments: z.array(z.object({ name: z.string() })),
	});
	const topology: THypermediaTopology = {
		persistedAs: "Letter",
		identity: MADE_HERE,
		accessLevel: Access.confidential,
		id: "messageId",
		properties: { subject: LinkRelations.NAME.rel, folder: LinkRelations.CONTEXT.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel },
		sortColumns: { receivedAt: "TIMESTAMPTZ" },
	};

	it("includes the field that states when what a record records happened, which places it in a window of time", () => {
		const started = {
			persistedAs: "Visit",
			identity: MADE_HERE,
			accessLevel: Access.unrestricted,
			id: "id",
			properties: { id: LinkRelations.IDENTIFIER.rel, began: LinkRelations.STARTED_AT_TIME.rel },
		} as const;
		expect(queryableFields({ schema: z.object({ id: z.string(), began: z.string() }), topology: { ...started, properties: { ...started.properties } } })).toEqual(["began"]);
	});

	it("returns declared sortColumns, CONTEXT facets, the record-time field and bounded primitives, and leaves out plain strings and the identifier", () => {
		expect(queryableFields({ schema, topology })).toEqual(["flagged", "folder", "generatedAtTime", "receivedAt", "size"]);
	});

	it("resolves a content-object property def to its rel, so a body field isn't queryable", () => {
		const withBody: THypermediaTopology = { ...topology, properties: { ...topology.properties, body: { rel: "content", mediaType: "text/html" } } };
		expect(queryableFields({ schema, topology: withBody })).not.toContain("body");
	});

	it("derives the fields of a `declare type` prose declaration from its sortColumns and the time each record was generated when it doesn't have a schema shape", () => {
		const proseTopology: THypermediaTopology = {
			persistedAs: "Recipe",
			identity: MADE_HERE,
			accessLevel: Access.confidential,
			id: "name",
			properties: {},
			sortColumns: { servings: "DOUBLE PRECISION" },
		};
		expect(queryableFields({ schema: undefined, topology: proseTopology })).toEqual(["generatedAtTime", "servings"]);
	});
});

describe("validTimeField: the catalog names the field that places a type's individuals in time", () => {
	const make = (persistedAs: string, timed: Record<string, string>, defaultSort?: string): TDomainDefinition =>
		declareDomain({
			selectors: [persistedAs.toLowerCase()],
			schema: z.object({ id: z.string(), generatedAtTime: z.coerce.date(), ...Object.fromEntries(Object.keys(timed).map((field) => [field, z.coerce.date()])) }),
			description: persistedAs,
			topology: {
				persistedAs,
				identity: MADE_HERE,
				accessLevel: Access.confidential,
				id: "id",
				properties: { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel, ...timed },
				...(defaultSort ? { defaultSort } : {}),
			},
		});
	const catalogOf = (...definitions: TDomainDefinition[]) => buildConcernCatalog(mapDefinitionsToDomains(definitions, resolveOrigin), []);

	it("is the declared defaultSort, else the property beneath startTime, else generatedAtTime", () => {
		const cat = catalogOf(
			make("Message", { receivedAt: LinkRelations.UPDATED.rel, startedAt: LinkRelations.STARTED_AT_TIME.rel }, "receivedAt"),
			make("Activity", { receivedAt: LinkRelations.UPDATED.rel, startedAt: LinkRelations.STARTED_AT_TIME.rel }),
			make("Note", { receivedAt: LinkRelations.UPDATED.rel }),
		);
		expect(cat.persisted.Message?.validTimeField).toBe("receivedAt");
		expect(cat.persisted.Activity?.validTimeField).toBe("startedAt");
		expect(cat.persisted.Note?.validTimeField).toBe(LinkRelations.GENERATED_AT_TIME.rel);
	});

	it("refuses a type with several properties beneath startTime and no defaultSort", () => {
		const twice = make("Twice", { receivedAt: LinkRelations.PUBLISHED.rel, startedAt: LinkRelations.STARTED_AT_TIME.rel });
		expect(() => catalogOf(twice)).toThrow(startTimeAmbiguousRefusal("Twice", ["receivedAt", "startedAt"]));
		expect(catalogOf(make("Named", { receivedAt: LinkRelations.PUBLISHED.rel, startedAt: LinkRelations.STARTED_AT_TIME.rel }, "startedAt")).persisted.Named?.validTimeField).toBe(
			"startedAt",
		);
	});

	it("refuses a type whose generatedAtTime field takes an absent value, through .optional() or .default()", () => {
		const typed = (generatedAtTime: z.ZodType): TDomainDefinition =>
			declareDomain({
				selectors: ["dated"],
				schema: z.object({ id: z.string(), generatedAtTime }),
				description: "Dated",
				topology: {
					persistedAs: "Dated",
					identity: MADE_HERE,
					accessLevel: Access.confidential,
					id: "id",
					properties: { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel },
				},
			});
		const catalogOf = (generatedAtTime: z.ZodType) => () => buildConcernCatalog(mapDefinitionsToDomains([typed(generatedAtTime)], resolveOrigin), []);
		expect(catalogOf(z.string().optional())).toThrow(generatedAtOptionalRefusal("Dated", "dated", "generatedAtTime"));
		expect(catalogOf(z.string().default("2026-07-01T00:00:00.000Z"))).toThrow(generatedAtOptionalRefusal("Dated", "dated", "generatedAtTime"));
		expect(catalogOf(GeneratedAtTimeSchema)).not.toThrow();
		expect(catalogOf(GeneratedAtTimeTextSchema)).not.toThrow();
	});

	it("refuses a field for it on a type core derives from the declarations, whose records nothing generated at a time", () => {
		const { topology, ...definition } = classDomainDefinition;
		if (!isPersisted(topology)) throw new Error("the Class type is persisted");
		const timed = { ...topology, properties: { ...topology.properties, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel } };
		const schema = z.object({ ...unwrapToShape(definition.schema), ...textFieldsOf(timed.properties) });
		expect(() => buildConcernCatalog(mapDefinitionsToDomains([{ ...definition, schema, topology: timed }], resolveOrigin), [])).toThrow(
			generatedAtDerivedRefusal(CLASS_LABEL, "ontology-class", "generatedAtTime"),
		);
	});
});

describe("the sort contract: the catalog states the fields a read orders a type by and its default order", () => {
	it("offers the declared sort columns, the dated fields, the default sort field and generatedAtTime, and not a number or a flag a filter compares", () => {
		const schema = z.object({
			id: z.string(),
			receivedAt: z.coerce.date(),
			sentAt: z.coerce.date(),
			size: z.number(),
			weight: z.number(),
			urgent: z.boolean(),
			generatedAtTime: z.coerce.date(),
		});
		const message = declareDomain({
			selectors: ["message"],
			schema,
			description: "Message",
			topology: {
				persistedAs: "Message",
				identity: MADE_HERE,
				accessLevel: Access.confidential,
				id: "id",
				properties: {
					id: LinkRelations.IDENTIFIER.rel,
					receivedAt: LinkRelations.PUBLISHED.rel,
					sentAt: LinkRelations.PUBLISHED.rel,
					size: LinkRelations.TAG.rel,
					weight: LinkRelations.TAG.rel,
					urgent: LinkRelations.TAG.rel,
					generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
				},
				defaultSort: "receivedAt",
				sortColumns: { size: "INTEGER" },
			},
		});
		const concern = buildConcernCatalog(mapDefinitionsToDomains([message], resolveOrigin), []).persisted.Message;
		expect(concern?.queryable, "a filter compares weight and urgent").toEqual(expect.arrayContaining(["weight", "urgent"]));
		expect(concern?.sortable).toEqual([LinkRelations.GENERATED_AT_TIME.rel, "receivedAt", "sentAt", "size"]);
		expect(concern?.defaultOrder).toEqual({ field: "receivedAt", order: "desc" });
	});
});

describe("the access contract: the catalog states the levels at which a type declares its records", () => {
	const typed = (accessLevel: THypermediaTopology["accessLevel"]): TDomainDefinition =>
		declareDomain({
			selectors: ["memo"],
			schema: z.object({ id: z.string(), generatedAtTime: z.coerce.date() }),
			description: "Memo",
			topology: {
				persistedAs: "Memo",
				identity: MADE_HERE,
				accessLevel,
				id: "id",
				properties: { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel },
			},
		});
	it("states a type's one level, and each level of a type that declares several", () => {
		expect(buildConcernCatalog(mapDefinitionsToDomains([typed(Access.unrestricted)], resolveOrigin), []).persisted.Memo?.accessLevels).toEqual([Access.unrestricted]);
		const several = buildConcernCatalog(mapDefinitionsToDomains([typed([Access.confidential, Access.disclosed])], resolveOrigin), []).persisted.Memo;
		expect(several?.accessLevels).toEqual([Access.confidential, Access.disclosed]);
	});
});

/**
 * A type's vocabulary prefix is a declaration and not prose, so it must resolve. The server returns the records of a type
 * with an unbound prefix without an error, and a reader's JSON-LD processor doesn't expand the term to an IRI.
 * buildConcernCatalog therefore rejects an unbound prefix at build, as it rejects an unknown rel.
 */
describe("buildConcernCatalog vocabulary binding", () => {
	const domain = (topology: Partial<THypermediaTopology>) =>
		mapDefinitionsToDomains(
			[
				declareDomain({
					selectors: ["thing"],
					description: "d",
					schema: z.object({ ...textFieldsOf(topology.properties), id: z.string(), generatedAtTime: z.string() }),
					topology: {
						persistedAs: "Thing",
						identity: MADE_HERE,
						accessLevel: Access.confidential,
						id: "id",
						properties: { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel },
						...topology,
					} as THypermediaTopology,
				}),
			],
			resolveOrigin,
		);

	it("rejects a class named in a vocabulary the type never bound", () => {
		expect(() => buildConcernCatalog(domain({ type: "vcard:Individual" }), [])).toThrow(prefixUnboundRefusal("Thing", "thing", "type", "vcard:Individual", "vcard"));
	});

	it("accepts the class once the type declares the prefix's IRI", () => {
		expect(() => buildConcernCatalog(domain({ type: "vcard:Individual", namespaces: { vcard: "http://www.w3.org/2006/vcard/ns#" } }), [])).not.toThrow();
	});

	it("accepts an undeclared prefix that core binds for every domain", () => {
		expect(() => buildConcernCatalog(domain({ type: OA_SPECIFIC_RESOURCE }), [])).not.toThrow();
		expect(() => buildConcernCatalog(domain({ subClassOf: PROV_AGENT }), [])).not.toThrow();
	});

	it("applies the same rule to a superclass, a property's iri and an edge's iri", () => {
		expect(() => buildConcernCatalog(domain({ subClassOf: CRED_VERIFIABLE_CREDENTIAL }), [])).toThrow(
			prefixUnboundRefusal("Thing", "thing", "subClassOf", CRED_VERIFIABLE_CREDENTIAL, "cred"),
		);
		expect(() =>
			buildConcernCatalog(
				domain({ properties: { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel, x: { rel: LinkRelations.TAG.rel, iri: "vcstatus:x" } } }),
				[],
			),
		).toThrow(prefixUnboundRefusal("Thing", "thing", 'property "x"', "vcstatus:x", "vcstatus"));
		expect(() => buildConcernCatalog(domain({ edges: { e: { rel: LinkRelations.HAS_BODY.rel, range: "Thing", iri: "zzz:e" } } }), [])).toThrow(
			prefixUnboundRefusal("Thing", "thing", 'edge "e"', "zzz:e", "zzz"),
		);
	});

	it("rejects two fields of one IRI, since a statement names its field by the IRI alone, and accepts two that share a relation, each of its own term", () => {
		const held = { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel };
		const using = { rel: LinkRelations.USED.rel, range: "Thing" };
		const iri = declaredFieldIri({ properties: held, edges: { used: using } } as unknown as THypermediaTopology, "used");
		expect(() => buildConcernCatalog(domain({ properties: held, edges: { used: using, read: { ...using, iri: PROV_USED } } }), [])).toThrow(
			termSharedRefusal("Thing", "thing", iri, ["used", "read"]),
		);
		expect(() => buildConcernCatalog(domain({ properties: { ...held, reading: { rel: LinkRelations.TAG.rel, iri: PROV_USED } }, edges: { used: using } }), [])).toThrow(
			termSharedRefusal("Thing", "thing", iri, ["reading", "used"]),
		);
		expect(() => buildConcernCatalog(domain({ properties: held, edges: { used: using, read: using } }), [])).not.toThrow();
	});

	it("accepts an absolute IRI and a bare local name, since these don't name a vocabulary to bind", () => {
		expect(() => buildConcernCatalog(domain({ type: "https://www.w3.org/ns/did#DIDDocument" }), [])).not.toThrow();
		expect(() => buildConcernCatalog(domain({ subClassOf: "Thing" }), [])).not.toThrow();
	});
});

describe("buildConcernCatalog field declarations", () => {
	const ADDRESS = "url";
	const KEY = "publicKeyMultibase";
	const domain = (field: string, { properties, edges, forksWhenSent }: Pick<THypermediaTopology, "properties" | "edges" | "forksWhenSent">) =>
		mapDefinitionsToDomains(
			[
				declareDomain({
					selectors: ["thing"],
					description: "d",
					schema: z.object({ id: z.string(), [field]: z.string(), generatedAtTime: z.string() }),
					topology: {
						persistedAs: "Thing",
						identity: MADE_HERE,
						accessLevel: Access.confidential,
						id: "id",
						properties: { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel, ...properties },
						edges,
						...(forksWhenSent === undefined ? {} : { forksWhenSent }),
					},
				}),
			],
			resolveOrigin,
		);

	it("states the media type a literal field declares, so a view renders its text", () => {
		const SOURCE = "source";
		const properties = { [SOURCE]: { rel: LinkRelations.SOURCE.rel, iri: LinkRelations.SOURCE.uri, mediaType: MEDIA_TYPE.markdown } };
		expect(buildConcernCatalog(domain(SOURCE, { properties }), []).persisted.Thing?.properties[SOURCE]).toEqual({
			term: LinkRelations.SOURCE.uri,
			rel: LinkRelations.SOURCE.rel,
			mediaType: MEDIA_TYPE.markdown,
		});
	});

	it("states the kind of the Body that holds a text, so a page finds the field that a text it edits is written to", () => {
		const PROOF = "proof";
		const properties = { [PROOF]: { rel: LinkRelations.CONTENT.rel, mediaType: MEDIA_TYPE.n3, kind: PROOF } };
		expect(buildConcernCatalog(domain(PROOF, { properties }), []).persisted.Thing).toMatchObject({
			properties: { [PROOF]: { mediaType: MEDIA_TYPE.n3, kind: PROOF } },
			keepsRevisions: false,
			forksWhenSent: false,
		});
		expect(buildConcernCatalog(domain(PROOF, { properties, forksWhenSent: true }), []).persisted.Thing?.forksWhenSent, "a type whose sent records an edit forks states it").toBe(
			true,
		);
	});

	it("rejects a schema field that the topology doesn't name, and names the field and the change", () => {
		expect(() => buildConcernCatalog(domain(ADDRESS, { properties: {} }), [])).toThrow(fieldsUnnamedRefusal("Thing", "thing", [ADDRESS]));
	});

	it("accepts a schema field that an edge names", () => {
		expect(() => buildConcernCatalog(domain(ADDRESS, { properties: {}, edges: { [ADDRESS]: { rel: LinkRelations.MENTIONS.rel, range: "Thing" } } }), [])).not.toThrow();
	});

	it("rejects a field mapped to tag where a relation is named for it, and names the relation", () => {
		expect(() => buildConcernCatalog(domain(ADDRESS, { properties: { [ADDRESS]: LinkRelations.TAG.rel } }), [])).toThrow(
			tagUnclaimedRefusal("Thing", "thing", ADDRESS, LinkRelations.URL),
		);
		expect(() => buildConcernCatalog(domain(ADDRESS, { properties: { [ADDRESS]: LinkRelations.URL.rel } }), [])).not.toThrow();
	});

	it("finds the relation named for a field by the local name of the relation's IRI", () => {
		expect(() => buildConcernCatalog(domain(KEY, { properties: { [KEY]: LinkRelations.TAG.rel } }), [])).toThrow(
			tagUnclaimedRefusal("Thing", "thing", KEY, LinkRelations.PUBLIC_KEY),
		);
	});
});

describe("a text a type indexes by its digest", () => {
	const topology: THypermediaTopology = {
		persistedAs: "Step",
		identity: MADE_HERE,
		accessLevel: Access.confidential,
		id: "id",
		properties: {},
		sortColumns: { called: "TEXT", lineDigest: "TEXT" },
		digests: { line: "lineDigest" },
	};

	it("is an indexed field, whose digest is the same for the same text and differs for another", () => {
		expect(indexedFields(topology)).toEqual(["id", "called", "lineDigest", "line"]);
		expect(contentHash("passes")).toBe(contentHash("passes"));
		expect(contentHash("passes")).toMatch(/^[\w-]{43}$/);
		expect(contentHash("passes")).not.toBe(contentHash("fails"));
	});

	it("is filtered for equality by its digest, and a comparison that orders it is refused", () => {
		const called = { predicate: "called", operator: "eq" as const, value: "A.b" };
		expect(digestedFilters(topology, [called, { predicate: "line", operator: "eq", value: "passes" }])).toEqual([
			called,
			{ predicate: "lineDigest", operator: "eq", value: contentHash("passes") },
		]);
		expect(() => digestedFilters(topology, [{ predicate: "line", operator: "gt", value: "a" }])).toThrow(digestedFilterRefusal("Step", "line", "gt"));
	});
});

describe("a type's index declaration", () => {
	const POST = "Post";
	/** A Post that replies to a Post and mentions any record, and the index the case declares for it. */
	const posts = (index?: THypermediaTopology["index"], reply: string = POST, links?: THypermediaTopology["links"]) =>
		mapDefinitionsToDomains(
			[
				declareDomain({
					selectors: ["post"],
					description: "d",
					schema: z.object({ id: z.string(), generatedAtTime: z.string(), name: z.string(), inReplyTo: z.string(), mentions: z.string() }),
					topology: {
						persistedAs: POST,
						identity: MADE_HERE,
						accessLevel: Access.confidential,
						id: "id",
						properties: { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel, name: LinkRelations.NAME.rel },
						edges: { inReplyTo: { rel: LinkRelations.IN_REPLY_TO.rel, range: reply }, mentions: { rel: LinkRelations.MENTIONS.rel, range: "Other" } },
						...(index === undefined ? {} : { index }),
						...(links === undefined ? {} : { links }),
					},
				}),
			],
			resolveOrigin,
		);
	const concernOf = (index?: THypermediaTopology["index"], reply?: string) => itemAt(Object.values(buildConcernCatalog(posts(index, reply), []).persisted), 0);

	it("threads by the type's reply edges that reach its records, and by the edges it declares in their place", () => {
		expect(threadEdgesOf(concernOf()), "a reply edge to the type").toEqual(["inReplyTo"]);
		expect(threadEdgesOf(concernOf(undefined, "Other")), "a reply edge to another type").toEqual([]);
		expect(threadEdgesOf(concernOf({ threadEdges: ["inReplyTo"], defaultLayout: "thread" }))).toEqual(["inReplyTo"]);
		expect(concernOf({ defaultLayout: "cards", bodyPreviewChars: 200 }).index, "the declaration the catalog carries").toEqual({ defaultLayout: "cards", bodyPreviewChars: 200 });
	});

	it("reads the card slots a type declares through one function, and none where it declares none", () => {
		expect(cardSlotsOf(concernOf({ cardSlots: { actor: "inReplyTo", headline: "id" } }))).toEqual({ actor: "inReplyTo", headline: "id" });
		expect(cardSlotsOf(concernOf())).toEqual({});
	});

	it("refuses a thread edge the type doesn't declare or that reaches another type, a thread default without a thread edge, and a card slot the type doesn't hold", () => {
		expect(() => concernOf({ threadEdges: ["repliesTo"] })).toThrow(threadUnknownEdgeRefusal(POST, "post", "repliesTo"));
		expect(() => concernOf({ threadEdges: ["mentions"] })).toThrow(threadNotReachingRefusal(POST, "post", "mentions", "Other"));
		expect(() => concernOf({ defaultLayout: "thread" }, "Other")).toThrow(threadDefaultWithoutEdgeRefusal(POST, "post"));
		expect(() => concernOf({ cardSlots: { actor: "author" } })).toThrow(cardSlotUnknownRefusal(POST, "post", "author"));
		expect(() => concernOf({ bodyPreviewChars: MAX_CARD_PREVIEW_CHARS + 1 }), "a preview past the most a card shows").toThrow();
	});

	it("reads the fields a record pane shows first: the ones the index states, else every property and then every edge in declared order", () => {
		expect(primaryFieldsOf(concernOf({ record: ["name", "inReplyTo"] }))).toEqual(["name", "inReplyTo"]);
		const post = concernOf();
		expect(primaryFieldsOf(post), "the properties the catalog carries, then the edges").toEqual([...Object.keys(post.properties), "inReplyTo", "mentions"]);
	});

	it("refuses a record field the type doesn't hold, and a field named twice", () => {
		expect(() => concernOf({ record: ["author"] })).toThrow(recordPaneUnknownRefusal(POST, "post", "author"));
		expect(() => concernOf({ record: ["name", "name"] })).toThrow(recordFieldTwiceRefusal(POST, "post"));
	});

	it("lists first the links of another type's edge that reaches the type or any resource, and refuses an edge that reaches neither", () => {
		const replies = { type: POST, edge: "inReplyTo", title: "Replies" };
		expect(concernOf({ linkedFrom: [replies] }).index?.linkedFrom).toEqual([replies]);
		expect(concernOf({ linkedFrom: [replies] }, RESOURCE_LABEL).index?.linkedFrom, "an edge to any resource").toHaveLength(1);
		for (const listed of [
			{ type: POST, edge: "mentions" },
			{ type: POST, edge: "unknown" },
			{ type: "Unknown", edge: "mentions" },
		])
			expect(() => concernOf({ linkedFrom: [{ ...listed, title: "Listed" }] }), JSON.stringify(listed)).toThrow(linkedFromRefusal(POST, "post", listed));
	});

	it("refuses a call whose input names a record of a type that isn't declared", () => {
		const merging = (inputType: string) =>
			buildConcernCatalog(posts(undefined, POST, { merge: { waypoint: "merge {id} into {into}", record: { id: "id" }, inputType, summary: "Merge" } }), []);
		expect(() => merging(POST)).not.toThrow();
		expect(() => merging("Unknown")).toThrow(inputTypeUndeclaredRefusal(POST, "merge", "Unknown"));
	});

	it("carries a type's landing statement and its configuration flag to the catalog", () => {
		expect(concernOf({ landing: true }).index?.landing).toBe(true);
		expect(concernOf().configuration, "a type that doesn't state configuration").toBe(false);
	});

	it("refuses a type that declares both instrumentation and configuration", () => {
		const [post] = Object.values(posts());
		if (post === undefined || !isPersisted(post.topology)) throw new Error("the case declares a persisted Post");
		const both = { [POST]: { ...post, topology: { ...post.topology, instrumentation: true, configuration: true as const } } };
		expect(() => buildConcernCatalog(both, [])).toThrow(instrumentationAndConfigurationRefusal(POST, POST));
	});
});

describe("a type's tallies", () => {
	const POST = "Post";
	const LIKE = "Like";
	const ids = { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel, name: LinkRelations.NAME.rel };
	const own = { id: z.string(), generatedAtTime: z.string(), name: z.string() };
	/** The calls of library waypoints a Post offers: a like, and an emoji's reaction, whose emoji is open. */
	const WAYPOINT_LINKS = {
		likeIt: { waypoint: "like {label} {id}", record: { label: "label", id: "id" }, summary: "Like", changedBy: [] },
		reactTo: { waypoint: "react {emoji} to {label} {id}", record: { label: "label", id: "id" }, summary: "React", changedBy: [] },
	};
	/** The link by which a Like offers its removal. */
	const REMOVE = "remove";
	/** A Post that replies to a Post and offers a like and the calls of library waypoints, and a Like of a Post by an actor, which offers its
	 *  removal, with the tallies the case declares on the Post. */
	const catalogOf = (incomingTallies: TIncomingTally[]) =>
		buildConcernCatalog(
			mapDefinitionsToDomains(
				[
					declareDomain({
						selectors: ["post"],
						description: "d",
						schema: z.object({ ...own, inReplyTo: z.string() }),
						topology: {
							persistedAs: POST,
							identity: MADE_HERE,
							accessLevel: Access.confidential,
							id: "id",
							properties: ids,
							edges: { inReplyTo: { rel: LinkRelations.IN_REPLY_TO.rel, range: POST } },
							links: { like: { method: "Likes-like", param: "post", summary: "Like", changedBy: [] }, ...WAYPOINT_LINKS },
							incomingTallies,
						},
					}),
					declareDomain({
						selectors: ["like"],
						description: "d",
						schema: z.object({ ...own, object: z.string(), actor: z.string() }),
						topology: {
							persistedAs: LIKE,
							identity: MADE_HERE,
							accessLevel: Access.confidential,
							id: "id",
							properties: ids,
							edges: {
								object: { rel: LinkRelations.TARGET.rel, range: POST, functional: true },
								actor: { rel: LinkRelations.ATTRIBUTED_TO.rel, range: "Actor", maker: MAKER.source },
							},
							links: { [REMOVE]: { method: "Likes-remove", params: ["id"], summary: "Remove", changedBy: [] } },
						},
					}),
				],
				resolveOrigin,
			),
			[],
		).persisted;
	const LIKES: TIncomingTally = {
		id: "likes",
		fromLabel: LIKE,
		edgeRel: LinkRelations.TARGET.rel,
		label: "Likes",
		groupBy: "name",
		actorEdgeRel: LinkRelations.ATTRIBUTED_TO.rel,
		actorBy: "caller",
		actLink: "like",
	};

	it("counts the tallies a type declares, and the replies of a type that threads", () => {
		const post = catalogOf([LIKES])[POST];
		if (post === undefined) throw new Error("the catalog holds the Post");
		expect(talliesOf(post).map(({ id, label }) => [id, label])).toEqual([
			["likes", "Likes"],
			["inReplyTo", REPLIES_TALLY_LABEL],
		]);
		const like = catalogOf([])[LIKE];
		if (like === undefined) throw new Error("the catalog holds the Like");
		expect(talliesOf(like), "a type that doesn't thread or declare a tally").toEqual([]);
		const replies = { id: "replies", fromLabel: POST, edgeRel: LinkRelations.IN_REPLY_TO.rel, label: "Answers" };
		expect(
			talliesOf({ ...post, incomingTallies: [replies] }).map(({ id }) => id),
			"a declared tally of the type's replies",
		).toEqual(["replies"]);
		const reply = { term: "inReplyTo", rel: LinkRelations.IN_REPLY_TO.rel, targets: [POST], open: false };
		const informed = { ...post, edges: { inReplyTo: reply, informedBy: { term: "informedBy", rel: LinkRelations.WAS_INFORMED_BY.rel, targets: [POST], open: false } } };
		expect(
			talliesOf({ ...informed, incomingTallies: [replies] }).map(({ id }) => id),
			"a rel below the declared one counts in its tally",
		).toEqual(["replies"]);
		const twoEdges = { ...post, edges: { inReplyTo: reply, answers: { ...reply, term: "answers" } }, incomingTallies: [] };
		expect(
			talliesOf(twoEdges).map(({ id }) => id),
			"two thread edges of one rel",
		).toEqual(["inReplyTo"]);
		expect(cardReadsOf(post), "the types a card of a Post reads: its own, and its likes").toEqual([POST, LIKE]);
	});

	it("takes the act of a tally from the type that counts, and its undo from the type it counts", () => {
		const where = tallyWhere(LIKES.id, POST);
		expect(() => catalogOf([{ ...LIKES, undoLink: REMOVE }]), "the removal a Like offers").not.toThrow();
		expect(() => catalogOf([{ ...LIKES, undoLink: "like" }]), "a call the Post offers").toThrow(tallyUnofferedLinkRefusal(where, "like", LIKE));
		expect(() => catalogOf([{ ...LIKES, actLink: REMOVE }]), "a call the Like offers").toThrow(tallyUnofferedLinkRefusal(where, REMOVE, POST));
	});

	it("refuses a tally of a type, an edge, a group or an actor edge the catalog doesn't hold, or a second tally of one id", () => {
		const where = tallyWhere(LIKES.id, POST);
		expect(() => catalogOf([{ ...LIKES, fromLabel: "Boost" }])).toThrow(tallyTypeUndeclaredRefusal(where, "Boost"));
		expect(() => catalogOf([{ ...LIKES, edgeRel: LinkRelations.IN_REPLY_TO.rel }])).toThrow(tallyNoEdgeRefusal(where, LIKE, LinkRelations.IN_REPLY_TO.rel, POST));
		expect(() => catalogOf([{ ...LIKES, groupBy: "colour" }])).toThrow(tallyGroupByRefusal(where, "colour", LIKE));
		expect(() => catalogOf([{ ...LIKES, groupBy: "actor" }]), "an edge that reaches more than one record").toThrow(tallyGroupByRefusal(where, "actor", LIKE));
		expect(() => catalogOf([{ ...LIKES, groupBy: "object" }]), "a functional edge").not.toThrow();
		expect(() => catalogOf([{ ...LIKES, actorEdgeRel: LinkRelations.AUDIENCE.rel }])).toThrow(tallyActorEdgeRefusal(where, LinkRelations.AUDIENCE.rel, LIKE));
		expect(() => catalogOf([LIKES, LIKES])).toThrow(tallyIdUsedTwiceRefusal("likes", POST));
		expect(() => catalogOf([{ ...LIKES, id: "inReplyTo" }]), "the id of the replies the type threads by").toThrow(tallyIdUsedTwiceRefusal("inReplyTo", POST));
		const { actorEdgeRel: _unnamed, ...unlinked } = LIKES;
		expect(IncomingTallySchema.safeParse(unlinked).error?.issues[0]?.message, "who resolves the caller's actor, without the edge to it").toBe(ACTOR_BY_NEEDS_ACTOR_EDGE);
		const { actorBy: _unstated, ...unattributed } = LIKES;
		expect(IncomingTallySchema.safeParse(unattributed).error?.issues[0]?.message, "an actor edge without who resolves the caller's actor").toBe(ACTOR_EDGE_NEEDS_ACTOR_BY);
	});

	it("sends a value to an act whose call leaves an input open", () => {
		const { groupBy: _grouped, ...ungrouped } = LIKES;
		const where = tallyWhere(LIKES.id, POST);
		expect(() => catalogOf([{ ...ungrouped, actLink: "likeIt" }]), "a like's waypoint, which the record fills").not.toThrow();
		expect(() => catalogOf([{ ...LIKES, actLink: "reactTo" }]), "an emoji's reaction, which takes its group's emoji").not.toThrow();
		expect(() => catalogOf([{ ...ungrouped, actLink: "likeIt", actValue: "like" }])).toThrow(waypointValueRefusal(where, true, "like {label} {id}"));
		expect(() => catalogOf([{ ...ungrouped, actLink: "reactTo" }])).toThrow(waypointValueRefusal(where, false, "react {emoji} to {label} {id}"));
		expect(() => catalogOf([{ ...ungrouped, actLink: "like" }]), "a step's call, whose open input takes the value").toThrow(tallyActLinkWithoutValueRefusal(where));
	});
});

describe("how a page runs a step a record offers", () => {
	const step = (asks: "read" | "act", unboundCount: number, requiredCount = unboundCount) => ({ method: "Notes-replyToNote", asks, unboundCount, requiredCount });
	it("runs a read the record fills at once, and opens the form of another step that doesn't state a way", () => {
		expect(invokeOf(step("read", 0), undefined)).toBe("direct");
		expect(invokeOf(step("act", 0), undefined), "an act runs at once only where it states it").toBe("form");
		expect(invokeOf(step("read", 1), undefined)).toBe("form");
	});

	it("runs a call as it states where its inputs fit, and refuses a way they don't", () => {
		expect(invokeOf(step("act", 0), "direct")).toBe("direct");
		expect(invokeOf(step("act", 1, 0), "direct"), "the input left open is optional").toBe("direct");
		expect(invokeOf(step("act", 1), "inline")).toBe("inline");
		expect(invokeOf(step("act", 2), "form")).toBe("form");
		expect(() => invokeOf(step("act", 1), "direct")).toThrow(runsImmediatelyRefusal("Notes-replyToNote", 1));
		expect(() => invokeOf(step("act", 2), "inline")).toThrow(inlineInputRefusal("Notes-replyToNote", 2));
	});
});

describe("a label reads a markdown title as its words", () => {
	const rels = { name: LinkRelations.NAME.rel };
	const titled = (name: string, mediaType?: string) =>
		composeDisplayLabel({ rels, getProperty: (field) => (field === "name" ? name : undefined), displayLabel: { key: "name", through: false, mediaType }, id: "a-row" });
	const markdown = (name: string) => titled(name, MEDIA_TYPE.markdown);

	it("reads a link as its text, and code and emphasis as what they hold", () => {
		expect(markdown("[Workarounds](workarounds.md): W1 **security** and `P1`, `L5`")).toBe("Workarounds: W1 security and P1, L5");
	});

	it("reads lines as one and keeps the characters a name writes that aren't markup", () => {
		expect(markdown("snake_case_name\nV3 to V4; 2 < 3")).toBe("snake_case_name V3 to V4; 2 < 3");
	});

	it("titles a record by its id where its title writes no words", () => {
		expect(markdown("![](chart.png)")).toBe("a-row");
	});

	it("keeps the characters of a name its type doesn't declare markdown", () => {
		expect(titled("__init__.py")).toBe("__init__.py");
		expect(markdown("__init__.py")).toBe("init.py");
	});

	it("reads a linked body as words, and leaves the title's source for a surface that renders it", () => {
		const args = { rels: undefined, getProperty: () => undefined, bodyContents: ["a `code` body"], id: "a-note" };
		expect(composeDisplayLabel(args)).toBe("a code body");
		expect(composeTitle(args)).toBe("a `code` body");
	});
});
