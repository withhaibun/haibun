/** The updates of the records that are named from the record they are a part of, whose ids stated its id and not its type. */
import * as z from "zod";
import { MADE_HERE } from "../../domains/record-identity.js";
import { idFromRecord } from "../derivations/record-id.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { BODY_LABEL } from "../../domains/record-labels.js";
import { ACCESS_BROADEST_FIRST, PersistedVertexSchema, type TDomainDefinition } from "../../domains/resources.js";
import type { TRecordUpdate } from "../domains/record-updates.js";
import type { TNode, TRecordName } from "../domains/unit.js";

const FormSchema = z.object({ mediaType: z.string(), content: z.string() });
/** The shape of a Body whose id was `body-`, its owner's id, its kind and the media type its type declares for its text. */
const from: Pick<TDomainDefinition, "topology" | "schema"> = {
	schema: PersistedVertexSchema.extend({
		id: z.string(),
		content: z.string(),
		mediaType: z.string(),
		generatedAtTime: z.string(),
		representations: z.array(FormSchema).optional(),
		digest: z.string(),
	}),
	topology: {
		persistedAs: BODY_LABEL,
		identity: MADE_HERE,
		accessLevel: ACCESS_BROADEST_FIRST,
		id: "id",
		properties: {
			id: LinkRelations.IDENTIFIER.rel,
			content: LinkRelations.CONTENT.rel,
			mediaType: LinkRelations.MEDIA_TYPE.rel,
			representations: LinkRelations.TAG.rel,
			digest: LinkRelations.CONTENT_DIGEST.rel,
		},
	},
};

/** How the end of an id stated each media type. */
const MEDIA_ENDS = Object.values(MEDIA_TYPE).map((mediaType) => `-${mediaType.replace(/[^a-z0-9]+/gi, "-")}`);

/** Returns the id of a Body by its owner's type and id and its kind, or the id it has where that doesn't state its owner's. A Body that no record owns keeps its id. */
function named({ id }: TNode, owner: TRecordName | undefined): string {
	const [held, start] = [String(id), `body-${owner?.id}-`];
	const end = MEDIA_ENDS.filter((each) => held.endsWith(each)).sort((a, b) => b.length - a.length)[0];
	const kind = end === undefined || !held.startsWith(start) ? "" : held.slice(start.length, -end.length);
	return owner === undefined || kind === "" ? held : idFromRecord(BODY_LABEL, owner, kind);
}

export const updates: readonly TRecordUpdate[] = [{ outcome: "A Body's id states the type and the id of the record it is a part of", from, next: (body) => body, named }];
