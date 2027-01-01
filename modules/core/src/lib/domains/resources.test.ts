import { referenceTo } from "../records/domains/unit.js";
import { describe, it, expect } from "vitest";
import * as z from "zod";
import { NAMED_INFORMATION_SHA256 } from "./content-address.js";
import { errorDetail } from "./util.js";
import {
	type TAnchorSource,
	LinkRelations,
	REL_CONTEXT,
	REL_RANGE,
	EdgePredicates,
	edgeRel,
	getRelRange,
	isReplyEdge,
	isSubPropertyOf,
	DISCOURSE_RELS,
	NoteSchema,
	noteDomainDefinition,
	NOTE_LABEL,
	getPropertyDefinitions,
	PRINCIPAL_LABEL,
	SpecificResourceSchema,
	TextQuoteSelectorSchema,
	SPECIFIC_RESOURCE_LABEL,
	TEXT_QUOTE_SELECTOR_LABEL,
	FRAGMENT_SELECTOR_LABEL,
	roleRels,
	fromActorRels,
	toActorRels,
	HAIBUN_NS,
	haibunNsForHost,
	CONTEXT_DOCUMENT,
	contextDocumentAddress,
	assertNoteGrounded,
	isPersisted,
	anchorPart,
	quotedEvidence,
	EVIDENCE_EDGE,
	BODY_DIGEST,
	BODY_LABEL,
	SOURCE_DIGEST,
	SOURCE_DIGEST_ISSUE,
	type TDiscourseStore,
	Access,
	ACCESS_BROADEST_FIRST,
	type AccessLevel,
	AccessQuery,
	PROPERTY_HOLDS,
} from "./resources.js";
import { MEDIA_TYPE } from "./media-types.js";
import type { QuadStore } from "../steps/pipelines/quad-store.js";
import {
	bodyDomainDefinition,
	principalDomainDefinition,
	readingDomainDefinition,
	specificResourceDomainDefinition,
	textQuoteSelectorDomainDefinition,
} from "./resource-domains.js";
import { inTestStep, storeOfDomains, TEST_LEVELS } from "../test/declared-types.js";
import { recordOf } from "../records/pipelines/record-reads.js";
import { RelSchema, getJsonLdContext, buildConcernCatalog } from "./hypermedia.js";
import { mapDefinitionsToDomains } from "./domains.js";
import { replyAudienceRefusal, writeAnnotation, type TNoteWriter } from "../records/pipelines/discourse-writes.js";
import { fieldRefusal } from "./refusal-terms.js";
import { anchorDigestWithoutSourceRefusal, anchorStaleBodyRefusal } from "../records/pipelines/anchor-digests.js";
import { WIDER_THAN_EDGE_TARGET } from "../records/derivations/level-bounds.js";
import { ungroundedNoteRefusal } from "./discourse-writes.js";
import { MAKER, vocabularyUnboundRefusal } from "./domain-topology.js";
import { callerAt, runInCall } from "./capability-context.js";
import { EVERY_ACTION } from "./actions.js";
import {
	AS_AUDIENCE,
	AS_TO,
	OA_ANNOTATION,
	OA_EXACT,
	OA_HAS_SELECTOR,
	OA_HAS_SOURCE,
	OA_PREFIX,
	OA_SPECIFIC_RESOURCE,
	OA_SUFFIX,
	OA_TEXT_QUOTE_SELECTOR,
	PROV_AGENT,
	PROV_ENTITY,
	RDFS_CLASS,
	RDFS_SUB_CLASS_OF,
	RDFS_SUB_PROPERTY_OF,
	RDF_PROPERTY,
	SCHEMA_AUTHOR,
	SCHEMA_NAME,
	SEC_CONTROLLER,
} from "./vocabularies.js";
import { resolveOrigin } from "../adapters/source-files.js";

describe("LinkRelations extensions", () => {
	// These tests don't restate the vocabulary. A copy would make every addition a two-file edit and would assert only
	// that the copy matches. The tests assert what must hold of every entry, including entries added later.
	it("every rel parses as a rel", () => {
		for (const entry of Object.values(LinkRelations)) expect(() => RelSchema.parse(entry.rel)).not.toThrow();
	});

	it("every rel has a uri under a prefix the published context declares", () => {
		const ctx = (getJsonLdContext({}, HAIBUN_NS) as { "@context": Record<string, unknown> })["@context"];
		for (const entry of Object.values(LinkRelations)) {
			expect(entry.uri, entry.rel).toMatch(/^[a-z]+:\S+$/);
			const prefix = entry.uri.slice(0, entry.uri.indexOf(":"));
			expect(ctx[prefix], `${entry.rel} uses the ${prefix} prefix`).toBeDefined();
		}
	});

	it("two rels don't use the same name, and two rels don't share a uri", () => {
		const rels = Object.values(LinkRelations).map((e) => e.rel);
		expect(new Set(rels).size).toBe(rels.length);
		// A shared uri would be two names for one thing.
		const byUri = new Map<string, string[]>();
		for (const e of Object.values(LinkRelations)) byUri.set(e.uri, [...(byUri.get(e.uri) ?? []), e.rel]);
		const shared = [...byUri.entries()].filter(([, names]) => names.length > 1).map(([uri, names]) => `${uri}: ${names.join(", ")}`);
		expect(shared).toEqual([]);
	});

	it("REL_CONTEXT publishes every rel at its declared uri", () => {
		for (const entry of Object.values(LinkRelations)) expect(REL_CONTEXT[entry.rel as keyof typeof REL_CONTEXT], entry.rel).toBe(entry.uri);
	});

	it("isReplyEdge returns true for edge-like PROV / SOSA reply rels", () => {
		expect(isReplyEdge(LinkRelations.WAS_INFORMED_BY.rel)).toBe(true);
		expect(isReplyEdge(LinkRelations.INVALIDATED.rel)).toBe(true);
		expect(isReplyEdge(LinkRelations.WAS_STARTED_BY.rel)).toBe(true);
		expect(isReplyEdge(LinkRelations.MADE_BY_SENSOR.rel)).toBe(true);
	});

	it("isReplyEdge returns true for all discourse rels", () => {
		for (const rel of DISCOURSE_RELS) {
			expect(isReplyEdge(rel)).toBe(true);
		}
	});

	it("isReplyEdge returns false for value-typed predicates", () => {
		expect(isReplyEdge(LinkRelations.PHENOMENON_TIME.rel)).toBe(false);
		expect(isReplyEdge(LinkRelations.SCHEMA_RESULT.rel)).toBe(false);
		expect(isReplyEdge(LinkRelations.ACCESS_LEVEL.rel)).toBe(false);
	});

	it("isSubPropertyOf walks transitively to an indirect ancestor, not only the direct parent", () => {
		// wasAttributedTo → fromActor → inRoleOf: the walk must reach the grandparent, not stop at the direct parent.
		expect(isSubPropertyOf(LinkRelations.WAS_ATTRIBUTED_TO.rel, LinkRelations.FROM_ACTOR.rel)).toBe(true); // direct parent
		expect(isSubPropertyOf(LinkRelations.WAS_ATTRIBUTED_TO.rel, LinkRelations.IN_ROLE_OF.rel)).toBe(true); // two hops up
		expect(isSubPropertyOf(LinkRelations.STARTED_AT_TIME.rel, LinkRelations.START_TIME.rel)).toBe(true); // a gantt time rel reaches its upper concept
		expect(isSubPropertyOf(LinkRelations.ENDED_AT_TIME.rel, LinkRelations.END_TIME.rel)).toBe(true);
	});

	it("isSubPropertyOf doesn't reach an unrelated concept through a sibling parent", () => {
		expect(isSubPropertyOf(LinkRelations.STARTED_AT_TIME.rel, LinkRelations.END_TIME.rel)).toBe(false);
		expect(isSubPropertyOf(LinkRelations.STARTED_AT_TIME.rel, LinkRelations.IN_REPLY_TO.rel)).toBe(false);
	});

	it("a prerequisite rel reaches the order it names as its parent", () => {
		expect(isSubPropertyOf(LinkRelations.DEPENDS_ON.rel, LinkRelations.INTERVAL_AFTER.rel)).toBe(true);
	});

	it("range is declared on every entry", () => {
		for (const entry of Object.values(LinkRelations)) {
			expect(Object.values(REL_RANGE)).toContain(entry.range);
		}
	});

	it("every reply-edge rel has range: 'iri'", () => {
		for (const entry of Object.values(LinkRelations)) {
			if (isReplyEdge(entry.rel)) expect(entry.range).toBe("iri");
		}
	});

	it("getRelRange returns the correct range for each rel", () => {
		expect(getRelRange(LinkRelations.IN_REPLY_TO.rel)).toBe("iri");
		expect(getRelRange(LinkRelations.WAS_INFORMED_BY.rel)).toBe("iri");
		expect(getRelRange(LinkRelations.MADE_BY_SENSOR.rel)).toBe("iri");
		expect(getRelRange(LinkRelations.NARRATE.rel)).toBe("iri");
		expect(getRelRange(LinkRelations.PHENOMENON_TIME.rel)).toBe("literal");
		expect(getRelRange(LinkRelations.CONTEXT.rel)).toBe("container");
		expect(getRelRange(LinkRelations.HAS_RESULT.rel)).toBe("container");
	});

	it("getRelRange returns undefined for unknown rels", () => {
		expect(getRelRange("not-a-rel")).toBeUndefined();
	});
});

