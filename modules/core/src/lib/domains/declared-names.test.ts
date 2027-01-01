/** Registration refuses a type one of whose names an address or the served context would read as something else, and the types stay as they were. */
import { MADE_HERE } from "./record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { resolveOrigin } from "../adapters/source-files.js";
import { textFieldsOf } from "../test/declared-types.js";
import { getDefaultWorld } from "../test/lib.js";
import { declareDomain } from "./declared-at.js";
import { longNamesRefusal, MAX_NAME_LENGTH, prefixClashRefusal, prefixNamedRefusal, sharedAddressRefusal, unplainNamesRefusal } from "./declared-names.js";
import { mapDefinitionsToDomains, registerDomains } from "./domains.js";
import { getJsonLdContext } from "./hypermedia.js";
import { documentLoader, jsonld } from "./jsonld-loader.js";
import { recordsAt } from "./resource-identity.js";
import { ARTIFACTS_PATH } from "./served-paths.js";
import { Access, HAIBUN_NS, HAIBUN_PREFIX, LinkRelations, RECORD_PREFIX, UNSERVED_RECORDS, type THypermediaTopology } from "./resources.js";
import { NAMESPACE } from "./vocabularies.js";

const VOCABULARY = "https://vocabulary.example/ns#";
/** The declaration of a type under the domain `key`, with what `declares` states beside its id. */
const typeOf = (persistedAs: string, declares: Partial<Pick<THypermediaTopology, "properties" | "edges" | "namespaces">> = {}, key = persistedAs.toLowerCase()) =>
	declareDomain({
		selectors: [key],
		schema: z.object({ ...textFieldsOf(declares.properties), id: z.string(), generatedAtTime: z.string() }),
		description: persistedAs,
		topology: {
			persistedAs,
			identity: MADE_HERE,
			id: "id",
			accessLevel: Access.confidential,
			...declares,
			properties: { id: LinkRelations.IDENTIFIER.rel, ...declares.properties },
		},
	});
/** The longest name a type can declare, and one a letter longer. */
const [LONGEST, TOO_LONG] = ["N".repeat(MAX_NAME_LENGTH), "N".repeat(MAX_NAME_LENGTH + 1)];
const NOTE = typeOf("Note", { namespaces: { app: VOCABULARY } });

