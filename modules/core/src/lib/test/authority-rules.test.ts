import { MADE_HERE } from "../domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { Access } from "../domains/access-levels.js";
import { declareDomain } from "../domains/declared-at.js";
import { SIGNED_BODY_KIND } from "../domains/domain-topology.js";
import { dependentRequired } from "../domains/json-schema-of.js";
import { LinkRelations } from "../domains/link-relations.js";
import { MEDIA_TYPE } from "../domains/media-types.js";
import { PersistedVertexSchema } from "../domains/resource-identity.js";
import { unexpiringTypes } from "./authority-rules.js";

const Signed = PersistedVertexSchema.extend({
	id: z.string(),
	note: z.string().optional(),
	parent: z.string().optional(),
	until: z.string().optional(),
	signedDocument: z.string(),
});

/** A type named `label` that keeps a body of `kind`, and states when a record ends under `rel`. */
const keeping = (
	label: string,
	schema: z.ZodObject,
	{ kind, rel }: { kind: string; rel: typeof LinkRelations.EXPIRES.rel | typeof LinkRelations.VALID_UNTIL.rel | typeof LinkRelations.TAG.rel } = {
		kind: SIGNED_BODY_KIND,
		rel: LinkRelations.EXPIRES.rel,
	},
) =>
	declareDomain({
		selectors: [`test-${label}`],
		schema,
		description: `A ${label} the test declares.`,
		topology: {
			persistedAs: label,
			identity: MADE_HERE,
			accessLevel: Access.confidential,
			type: `test:${label}`,
			id: "id",
			properties: {
				id: LinkRelations.IDENTIFIER.rel,
				note: LinkRelations.NAME.rel,
				until: rel,
				signedDocument: { rel: LinkRelations.CONTENT.rel, mediaType: MEDIA_TYPE.json, kind },
			},
			edges: { parent: { rel: LinkRelations.IN_REPLY_TO.rel, range: label } },
		},
	});

describe("the types that confer authority without an expiry", () => {
	it("are those that keep a signed document and require its end neither of every record nor of each that names its parent", () => {
		const ending = Signed.extend({ until: z.string() });
		const declared = [
			keeping("Permanent", Signed),
			keeping("Untermed", ending, { kind: SIGNED_BODY_KIND, rel: LinkRelations.TAG.rel }),
			keeping("Expiring", ending),
			keeping("Credential", ending, { kind: SIGNED_BODY_KIND, rel: LinkRelations.VALID_UNTIL.rel }),
			keeping("Delegated", dependentRequired(Signed, { parent: ["until"] })),
			keeping("Noted", dependentRequired(Signed, { note: ["until"] })),
			keeping("Text", Signed, { kind: "text", rel: LinkRelations.EXPIRES.rel }),
		];
		expect(unexpiringTypes(declared)).toEqual(["Noted", "Permanent", "Untermed"]);
	});
});
