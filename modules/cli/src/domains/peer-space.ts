/**
 * The declarations of a peer space: an instance a supervisor provisions from a template for its owners, in a directory of its own under
 * the supervisor's `SPACES_DIR`, with its own port and origin. The request states the space's name, its owners' keys, its origins, its
 * quorum and the attesters it counts, its port and its host id; the record, which the supervisor's store holds at `private`, adds its directory, its status and when
 * its web server last served a request from outside.
 */
import * as z from "zod";
import { Access, GeneratedAtTimeTextSchema, LinkRelations, PRINCIPAL_LABEL, PersistedVertexSchema, type TDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { fromJsonText } from "@haibun/core/lib/domains/json-text.js";
import { COUNTED_QUORUM, eligibleAttesters, StatedQuorumSchema, type TStatedQuorum } from "@haibun/core/lib/domains/quorum.js";
import { HolderKindSchema } from "@haibun/core/lib/domains/caveats.js";
import { AS_SERVICE } from "@haibun/core/lib/domains/vocabularies.js";

/** The type of a space's record in the supervisor's store. */
export const PEER_SPACE_LABEL = "PeerSpace";
/** The level of every space's record: the supervisor's own. */
export const PEER_SPACE_LEVEL = Access.private;
/** The domains of a space's request, which the provisioning step takes as JSON, and of its record, which the step returns. */
export const PEER_SPACE_DOMAIN = { request: "peer-space", record: "peer-space-record", name: "peer-space-name" } as const;

/** How a space stands: provisioned once its directory is written, starting while its instance starts, serving once its handshake states
 *  that it serves, stopping while its instance is terminated, and stopped while the supervisor holds its port for a wake. */
export const SPACE_STATUS = { provisioned: "provisioned", starting: "starting", serving: "serving", stopping: "stopping", stopped: "stopped" } as const;
export type TSpaceStatus = (typeof SPACE_STATUS)[keyof typeof SPACE_STATUS];

/** The environment variable that names a deployment's owners' keys, comma-separated, which an instance delegates every action to over
 *  each of its origins. */
export const OWNER_KEYS_ENV = "OWNER_KEYS";
/** The option a template's stepper declares to state the quorum, as `StatedQuorumTextSchema` reads it. */
export const QUORUM_OPTION = "QUORUM";
/** The file a space's config is written to, in its directory. */
export const SPACE_CONFIG = "config.json";
/** The directory in a space's directory that its instance's `TMPDIR` names, so its scratch is its own. */
export const SPACE_TMP = "tmp";
/** The step's placeholders a refusal of a space names. */
export const SPACE_FIELD = { space: "space", template: "template", quorum: "space.quorum" } as const;
/** The issues of a template whose steppers state a quorum the space can't take. */
export const QUORUM_ISSUE = { undeclared: "quorum-undeclared", declaredTwice: "quorum-declared-twice" } as const;

/** A space's name: a lowercase letter or digit, then up to 62 lowercase letters, digits and hyphens. It names the space's directory under
 *  `SPACES_DIR`, so it holds no separator, dot or other character that addresses a path outside that directory. */
export const SPACE_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
/** A did:key, as an owner's key is named: its multibase value in base58btc, which starts with `z`. */
// X-DECISION: core doesn't declare a did:key schema, so the cli declares the pattern its owners' keys hold to, beside the space that reads it.
export const DID_KEY = /^did:key:z[1-9A-HJ-NP-Za-km-z]+$/;
/** The largest TCP port. */
const MAX_PORT = 65_535;

/** The issue of an origin that states a path, a query or a trailing slash, which a delegation's target and the web server's ORIGINS don't. */
const NOT_AN_ORIGIN = "isn't an origin: give only its scheme, host and port, such as http://localhost:8123";
/** The issue of a space whose quorum is larger than the count of the distinct attesters it counts, which no set of their grants can reach. */
export const QUORUM_ABOVE_ATTESTERS = "quorum-above-attesters";

/** Returns the quorum a space's request states, as its instance's stepper reads it. */
export const statedQuorumOf = ({ quorum, attesterKinds, agentKeys }: Pick<TStatedQuorum, "attesterKinds" | "agentKeys"> & { quorum: number }): TStatedQuorum => ({
	required: quorum,
	attesterKinds,
	agentKeys,
});

/** The space a supervisor provisions: its name, its owners' keys, the origins it serves at, how many distinct attesters' grants settle a
 *  quorum action, the kinds of attester its quorum counts and the did:key of each software agent it counts, its port and its host id. A
 *  quorum larger than the distinct attesters it counts is refused, so a space doesn't start whose quorum can't be reached. */
export const PeerSpaceRequestSchema = z
	.object({
		name: z.string().regex(SPACE_NAME),
		ownerKeys: z.array(z.string().regex(DID_KEY)).min(1),
		origins: z.array(z.url({ protocol: /^https?$/ }).refine((url) => URL.parse(url)?.origin === url, NOT_AN_ORIGIN)).min(1),
		quorum: z.number().int().min(1),
		attesterKinds: z.array(HolderKindSchema),
		agentKeys: z.array(z.string().regex(DID_KEY)),
		port: z.number().int().min(1).max(MAX_PORT),
		hostId: z.number().int().min(1),
	})
	.strict()
	.superRefine((space, ctx) => {
		const stated = StatedQuorumSchema.safeParse(statedQuorumOf(space));
		if (!stated.success) for (const { path, message } of stated.error.issues) ctx.addIssue({ code: "custom", path, message });
		else if (space.quorum >= COUNTED_QUORUM && eligibleAttesters(stated.data, space.ownerKeys).size < space.quorum)
			ctx.addIssue({ code: "custom", path: ["quorum"], message: QUORUM_ABOVE_ATTESTERS });
	});
export type TPeerSpaceRequest = z.output<typeof PeerSpaceRequestSchema>;

/** A space's record: its request, the directory it runs in and holds its data in, which a read leaves out, its status, when its web server last served a request
 *  from outside as its last handshake stated it, and when the record was written. */
export const PeerSpaceSchema = PersistedVertexSchema.extend({
	...PeerSpaceRequestSchema.shape,
	dataDirectory: z.string().min(1).optional(),
	status: z.enum(SPACE_STATUS),
	/** Absent until the space's web server serves a request from outside, as the store holds an absent value. */
	lastRequestAt: z.iso.datetime({ offset: true }).optional(),
	generatedAtTime: GeneratedAtTimeTextSchema,
});
export type TPeerSpace = z.output<typeof PeerSpaceSchema>;

declare module "@haibun/core/lib/domains/domains.js" {
	interface DomainTypes {
		[PEER_SPACE_DOMAIN.request]: TPeerSpaceRequest;
		[PEER_SPACE_DOMAIN.name]: string;
	}
}

/** The domain of a space's record, whose fields a step that writes it names. */
export const PEER_SPACE_RECORD_DOMAIN = declareDomain({
	noun: { singular: "peer space", plural: "peer spaces" },
	selectors: [PEER_SPACE_DOMAIN.record],
	schema: PeerSpaceSchema,
	description:
		"A space a supervisor provisioned: its owners, origins, quorum and the attesters it counts, port and host id, the directory it runs in, its status, and when it last served a request",
	topology: {
		persistedAs: PEER_SPACE_LABEL,
		// A space is an ActivityStreams Service: an instance that serves its owners at its origins.
		type: AS_SERVICE,
		accessLevel: PEER_SPACE_LEVEL,
		id: "name",
		properties: {
			name: LinkRelations.IDENTIFIER.rel,
			origins: LinkRelations.URL.rel,
			quorum: LinkRelations.TAG.rel,
			attesterKinds: LinkRelations.TAG.rel,
			port: LinkRelations.TAG.rel,
			hostId: LinkRelations.HOST_ID.rel,
			dataDirectory: LinkRelations.HOST_PATH.rel,
			status: LinkRelations.ACTION_STATUS.rel,
			lastRequestAt: LinkRelations.UPDATED.rel,
			generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
		},
		// An owner and an agent are each named by a did:key, whose record this store may not hold.
		edges: {
			ownerKeys: { rel: LinkRelations.CONTROLLER.rel, range: PRINCIPAL_LABEL, reference: true },
			agentKeys: { rel: LinkRelations.IS_RELATED_TO.rel, range: PRINCIPAL_LABEL, reference: true },
		},
	},
});

export const peerSpaceDomainDefinitions: TDomainDefinition[] = [
	declareDomain({
		selectors: [PEER_SPACE_DOMAIN.request],
		schema: fromJsonText(PeerSpaceRequestSchema),
		description:
			"A space to provision, as a JSON object: its name, its owners' did:keys, the origins it is served at, its quorum, the kinds of attester the quorum counts (attesterKinds) and the did:key of each software agent it counts (agentKeys), with at least as many distinct attesters as the quorum, its port and its host id",
	}),
	declareDomain({
		selectors: [PEER_SPACE_DOMAIN.name],
		schema: z.string().regex(SPACE_NAME),
		description: "The name a space is provisioned with: lower-case letters, digits and hyphens, starting with a letter or digit",
	}),
	PEER_SPACE_RECORD_DOMAIN,
];