describe("LinkRelations self-consistency: a class doesn't render as a super-property (§1b)", () => {
	const entries = Object.values(LinkRelations);
	const declaredRels = new Set(entries.map((e) => e.rel));

	it("every subPropertyOf target names a declared property rel", () => {
		for (const e of entries) {
			const sp = (e as { subPropertyOf?: string | string[] }).subPropertyOf;
			for (const parent of sp === undefined ? [] : Array.isArray(sp) ? sp : [sp]) expect(declaredRels, `${e.rel} subPropertyOf ${parent}`).toContain(parent);
		}
	});

	it("every rel's URI names a property with a lowercase local name and not a class, which excludes the temporalInstant category error", () => {
		for (const e of entries) {
			const local = e.uri.split(/[:#/]/).pop() ?? "";
			if (local) expect(local, `${e.rel} → ${e.uri} must be a property (lowercase local name) and not a class`).toBe(local.charAt(0).toLowerCase() + local.slice(1));
		}
	});
});

describe("EdgePredicates PROV and SOSA entries", () => {
	it("resolves PROV and SOSA edge rels through edgeRel()", () => {
		expect(edgeRel("wasInformedBy")).toBe("wasInformedBy");
		expect(edgeRel("invalidated")).toBe("invalidated");
		expect(edgeRel("madeBySensor")).toBe("madeBySensor");
	});

	it("each PROV and SOSA EdgePredicate key exists in the exported object", () => {
		expect(EdgePredicates.wasInformedBy).toBeDefined();
		expect(EdgePredicates.invalidated).toBeDefined();
		expect(EdgePredicates.madeBySensor).toBeDefined();
	});
});

describe("getJsonLdContext prefix declarations", () => {
	it("declares the prov, sosa, schema, otel and hbn prefixes", () => {
		const out = getJsonLdContext({}, HAIBUN_NS) as { "@context": Record<string, unknown> };
		const ctx = out["@context"];
		expect(ctx.prov).toBe("http://www.w3.org/ns/prov#");
		expect(ctx.sosa).toBe("http://www.w3.org/ns/sosa/");
		expect(ctx.schema).toBe("https://schema.org/");
		expect(ctx.otel).toBe("https://opentelemetry.io/schemas/");
		expect(ctx.hbn).toBe(HAIBUN_NS);
	});

	it("declares the as, foaf and dcterms prefixes and doesn't declare a haibun prefix", () => {
		const out = getJsonLdContext({}, HAIBUN_NS) as { "@context": Record<string, unknown> };
		const ctx = out["@context"];
		expect(ctx.as).toBe("https://www.w3.org/ns/activitystreams#");
		expect(ctx.foaf).toBe("http://xmlns.com/foaf/0.1/");
		expect(ctx.dcterms).toBe("http://purl.org/dc/terms/");
		expect(ctx.haibun).toBeUndefined();
	});

	it("binds hbn under a given host, or under the canonical stem without one", () => {
		expect((getJsonLdContext({}, haibunNsForHost("https://192.0.2.9:8223"))["@context"] as Record<string, unknown>).hbn).toBe("https://192.0.2.9:8223/ns/");
		expect((getJsonLdContext({}, HAIBUN_NS)["@context"] as Record<string, unknown>).hbn).toBe(HAIBUN_NS);
	});

	it("states the context document at the address the route that serves it stands at", () => {
		expect(contextDocumentAddress(haibunNsForHost("https://192.0.2.9:8223"))).toBe("https://192.0.2.9:8223/ns/context.jsonld");
		expect(contextDocumentAddress(HAIBUN_NS)).toBe(`${HAIBUN_NS}context.jsonld`);
		expect(new URL(contextDocumentAddress(HAIBUN_NS)).pathname, "the address a record states is the route, under any host").toBe(CONTEXT_DOCUMENT.namespace);
	});

	it("doesn't declare a consumer vocabulary, because a consumer declares its prefixes in topology.namespaces", () => {
		const out = getJsonLdContext({}, HAIBUN_NS) as { "@context": Record<string, unknown> };
		const ctx = out["@context"];
		expect(ctx.cred).toBeUndefined();
		expect(ctx.vcstatus).toBeUndefined();
		const domains = {
			c: {
				topology: { persistedAs: "C", type: "exv:C", id: "id", namespaces: { exv: "https://vocab.example/ns#" }, properties: { id: LinkRelations.IDENTIFIER.rel } },
				schema: z.object({}),
			},
		} as unknown as Parameters<typeof getJsonLdContext>[0];
		const withConsumer = (getJsonLdContext(domains, HAIBUN_NS) as { "@context": Record<string, unknown> })["@context"];
		expect(withConsumer.exv).toBe("https://vocab.example/ns#");
	});

	it("maps a property or edge to its declared IRI in place of the rel's default", () => {
		const domains = {
			c: {
				topology: {
					persistedAs: "Shipment",
					type: "exv:Shipment",
					id: "id",
					properties: { id: LinkRelations.IDENTIFIER.rel, trackingIndex: { rel: LinkRelations.CONTEXT.rel, iri: "exv:trackingIndex" } },
					edges: { shipmentStatus: { range: "StatusList", rel: LinkRelations.CONTEXT.rel, iri: "exv:shipmentStatus" } },
				},
				schema: z.object({}),
			},
		} as unknown as Parameters<typeof getJsonLdContext>[0];
		expect(getJsonLdContext(domains, HAIBUN_NS)["@context"].Shipment).toMatchObject({
			"@context": { trackingIndex: { "@id": "exv:trackingIndex" }, shipmentStatus: { "@id": "exv:shipmentStatus" } },
		});
	});

	it("merges a persisted domain's own namespace prefixes into the served context", () => {
		const domains = {
			x: { topology: { persistedAs: "X", type: "ex:X", id: "id", properties: { id: LinkRelations.IDENTIFIER.rel }, namespaces: { ex: `${HAIBUN_NS}ex#` } }, schema: z.object({}) },
		} as unknown as Parameters<typeof getJsonLdContext>[0];
		const ctx = (getJsonLdContext(domains, HAIBUN_NS) as { "@context": Record<string, unknown> })["@context"];
		expect(ctx.ex).toBe(`${HAIBUN_NS}ex#`);
	});

	it("keeps the validity-window rels general (hbn:): a consumer overrides the served IRI per field", () => {
		expect(LinkRelations.VALID_UNTIL.rel).toBe("validUntil");
		expect(LinkRelations.VALID_UNTIL.uri).toBe("hbn:validUntil");
		expect(REL_CONTEXT.validUntil).toBe("hbn:validUntil");
		expect(getRelRange(LinkRelations.VALID_FROM.rel)).toBe("literal");
		expect(getRelRange(LinkRelations.VALID_UNTIL.rel)).toBe("literal");
	});
});

describe("getJsonLdContext top-level term fallback", () => {
	const persistedDomain = (persistedAs: string, type: string, properties: Record<string, string | { rel: string; iri: string }>) => ({
		topology: { persistedAs, type, id: "id", concerns: { persisted: true }, properties: { id: LinkRelations.IDENTIFIER.rel, ...properties } },
		schema: z.object({}),
	});

	it("emits a top-level term when every domain maps it to the same @id", () => {
		const name = { rel: LinkRelations.NAME.rel, iri: SCHEMA_NAME };
		const domains = { a: persistedDomain("A", "ex:A", { name }), b: persistedDomain("B", "ex:B", { name }) } as unknown as Parameters<typeof getJsonLdContext>[0];
		expect(getJsonLdContext(domains, HAIBUN_NS)["@context"].name).toMatchObject({ "@id": SCHEMA_NAME });
	});

	it("gives each type's field its own term, a subproperty of its rel, so two fields that share a rel stay apart", () => {
		const domains = { a: persistedDomain("Email", "ex:Email", { folder: LinkRelations.CONTEXT.rel, account: LinkRelations.CONTEXT.rel }) } as unknown as Parameters<
			typeof getJsonLdContext
		>[0];
		const out = getJsonLdContext(domains, HAIBUN_NS) as {
			"@context": Record<string, { "@context"?: Record<string, Record<string, unknown>> }>;
			"@graph": Array<Record<string, unknown>>;
		};
		expect(out["@context"].Email?.["@context"]?.folder).toEqual({ "@id": "hbn:Email.folder" });
		expect(out["@context"].Email?.["@context"]?.account).toEqual({ "@id": "hbn:Email.account" });
		expect(out["@graph"].find((n) => n["@id"] === "hbn:Email.folder")?.[RDFS_SUB_PROPERTY_OF]).toEqual({ "@id": REL_CONTEXT[LinkRelations.CONTEXT.rel] });
	});

	it("names an application type's own field in the vocabulary the type defines its terms in, and refuses one its namespaces don't bind", () => {
		const topology = { persistedAs: "Email", type: "app:Email", id: "id", vocabulary: "app", properties: { id: LinkRelations.IDENTIFIER.rel, folder: LinkRelations.CONTEXT.rel } };
		const bound = { a: { topology: { ...topology, namespaces: { app: "urn:app#" } }, schema: z.object({}) } } as unknown as Parameters<typeof getJsonLdContext>[0];
		const out = getJsonLdContext(bound, HAIBUN_NS) as { "@context": Record<string, { "@context"?: Record<string, Record<string, unknown>> }> };
		expect(out["@context"].Email?.["@context"]?.folder).toEqual({ "@id": "app:Email.folder" });
		const unbound = { a: { topology, schema: z.object({}) } } as unknown as Parameters<typeof getJsonLdContext>[0];
		expect(() => getJsonLdContext(unbound, HAIBUN_NS)).toThrow(vocabularyUnboundRefusal("Email", "app"));
	});

	it("omits a top-level term that maps to differing @ids across domains", () => {
		const domains = {
			a: persistedDomain("Article", "ex:Article", { author: LinkRelations.AUTHOR.rel }),
			list: persistedDomain("TrustedList", "ex:TrustedList", { author: LinkRelations.TAG.rel }),
		} as unknown as Parameters<typeof getJsonLdContext>[0];
		const ctx = (getJsonLdContext(domains, HAIBUN_NS) as { "@context": Record<string, unknown> })["@context"];
		expect(ctx.author).toBeUndefined();
		// each type's scoped @context still resolves it
		expect(ctx.Article).toMatchObject({ "@context": { author: { "@id": SCHEMA_AUTHOR } } });
		expect(ctx.TrustedList).toMatchObject({ "@context": { author: { "@id": "hbn:TrustedList.author" } } });
	});
});

describe("getJsonLdContext ontology @graph: each type's own class, with its declared @type IRI as a superclass", () => {
	const domainsOf = (...topologies: Record<string, unknown>[]) =>
		Object.fromEntries(
			topologies.map((topology, at) => [`t${at}`, { topology: { id: "id", properties: { id: LinkRelations.IDENTIFIER.rel }, ...topology }, schema: z.object({}) }]),
		) as unknown as Parameters<typeof getJsonLdContext>[0];
	type TOut = { "@context": Record<string, Record<string, unknown>>; "@graph": Array<Record<string, unknown>> };

	it("maps the type's term to its class, and states the declared IRI and each superclass on the class node", () => {
		const out = getJsonLdContext(domainsOf({ persistedAs: "P", type: SEC_CONTROLLER, subClassOf: PROV_AGENT }), HAIBUN_NS) as TOut;
		expect(out["@context"].P?.["@id"]).toBe("hbn:P");
		expect(out["@context"].P).not.toHaveProperty(RDFS_SUB_CLASS_OF); // an ontology keyword would make the term definition invalid
		const classNode = out["@graph"].find((n) => n["@id"] === "hbn:P");
		expect(classNode?.["@type"]).toBe(RDFS_CLASS);
		expect(classNode?.[RDFS_SUB_CLASS_OF]).toEqual([{ "@id": SEC_CONTROLLER }, { "@id": PROV_AGENT }]);
	});

	it("keeps the axioms of two types that declare one IRI on their own class nodes", () => {
		const out = getJsonLdContext(domainsOf({ persistedAs: "A", type: PROV_ENTITY, subClassOf: OA_ANNOTATION }, { persistedAs: "B", type: PROV_ENTITY }), HAIBUN_NS) as TOut;
		expect(out["@graph"].find((n) => n["@id"] === "hbn:A")?.[RDFS_SUB_CLASS_OF]).toEqual([{ "@id": PROV_ENTITY }, { "@id": OA_ANNOTATION }]);
		expect(out["@graph"].find((n) => n["@id"] === "hbn:B")?.[RDFS_SUB_CLASS_OF]).toEqual([{ "@id": PROV_ENTITY }]);
		expect(out["@graph"].find((n) => n["@id"] === PROV_ENTITY)).toBeUndefined();
	});

	it("omits rdfs:subClassOf from the class node when a type doesn't declare a type or a superclass", () => {
		const out = getJsonLdContext(domainsOf({ persistedAs: "A" }), HAIBUN_NS) as TOut;
		expect(out["@graph"].find((n) => n["@id"] === "hbn:A")).not.toHaveProperty(RDFS_SUB_CLASS_OF);
	});

	it("declares the Principal's class a sec:Controller and a prov:Agent, so the wasAttributedTo target is well-formed", () => {
		const out = getJsonLdContext(mapDefinitionsToDomains([principalDomainDefinition], resolveOrigin), HAIBUN_NS) as TOut;
		expect(out["@context"][PRINCIPAL_LABEL]?.["@id"]).toBe(`hbn:${PRINCIPAL_LABEL}`);
		expect(out["@graph"].find((n) => n["@id"] === `hbn:${PRINCIPAL_LABEL}`)?.[RDFS_SUB_CLASS_OF]).toEqual([{ "@id": SEC_CONTROLLER }, { "@id": PROV_AGENT }]);
	});
});

describe("roleRels: the ontology-derived role-attribution predicate set", () => {
	it("derives every rel declared subPropertyOf inRoleOf (and excludes the super-property itself)", () => {
		const set = roleRels();
		for (const rel of [LinkRelations.PERFORMED_BY.rel, LinkRelations.AUTHOR.rel, LinkRelations.WAS_ATTRIBUTED_TO.rel, LinkRelations.ATTRIBUTED_TO.rel]) {
			expect(set.has(rel)).toBe(true);
		}
		expect(set.has(LinkRelations.IN_ROLE_OF.rel)).toBe(false); // the abstract super-property is never a written edge
		expect(set.has(LinkRelations.IN_REPLY_TO.rel)).toBe(false); // a reply rel is not a role attribution
	});

	it("doesn't name a consumer vocabulary, because consumer actor edges classify through their declared upper-ontology rel", () => {
		for (const rel of ["issuer", "holder", "targetSubject", "verifier", "registeredIn", "presentedTo", "resolvedIssuer", "referencedDocument"]) {
			expect(getRelRange(rel)).toBeUndefined();
		}
	});

	it("treats prov:wasAttributedTo as a sub-property of inRoleOf and not the reverse, because a role target need not be a prov:Agent", () => {
		expect(isSubPropertyOf(LinkRelations.WAS_ATTRIBUTED_TO.rel, LinkRelations.IN_ROLE_OF.rel)).toBe(true);
		expect(isSubPropertyOf(LinkRelations.IN_ROLE_OF.rel, LinkRelations.WAS_ATTRIBUTED_TO.rel)).toBe(false);
	});

	it("declares each vocabulary's term for whom a record is attributed to beneath prov:wasAttributedTo, and neither who performs a task nor whom a record is for", () => {
		const { ATTRIBUTED_TO, AUTHOR, AS_ACTOR, PERFORMED_BY, AGENT, FORECAST_AGENT, ADDRESSED_TO, AUDIENCE } = LinkRelations;
		const attribution = ({ rel }: { rel: string }): boolean => isSubPropertyOf(rel, LinkRelations.WAS_ATTRIBUTED_TO.rel);
		expect([ATTRIBUTED_TO, AUTHOR, AS_ACTOR].map(attribution)).toEqual([true, true, true]);
		expect([PERFORMED_BY, AGENT, FORECAST_AGENT, ADDRESSED_TO, AUDIENCE].map(attribution)).toEqual([false, false, false, false, false]);
	});
});

describe("fromActor / toActor: the directional actor split under inRoleOf", () => {
	it("a concrete actor rel reaches inRoleOf transitively through its direction (performedBy → fromActor → inRoleOf)", () => {
		expect(isSubPropertyOf(LinkRelations.PERFORMED_BY.rel, LinkRelations.FROM_ACTOR.rel)).toBe(true);
		expect(isSubPropertyOf(LinkRelations.FROM_ACTOR.rel, LinkRelations.IN_ROLE_OF.rel)).toBe(true);
		expect(isSubPropertyOf(LinkRelations.PERFORMED_BY.rel, LinkRelations.IN_ROLE_OF.rel)).toBe(true); // so it is still a role rel
		expect(isSubPropertyOf(LinkRelations.TO_ACTOR.rel, LinkRelations.IN_ROLE_OF.rel)).toBe(true);
	});

	it("the split adds direction and keeps roleRels membership: every actor rel is still a role", () => {
		const roles = roleRels();
		for (const r of [...fromActorRels(), ...toActorRels()]) expect(roles.has(r)).toBe(true);
	});

	it("sorts the source-side actors (author/performedBy/attributedTo/wasAttributedTo) into fromActor, with declared rolePriority ordering", () => {
		const from = fromActorRels();
		for (const r of [LinkRelations.AUTHOR.rel, LinkRelations.PERFORMED_BY.rel, LinkRelations.ATTRIBUTED_TO.rel, LinkRelations.WAS_ATTRIBUTED_TO.rel])
			expect(from.has(r)).toBe(true);
		// declared rolePriority sets the ranked order, and a hand-kept list doesn't
		expect(LinkRelations.PERFORMED_BY.rolePriority).toBeGreaterThan(LinkRelations.AUTHOR.rolePriority);
		expect(LinkRelations.AUTHOR.rolePriority).toBeGreaterThan(LinkRelations.WAS_ATTRIBUTED_TO.rolePriority);
		expect(LinkRelations.WAS_ATTRIBUTED_TO.rolePriority).toBeGreaterThan(LinkRelations.ATTRIBUTED_TO.rolePriority);
	});

	it("excludes the abstract concepts from every derived set, because they classify and are never an edge label", () => {
		for (const set of [roleRels(), fromActorRels(), toActorRels()])
			for (const abstractRel of [LinkRelations.IN_ROLE_OF.rel, LinkRelations.FROM_ACTOR.rel, LinkRelations.TO_ACTOR.rel]) expect(set.has(abstractRel)).toBe(false);
	});
});

describe("getJsonLdContext ontology @graph: rdfs:subPropertyOf as an RDF statement, not a @context keyword", () => {
	it("states a role edge's super-property on its property node in @graph, and the scoped @context term stays only an IRI mapping", () => {
		const domains = {
			c: {
				topology: {
					persistedAs: "C",
					id: "id",
					properties: { id: LinkRelations.IDENTIFIER.rel },
					edges: { performedBy: { rel: LinkRelations.PERFORMED_BY.rel, range: "Principal" } },
				},
				schema: z.object({}),
			},
		} as unknown as Parameters<typeof getJsonLdContext>[0];
		const out = getJsonLdContext(domains, HAIBUN_NS) as {
			"@context": Record<string, { "@context"?: Record<string, Record<string, unknown>> }>;
			"@graph": Array<Record<string, unknown>>;
		};
		expect(out["@context"].C?.["@context"]?.performedBy).not.toHaveProperty(RDFS_SUB_PROPERTY_OF); // an ontology keyword would make the term definition invalid
		// performedBy declares fromActor as its parent on its property node. fromActor is a sub-property of inRoleOf.
		const performedByNode = out["@graph"].find((n) => n["@id"] === REL_CONTEXT[LinkRelations.PERFORMED_BY.rel]);
		expect(performedByNode?.["@type"]).toBe(RDF_PROPERTY);
		expect(performedByNode?.[RDFS_SUB_PROPERTY_OF]).toEqual({ "@id": REL_CONTEXT[LinkRelations.FROM_ACTOR.rel] });
	});

	it("a consumer edge declared with an upper-ontology rel + its own iri serves the consumer term and classifies under the pointer", () => {
		const domains = {
			c: {
				topology: {
					persistedAs: "C",
					id: "id",
					namespaces: { ex: "https://vocab.example/ns#" },
					properties: { id: LinkRelations.IDENTIFIER.rel },
					edges: { issuer: { rel: LinkRelations.FROM_ACTOR.rel, iri: "ex:issuer", range: "Principal", rolePriority: 80 } },
				},
				schema: z.object({}),
			},
		} as unknown as Parameters<typeof getJsonLdContext>[0];
		const out = getJsonLdContext(domains, HAIBUN_NS) as { "@context": Record<string, { "@context"?: Record<string, Record<string, unknown>> }> };
		const scoped = out["@context"].C?.["@context"];
		expect(scoped?.issuer?.["@id"]).toBe("ex:issuer"); // the consumer's own term, not the upper pointer's IRI
		expect((out["@context"] as Record<string, unknown>).ex).toBe("https://vocab.example/ns#");
	});

	it("omits rdfs:subPropertyOf from a property node whose rel doesn't declare a parent", () => {
		const domains = {
			a: { topology: { persistedAs: "A", id: "id", properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel } }, schema: z.object({}) },
		} as unknown as Parameters<typeof getJsonLdContext>[0];
		const out = getJsonLdContext(domains, HAIBUN_NS) as { "@graph": Array<Record<string, unknown>> };
		expect(out["@graph"].find((n) => n["@id"] === REL_CONTEXT[LinkRelations.NAME.rel])).not.toHaveProperty(RDFS_SUB_PROPERTY_OF);
	});
});

describe("Discourse rels", () => {
	it("all discourse rels are sub-properties of inReplyTo", () => {
		for (const rel of DISCOURSE_RELS) {
			expect(isSubPropertyOf(rel, LinkRelations.IN_REPLY_TO.rel)).toBe(true);
		}
	});

	it("each discourse rel has range: 'iri'", () => {
		for (const rel of DISCOURSE_RELS) {
			expect(getRelRange(rel)).toBe("iri");
		}
	});

	it("discourse rels have label and icon declared", () => {
		for (const rel of DISCOURSE_RELS) {
			const entry = Object.values(LinkRelations).find((e) => e.rel === rel);
			expect(entry).toBeDefined();
			expect((entry as { label?: string }).label).toBeTruthy();
			expect((entry as { icon?: string }).icon).toBeTruthy();
		}
	});

	it("DISCOURSE_RELS contains the 9 speech acts and not suggest, report, apply or revert", () => {
		expect(DISCOURSE_RELS).toContain("measure");
		expect(DISCOURSE_RELS).toContain("narrate");
		expect(DISCOURSE_RELS).toContain("question");
		expect(DISCOURSE_RELS).toContain("play");
		expect(DISCOURSE_RELS).toContain("changeRequest");
		expect(DISCOURSE_RELS).toContain("grant");
		expect(DISCOURSE_RELS).toContain("deny");
		expect(DISCOURSE_RELS).toContain("invoke");
		expect(DISCOURSE_RELS).toContain("revoke");
		expect(DISCOURSE_RELS).not.toContain("suggest");
		expect(DISCOURSE_RELS).not.toContain("report");
		expect(DISCOURSE_RELS).not.toContain("apply");
		expect(DISCOURSE_RELS).not.toContain("revert");
	});
});

describe("NoteSchema", () => {
	const baseNote = { id: "c1", body: "hello", generatedAtTime: new Date().toISOString(), accessLevel: Access.confidential };

	it("accepts a minimal valid Note without a discourse property", () => {
		expect(() => NoteSchema.parse({ id: "c1", author: "stepper:llm", generatedAtTime: new Date().toISOString(), accessLevel: Access.confidential })).not.toThrow();
	});

	it("accepts an author", () => {
		const withAuthor = { ...baseNote, author: "stepper:llm" };
		const parsed = NoteSchema.parse(withAuthor);
		expect(parsed.author).toBe("stepper:llm");
	});

	it("requires an author: every Note is attributed", () => {
		expect(() => NoteSchema.parse({ id: "c1", generatedAtTime: new Date().toISOString() })).toThrow();
	});
});

describe("noteDomainDefinition", () => {
	it("has the expected topology shape without a discourse property", () => {
		const t = noteDomainDefinition.topology;
		if (!isPersisted(t)) throw new Error("noteDomainDefinition must declare a persisted topology");
		expect(t.persistedAs).toBe(NOTE_LABEL);
		expect(t.id).toBe("id");
		expect((t.properties as Record<string, unknown>).discourse).toBeUndefined();
		expect(t.properties.author).toEqual({ rel: LinkRelations.ATTRIBUTED_TO.rel, holds: PROPERTY_HOLDS.address, signsAs: "served", maker: MAKER.source });
	});

	it("passes buildConcernCatalog validation", () => {
		const cat = buildConcernCatalog(mapDefinitionsToDomains([noteDomainDefinition], resolveOrigin), []);
		expect(cat.persisted[NOTE_LABEL]).toBeDefined();
	});

	it("declares Note a subclass of oa:Annotation: it carries oa:hasBody and oa:hasTarget", () => {
		const domains = mapDefinitionsToDomains([noteDomainDefinition], resolveOrigin);
		const out = getJsonLdContext(domains, HAIBUN_NS) as { "@graph": Array<Record<string, unknown>> };
		const classNode = out["@graph"].find((n) => n[RDFS_SUB_CLASS_OF] !== undefined && JSON.stringify(n).includes(OA_ANNOTATION));
		expect(classNode?.[RDFS_SUB_CLASS_OF]).toContainEqual({ "@id": OA_ANNOTATION });
	});
});

describe("Web Annotation rels (oa:)", () => {
	it("declares the target-anchoring rels with oa IRIs", () => {
		expect(LinkRelations.HAS_SOURCE.uri).toBe(OA_HAS_SOURCE);
		expect(LinkRelations.HAS_SELECTOR.uri).toBe(OA_HAS_SELECTOR);
		expect(LinkRelations.EXACT.uri).toBe(OA_EXACT);
		expect(LinkRelations.PREFIX.uri).toBe(OA_PREFIX);
		expect(LinkRelations.SUFFIX.uri).toBe(OA_SUFFIX);
	});

	it("hasSource and hasSelector are navigable links; the quote fields are literals", () => {
		expect(getRelRange("hasSource")).toBe("iri");
		expect(getRelRange("hasSelector")).toBe("iri");
		expect(getRelRange("exact")).toBe("literal");
		expect(getRelRange("prefix")).toBe("literal");
		expect(getRelRange("suffix")).toBe("literal");
	});

	it("resolves the Web Annotation edge predicates through edgeRel()", () => {
		expect(edgeRel("hasSource")).toBe("hasSource");
		expect(edgeRel("hasSelector")).toBe("hasSelector");
	});
});

describe("TextQuoteSelectorSchema", () => {
	it("requires the exact quote; prefix and suffix are optional disambiguation", () => {
		expect(() =>
			TextQuoteSelectorSchema.parse({ id: "s1", exact: "the quoted passage", generatedAtTime: new Date().toISOString(), accessLevel: Access.confidential }),
		).not.toThrow();
		expect(() => TextQuoteSelectorSchema.parse({ id: "s1", generatedAtTime: new Date().toISOString() })).toThrow();
	});

	it("accepts prefix and suffix", () => {
		const parsed = TextQuoteSelectorSchema.parse({
			id: "s1",
			exact: "passage",
			prefix: "before the ",
			suffix: " and after",
			generatedAtTime: new Date().toISOString(),
			accessLevel: Access.confidential,
		});
		expect(parsed.prefix).toBe("before the ");
		expect(parsed.suffix).toBe(" and after");
	});
});

describe("Web Annotation domain definitions", () => {
	it("SpecificResource is typed oa:SpecificResource and links hasSource + hasSelector", () => {
		const t = specificResourceDomainDefinition.topology;
		if (!isPersisted(t)) throw new Error("specificResourceDomainDefinition must declare a persisted topology");
		expect(t.persistedAs).toBe(SPECIFIC_RESOURCE_LABEL);
		expect(t.type).toBe(OA_SPECIFIC_RESOURCE);
		expect(t.edges?.hasSource, "the Body the store holds, whose text the anchor quotes, which bounds the anchor's level").toEqual({
			rel: LinkRelations.HAS_SOURCE.rel,
			range: BODY_LABEL,
			boundsLevel: true,
		});
		expect(t.edges?.hasSelector, "a passage it quotes, or a fragment of its media, which it owns").toEqual({
			rel: LinkRelations.HAS_SELECTOR.rel,
			range: [TEXT_QUOTE_SELECTOR_LABEL, FRAGMENT_SELECTOR_LABEL],
			owns: true,
		});
	});

	it("TextQuoteSelector is typed oa:TextQuoteSelector with the quote fields on the selector node, not the target", () => {
		const t = textQuoteSelectorDomainDefinition.topology;
		if (!isPersisted(t)) throw new Error("textQuoteSelectorDomainDefinition must declare a persisted topology");
		expect(t.persistedAs).toBe(TEXT_QUOTE_SELECTOR_LABEL);
		expect(t.type).toBe(OA_TEXT_QUOTE_SELECTOR);
		expect(t.properties.exact).toBe(LinkRelations.EXACT.rel);
		expect((specificResourceDomainDefinition.topology as { properties: Record<string, unknown> }).properties.exact).toBeUndefined();
	});

	it("both pass buildConcernCatalog validation and SpecificResourceSchema accepts a minimal individual", () => {
		const domains = mapDefinitionsToDomains([specificResourceDomainDefinition, textQuoteSelectorDomainDefinition], resolveOrigin);
		const cat = buildConcernCatalog(domains as Parameters<typeof buildConcernCatalog>[0], []);
		expect(cat.persisted[SPECIFIC_RESOURCE_LABEL]).toBeDefined();
		expect(cat.persisted[TEXT_QUOTE_SELECTOR_LABEL]).toBeDefined();
		expect(() =>
			SpecificResourceSchema.parse({ id: "sr1", generatedAtTime: new Date().toISOString(), [SOURCE_DIGEST]: "a digest", accessLevel: Access.confidential }),
		).not.toThrow();
	});
});

describe("isSubPropertyOf", () => {
	it("returns true for the rel itself (reflexive)", () => {
		expect(isSubPropertyOf("inReplyTo", "inReplyTo")).toBe(true);
	});

	it("returns true for declared sub-properties of inReplyTo", () => {
		expect(isSubPropertyOf("wasInformedBy", "inReplyTo")).toBe(true);
		expect(isSubPropertyOf("invalidated", "inReplyTo")).toBe(true);
		expect(isSubPropertyOf("wasStartedBy", "inReplyTo")).toBe(true);
		expect(isSubPropertyOf("madeBySensor", "inReplyTo")).toBe(true);
	});

	it("returns true for discourse rels as sub-properties of inReplyTo", () => {
		expect(isSubPropertyOf("narrate", "inReplyTo")).toBe(true);
		expect(isSubPropertyOf("changeRequest", "inReplyTo")).toBe(true);
		expect(isSubPropertyOf("grant", "inReplyTo")).toBe(true);
	});

	it("returns false for unrelated rels", () => {
		expect(isSubPropertyOf("name", "inReplyTo")).toBe(false);
		expect(isSubPropertyOf("hasBody", "inReplyTo")).toBe(false);
		expect(isSubPropertyOf("attributedTo", "inReplyTo")).toBe(false);
	});

	it("returns false for unknown rels", () => {
		expect(isSubPropertyOf("totallyMadeUp", "inReplyTo")).toBe(false);
	});
});

describe("isReplyEdge, generic chain walk", () => {
	it("recognises inReplyTo and its declared sub-properties", () => {
		expect(isReplyEdge("inReplyTo")).toBe(true);
		expect(isReplyEdge("wasInformedBy")).toBe(true);
		expect(isReplyEdge("invalidated")).toBe(true);
		expect(isReplyEdge("wasStartedBy")).toBe(true);
		expect(isReplyEdge("madeBySensor")).toBe(true);
	});

	it("recognises discourse rels as reply edges", () => {
		expect(isReplyEdge("narrate")).toBe(true);
		expect(isReplyEdge("measure")).toBe(true);
		expect(isReplyEdge("changeRequest")).toBe(true);
	});

	it("resolves predicate names through EdgePredicates", () => {
		expect(isReplyEdge("inReplyTo")).toBe(true);
	});

	it("rejects non-reply rels", () => {
		expect(isReplyEdge("hasBody")).toBe(false);
		expect(isReplyEdge("attributedTo")).toBe(false);
		expect(isReplyEdge("name")).toBe(false);
	});
});

describe("getPropertyDefinitions", () => {
	it("emits one record per LinkRelations entry", () => {
		const defs = getPropertyDefinitions();
		expect(defs.length).toBe(Object.keys(LinkRelations).length);
	});

	it("each record has id = rel name and iri = rel uri", () => {
		const defs = getPropertyDefinitions();
		const inReplyTo = defs.find((r) => r.id === LinkRelations.IN_REPLY_TO.rel);
		expect(inReplyTo).toBeDefined();
		expect(inReplyTo?.iri).toBe(LinkRelations.IN_REPLY_TO.uri);
		expect(inReplyTo?.range).toBe("iri");
	});

	it("propagates subPropertyOf for declared sub-properties", () => {
		const defs = getPropertyDefinitions();
		const wasInformedBy = defs.find((r) => r.id === "wasInformedBy");
		expect(wasInformedBy?.subPropertyOf).toBe("inReplyTo");
	});

	it("propagates subPropertyOf for discourse rels", () => {
		const defs = getPropertyDefinitions();
		for (const rel of DISCOURSE_RELS) {
			expect(defs.find((r) => r.id === rel)?.subPropertyOf).toBe("inReplyTo");
		}
	});

	it("propagates label and icon for discourse rels", () => {
		const defs = getPropertyDefinitions();
		const narrate = defs.find((r) => r.id === "narrate");
		expect(narrate?.label).toBeTruthy();
		expect(narrate?.icon).toBeTruthy();
	});

	it("propagates presentation for rels that declare it", () => {
		const defs = getPropertyDefinitions();
		expect(defs.find((r) => r.id === "hasBody")?.presentation).toBe("body");
		expect(defs.find((r) => r.id === "accessLevel")?.presentation).toBe("governance");
		expect(defs.find((r) => r.id === "name")?.presentation).toBe("summary");
	});

	it("leaves optional fields absent for rels that don't declare them", () => {
		const defs = getPropertyDefinitions();
		const tag = defs.find((r) => r.id === LinkRelations.TAG.rel);
		expect(tag?.subPropertyOf).toBeUndefined();
		expect(tag?.presentation).toBeUndefined();
		expect(tag?.label).toBeUndefined();
		expect(tag?.icon).toBeUndefined();
	});

	it("declares the addressee and the audience toActor members under their ActivityStreams IRIs, so an addressed act reads as a message to its addressee", () => {
		const declared = (rel: string) => getPropertyDefinitions().find((r) => r.id === rel);
		expect(declared(LinkRelations.ADDRESSED_TO.rel)?.subPropertyOf).toBe("toActor");
		expect(declared(LinkRelations.AUDIENCE.rel)?.subPropertyOf).toBe("toActor");
		expect([LinkRelations.ADDRESSED_TO.uri, LinkRelations.AUDIENCE.uri]).toEqual([AS_TO, AS_AUDIENCE]);
	});

	it("includes the RDFS rels themselves (subPropertyOf, label, range, icon, presentation)", () => {
		const defs = getPropertyDefinitions();
		const ids = new Set(defs.map((r) => r.id));
		expect(ids.has("subPropertyOf")).toBe(true);
		expect(ids.has("label")).toBe(true);
		expect(ids.has("range")).toBe(true);
		expect(ids.has("icon")).toBe(true);
		expect(ids.has("presentation")).toBe(true);
	});
});

/** A link vocabulary that doesn't type a link. These tests assert the annotation shape alone and not the facts a note's links state. */
const noLinkVocabulary = { relRange: () => undefined, isType: () => false, types: () => [], typeOf: () => undefined, locatedAt: () => undefined };

/** A minimal in-memory store that holds each record by its type and id, and each edge of a unit as a quad. Its read of
 *  records reads named records alone, and throws for another read. */
describe("assertNoteGrounded: every note is grounded", () => {
	const withEdges = (predicates: string[]) =>
		({ query: () => Promise.resolve(predicates.map((predicate) => ({ subject: "c1", predicate, object: "x" }))) }) as unknown as TDiscourseStore;
	it("passes for an oa:hasTarget edge (about a subject)", async () => {
		await expect(assertNoteGrounded(withEdges([LinkRelations.TARGET.rel]), "c1")).resolves.toBeUndefined();
	});
	it("passes for a reply-family edge (narrate is a sub-property of inReplyTo)", async () => {
		await expect(assertNoteGrounded(withEdges([LinkRelations.NARRATE.rel]), "c1")).resolves.toBeUndefined();
	});
	it("passes for an attachment edge", async () => {
		await expect(assertNoteGrounded(withEdges([LinkRelations.ATTACHMENT.rel]), "c1")).resolves.toBeUndefined();
	});
	it("throws when only hasBody and seqPath are present, because content and position don't ground a note in a subject", async () => {
		await expect(assertNoteGrounded(withEdges([LinkRelations.HAS_BODY.rel, LinkRelations.SEQ_PATH.rel]), "c1")).rejects.toThrow(ungroundedNoteRefusal("c1"));
	});
	it("reads the note's edges from the Note type, so the read doesn't look for it in every type", async () => {
		const patterns: unknown[] = [];
		const store = { query: (pattern: unknown) => (patterns.push(pattern), Promise.resolve([{ subject: "c1", predicate: LinkRelations.TARGET.rel, object: "x" }])) };
		await assertNoteGrounded(store as unknown as TDiscourseStore, "c1");
		expect(patterns).toEqual([{ subject: "c1", namedGraph: NOTE_LABEL }]);
	});
});

describe("writeAnnotation, self-contained on a store of the discourse types", () => {
	const discourseStore = () =>
		storeOfDomains([noteDomainDefinition, bodyDomainDefinition, specificResourceDomainDefinition, textQuoteSelectorDomainDefinition, readingDomainDefinition], TEST_LEVELS);
	/** The Body the note annotates, and the store holding it. */
	const DOC = {
		"@type": BODY_LABEL,
		id: "doc-1",
		accessLevel: Access.confidential,
		content: "Here is a passage of the document.",
		mediaType: MEDIA_TYPE.plain,
		generatedAtTime: "2026-07-01T00:00:00.000Z",
	};
	const holdingDoc = async () => {
		const store = discourseStore();
		await store.merge(DOC);
		return store;
	};
	const note = { label: BODY_LABEL, id: DOC.id, exact: "a passage", suffix: " of the document", text: "A note." };
	const written = { author: "did:site:0", at: DOC.generatedAtTime, accessLevel: Access.confidential };
	const edgeOf = async (store: QuadStore, label: string, subject: string, predicate: string) => (await store.query({ subject, predicate, namedGraph: label })).at(0)?.object;

	it("writes a grounded Note, hasTarget→ SpecificResource, hasSource→ the Body and hasSelector→ TextQuoteSelector without editing the Body", async () => {
		const store = await holdingDoc();
		const before = await store.query({ subject: DOC.id, namedGraph: BODY_LABEL });
		const { noteId, specificResourceId } = await writeAnnotation(store, noLinkVocabulary, written, note);
		expect(await edgeOf(store, NOTE_LABEL, noteId, LinkRelations.TARGET.rel)).toBe(specificResourceId);
		expect(await edgeOf(store, SPECIFIC_RESOURCE_LABEL, specificResourceId, LinkRelations.HAS_SOURCE.rel), "the SpecificResource points at the Body").toBe(DOC.id);
		expect(await recordOf(store, SPECIFIC_RESOURCE_LABEL, specificResourceId, AccessQuery.all), "it states the digest of the Body it quoted").toMatchObject({
			[SOURCE_DIGEST]: (await recordOf(store, BODY_LABEL, DOC.id, AccessQuery.all))?.[BODY_DIGEST],
		});
		expect(await store.query({ subject: DOC.id, namedGraph: BODY_LABEL }), "the Body isn't edited").toEqual(before);
		const selector = await recordOf(
			store,
			TEXT_QUOTE_SELECTOR_LABEL,
			String(await edgeOf(store, SPECIFIC_RESOURCE_LABEL, specificResourceId, LinkRelations.HAS_SELECTOR.rel)),
			AccessQuery.all,
		);
		expect(selector).toMatchObject({ exact: "a passage", suffix: " of the document" });
	});

	it("anchors a part of one text again as the same SpecificResource, and a part of an edited text as another", async () => {
		const store = await holdingDoc();
		const first = await writeAnnotation(store, noLinkVocabulary, written, note);
		expect(first.specificResourceId.startsWith(NAMED_INFORMATION_SHA256)).toBe(true);
		const selectorId = String(await edgeOf(store, SPECIFIC_RESOURCE_LABEL, first.specificResourceId, LinkRelations.HAS_SELECTOR.rel));
		expect(selectorId.startsWith(NAMED_INFORMATION_SHA256)).toBe(true);
		const again = await inTestStep("0.2", () => writeAnnotation(store, noLinkVocabulary, written, note));
		expect(again.specificResourceId).toBe(first.specificResourceId);
		await store.merge({ ...DOC, content: "Here is a passage of the document, edited." });
		const edited = await inTestStep("0.3", () => writeAnnotation(store, noLinkVocabulary, written, note));
		expect(edited.specificResourceId, "an anchor into the edited text").not.toBe(first.specificResourceId);
	});

	it("writes a note and its anchor at the level its writer states, and refuses a level broader than the quoted Body's", async () => {
		const leveled = storeOfDomains([noteDomainDefinition, bodyDomainDefinition, specificResourceDomainDefinition, textQuoteSelectorDomainDefinition, readingDomainDefinition], {
			...TEST_LEVELS,
			declared: (type) => ({ type, levels: ACCESS_BROADEST_FIRST }),
		});
		await leveled.merge({ ...DOC, accessLevel: Access.confidential });
		const atLevel = <T>(accessLevel: AccessLevel, write: (at: TNoteWriter) => Promise<T>) =>
			runInCall(callerAt({ held: [EVERY_ACTION], principal: undefined }), () => write({ ...written, accessLevel }));
		const remark = { ...note, text: "An unrestricted remark on the passage." };
		await expect(
			atLevel(Access.unrestricted, (at) => writeAnnotation(leveled, noLinkVocabulary, at, remark)),
			"an unrestricted note of a confidential Body",
		).rejects.toThrow(WIDER_THAN_EDGE_TARGET);
		await leveled.merge({ ...DOC, accessLevel: Access.disclosed });
		const { noteId, specificResourceId } = await atLevel(Access.unrestricted, (at) => writeAnnotation(leveled, noLinkVocabulary, at, remark));
		expect((await recordOf(leveled, NOTE_LABEL, noteId, AccessQuery.all))?.accessLevel, "an unrestricted note of a disclosed Body, which every reader reads").toBe(
			Access.unrestricted,
		);
		expect((await recordOf(leveled, SPECIFIC_RESOURCE_LABEL, specificResourceId, AccessQuery.all))?.accessLevel).toBe(Access.unrestricted);
	});

	it("posts a reply in the audience of the Note it annotates where it states that audience, and refuses another audience", async () => {
		const store = await holdingDoc();
		const GROUP = "https://a.example/actors/circle";
		const { noteId: posted } = await writeAnnotation(store, noLinkVocabulary, written, note);
		await store.merge({ accessLevel: Access.confidential, "@type": NOTE_LABEL, "@id": posted, [LinkRelations.AUDIENCE.rel]: referenceTo(NOTE_LABEL, GROUP) });
		const reply = { label: NOTE_LABEL, id: posted, exact: "A note", text: "A reply in the group." };
		const asCaller = <T>(write: () => Promise<T>) => runInCall(callerAt({ held: [EVERY_ACTION], principal: undefined }), write);
		const { noteId } = await asCaller(() => inTestStep("0.2", () => writeAnnotation(store, noLinkVocabulary, written, { ...reply, audience: GROUP })));
		expect(await edgeOf(store, NOTE_LABEL, noteId, LinkRelations.AUDIENCE.rel), "the reply, posted where the Note is").toBe(GROUP);
		const { noteId: kept } = await inTestStep("0.3", () => writeAnnotation(store, noLinkVocabulary, written, { ...reply, text: "A note to myself." }));
		expect(await edgeOf(store, NOTE_LABEL, kept, LinkRelations.AUDIENCE.rel), "a reply without an audience stays with its author").toBeUndefined();
		await expect(
			asCaller(() => inTestStep("0.4", () => writeAnnotation(store, noLinkVocabulary, written, { ...reply, audience: "https://a.example/actors/other" }))),
		).rejects.toThrow(replyAudienceRefusal(NOTE_LABEL, posted, "https://a.example/actors/other", GROUP));
	});

	it("anchors a note in the Body its writer showed, and refuses it where the Body changed after the writer showed it", async () => {
		const store = await holdingDoc();
		const digest = String((await recordOf(store, BODY_LABEL, DOC.id, AccessQuery.all))?.[BODY_DIGEST]);
		const { specificResourceId } = await writeAnnotation(store, noLinkVocabulary, written, { ...note, quoted: { id: DOC.id, digest } });
		expect(await recordOf(store, SPECIFIC_RESOURCE_LABEL, specificResourceId, AccessQuery.all)).toMatchObject({ [SOURCE_DIGEST]: digest });
		await store.merge({ ...DOC, content: "Here is a passage of the document, edited." });
		await expect(writeAnnotation(store, noLinkVocabulary, written, { ...note, quoted: { id: DOC.id, digest } })).rejects.toMatchObject(
			fieldRefusal(SOURCE_DIGEST, SOURCE_DIGEST_ISSUE.changed),
		);
	});

	it("is refused for a write of an anchor's digest without its source, so the digest it states is compared with the Body's", async () => {
		const store = await holdingDoc();
		const { specificResourceId } = await writeAnnotation(store, noLinkVocabulary, written, note);
		await expect(
			store.merge({ accessLevel: Access.confidential, "@type": SPECIFIC_RESOURCE_LABEL, "@id": specificResourceId, [SOURCE_DIGEST]: "a digest a caller chose" }),
		).rejects.toThrow(anchorDigestWithoutSourceRefusal({ label: SPECIFIC_RESOURCE_LABEL, id: specificResourceId }));
	});

	it("anchors at most eight passages of a value a text repeats, each apart from the one before", async () => {
		const store = discourseStore();
		const repeated = { ...DOC, id: "doc-repeated", content: "a ".repeat(20) };
		await store.merge(repeated);
		const digest = String((await recordOf(store, BODY_LABEL, repeated.id, AccessQuery.all))?.[BODY_DIGEST]);
		const evidence = await quotedEvidence(store, { id: repeated.id, digest, forms: [repeated.content] }, ["a"], DOC.generatedAtTime, Access.confidential);
		expect(evidence[EVIDENCE_EDGE.rel], "a passage for each of the first eight occurrences").toHaveLength(8);
	});

	it("refuses an anchor into an edited Body as it refuses one into a Body the store doesn't hold, so a refusal is the same whether a Body exists or not", async () => {
		const store = await holdingDoc();
		const part = { exact: "a passage" };
		// The refusal names the anchor and the Body, which differ between the two writes, so each name is read as a placeholder.
		const refusalOf = (source: TAnchorSource) =>
			anchorPart(store, source, part, DOC.generatedAtTime, { accessLevel: Access.confidential }).then(
				() => "written",
				(e: unknown) => errorDetail(e).replaceAll(/"[^"]*"/g, '"{name}"'),
			);
		const edited = await refusalOf({ id: DOC.id, digest: "the digest of an earlier text" });
		expect(edited).toContain(anchorStaleBodyRefusal({ label: SPECIFIC_RESOURCE_LABEL, id: "{name}" }, "{name}"));
		expect(await refusalOf({ id: "doc-2", digest: "a digest" }), "the refusal of a Body the store doesn't hold").toBe(edited);
	});
});
