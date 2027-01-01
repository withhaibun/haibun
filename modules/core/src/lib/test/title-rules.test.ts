import { MADE_HERE } from "../domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { Access } from "../domains/access-levels.js";
import { declareDomain } from "../domains/declared-at.js";
import { SIGNED_BODY_KIND, type THypermediaTopology } from "../domains/domain-topology.js";
import { LinkRelations } from "../domains/link-relations.js";
import { MEDIA_TYPE } from "../domains/media-types.js";
import { PersistedVertexSchema } from "../domains/resource-identity.js";
import { untitledTypes } from "./title-rules.js";

/** A type named `label` whose records state an id, a `stated` text and what `topology` declares of them. */
const declaring = (label: string, { properties = {}, ...topology }: Partial<THypermediaTopology>) =>
	declareDomain({
		selectors: [`test-${label}`],
		schema: PersistedVertexSchema.extend({ id: z.string(), stated: z.string() }),
		description: `A ${label} the test declares.`,
		topology: {
			persistedAs: label,
			identity: MADE_HERE,
			accessLevel: Access.confidential,
			type: `test:${label}`,
			id: "id",
			properties: { id: LinkRelations.IDENTIFIER.rel, ...properties },
			...topology,
		},
	});
const content = (mediaType: string, kind?: string) => ({ stated: { rel: LinkRelations.CONTENT.rel, mediaType, ...(kind === undefined ? {} : { kind }) } });

describe("the types nothing titles", () => {
	it("are those that declare no title, no name, no text a reader reads and no part of their own", () => {
		const declared = [
			declaring("Declared", { displayLabel: "id" }),
			declaring("Named", { properties: { stated: LinkRelations.NAME.rel } }),
			declaring("Written", { properties: content(MEDIA_TYPE.markdown) }),
			declaring("Said", { properties: { stated: LinkRelations.CONTENT.rel } }),
			declaring("Owning", { edges: { part: { rel: LinkRelations.HAS_BODY.rel, range: "Written", owns: true } } }),
			declaring("Linked", { edges: { part: { rel: LinkRelations.HAS_BODY.rel, range: "Written" } } }),
			declaring("Signed", { properties: content(MEDIA_TYPE.plain, SIGNED_BODY_KIND) }),
			declaring("Structured", { properties: content(MEDIA_TYPE.json) }),
			declaring("Tagged", { properties: { stated: LinkRelations.TAG.rel } }),
		];
		expect(untitledTypes(declared)).toEqual(["Linked", "Signed", "Structured", "Tagged"]);
	});
});