describe("the names a persisted type declares", () => {
	it.each([
		["a name another type has in another case, whose records would share its addresses", typeOf("NOTE", {}, "notes"), sharedAddressRefusal("NOTE", "notes", "Note", "note")],
		["another type's own name under another domain", typeOf("Note", {}, "memo"), sharedAddressRefusal("Note", "memo", "Note", "note")],
		["a name an address reads as a path", typeOf("..", {}, "parent"), unplainNamesRefusal("..", "parent", [".."])],
		["a name with a hyphen, which a store's table can't hold", typeOf("Two-parts", {}, "parts"), unplainNamesRefusal("Two-parts", "parts", ["Two-parts"])],
		["the prefix the records' addresses use", typeOf(RECORD_PREFIX), prefixNamedRefusal(RECORD_PREFIX, RECORD_PREFIX, [RECORD_PREFIX])],
		["a standard vocabulary's prefix", typeOf("prov"), prefixNamedRefusal("prov", "prov", ["prov"])],
		["another type's prefix", typeOf("app"), prefixNamedRefusal("app", "app", ["app"])],
		["a field that isn't a plain name", typeOf("Memo", { properties: { "a b": LinkRelations.NAME.rel } }), unplainNamesRefusal("Memo", "memo", ["a b"])],
		["a name longer than a store's table holds", typeOf(TOO_LONG, {}, "long"), longNamesRefusal(TOO_LONG, "long", [TOO_LONG])],
		["a field's longer name", typeOf("Memo", { properties: { [TOO_LONG]: LinkRelations.NAME.rel } }), longNamesRefusal("Memo", "memo", [TOO_LONG])],
		["an edge's longer name", typeOf("Memo", { edges: { [TOO_LONG]: { rel: LinkRelations.MENTIONS.rel, range: "Note" } } }), longNamesRefusal("Memo", "memo", [TOO_LONG])],
		["a field named as a prefix", typeOf("Memo", { properties: { [RECORD_PREFIX]: LinkRelations.NAME.rel } }), prefixNamedRefusal("Memo", "memo", [RECORD_PREFIX])],
		["an edge named as a prefix", typeOf("Memo", { edges: { oa: { rel: LinkRelations.MENTIONS.rel, range: "Note" } } }), prefixNamedRefusal("Memo", "memo", ["oa"])],
		[
			"a standard's prefix for another namespace",
			typeOf("Memo", { namespaces: { schema: VOCABULARY } }),
			prefixClashRefusal("Memo", "memo", "schema", VOCABULARY, NAMESPACE.schema),
		],
		[
			"haibun's prefix for another namespace",
			typeOf("Memo", { namespaces: { [HAIBUN_PREFIX]: VOCABULARY } }),
			prefixClashRefusal("Memo", "memo", HAIBUN_PREFIX, VOCABULARY, HAIBUN_NS),
		],
	])("are refused for %s", (_what, declaration, refusal) => {
		const world = getDefaultWorld();
		registerDomains(world, [[NOTE]]);
		const before = Object.keys(world.domains);
		expect(() => registerDomains(world, [[declaration]])).toThrow(refusal);
		expect(Object.keys(world.domains)).toEqual(before);
		expect(() => mapDefinitionsToDomains([NOTE, declaration], resolveOrigin)).toThrow(refusal);
	});

	it("can each be as long as a store's table holds", () => {
		const longest = typeOf(LONGEST, {
			properties: { [LONGEST.toLowerCase()]: LinkRelations.NAME.rel },
			edges: { [`m${LONGEST.slice(1)}`]: { rel: LinkRelations.MENTIONS.rel, range: "Note" } },
		});
		expect(() => mapDefinitionsToDomains([NOTE, longest], resolveOrigin)).not.toThrow();
	});

	it("can bind a prefix to the namespace it already stands for, as types of one vocabulary do", () => {
		const domains = mapDefinitionsToDomains([NOTE, typeOf("Memo", { namespaces: { app: VOCABULARY, schema: NAMESPACE.schema } })], resolveOrigin);
		expect(getJsonLdContext(domains, HAIBUN_NS, UNSERVED_RECORDS)["@context"]).toMatchObject({
			app: VOCABULARY,
			schema: NAMESPACE.schema,
			[RECORD_PREFIX]: UNSERVED_RECORDS.namespace,
		});
	});

	it("keep a field that another type is named as in its own type's scope, so the type's name stays the term of its class", () => {
		const context = getJsonLdContext(mapDefinitionsToDomains([typeOf("colour"), typeOf("Memo", { properties: { colour: LinkRelations.NAME.rel } })], resolveOrigin), HAIBUN_NS)[
			"@context"
		];
		expect(context.colour).toMatchObject({ "@id": `${HAIBUN_PREFIX}:colour` });
		expect(context.Memo).toHaveProperty(["@context", "colour"]);
	});

	it("expand an address to an IRI, and a path the instance serves to its address on the instance that holds the record", async () => {
		const memo = typeOf("Memo", { properties: { page: LinkRelations.URL.rel, shot: LinkRelations.ARTIFACT_PATH.rel, place: LinkRelations.HOST_PATH.rel } });
		const context = getJsonLdContext(mapDefinitionsToDomains([memo], resolveOrigin), HAIBUN_NS, recordsAt("https://actuality.example"));
		const stated = { ...context, "@type": "Memo", page: "https://site.example/a", shot: "featn-1/image/door.png", place: "/srv/memo" };
		const [node] = await jsonld.expand(stated, { documentLoader });
		expect(Object.values(node ?? {})).toEqual(
			expect.arrayContaining([[{ "@id": "https://site.example/a" }], [{ "@id": `https://actuality.example${ARTIFACTS_PATH}featn-1/image/door.png` }], [{ "@value": "/srv/memo" }]]),
		);
	});
});
