/**
 * The declarations of an instance a supervisor launched: its record in the supervisor's store, and the waypoint outcome its handshake
 * proves. The record's id is the instance's origin, which a standing actuality states as `ranOn`, so the actuality and the instance
 * it ran on are joined by that value.
 */
import { MAKER } from "@haibun/core/lib/domains/domain-topology.js";
import { namedByItself } from "@haibun/core/lib/domains/record-identity.js";
import * as z from "zod";
import { Access, GeneratedAtTimeTextSchema, LinkRelations, PRINCIPAL_LABEL, PersistedVertexSchema, type TDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { AS_SERVICE } from "@haibun/core/lib/domains/vocabularies.js";
import { quotedTerm } from "@haibun/core/lib/steps/domains/quoted-term.js";

/** The type of an instance's record in the supervisor's store. */
export const INSTANCE_LABEL = "Instance";
/** The level of every instance's record: the supervisor's own. */
export const INSTANCE_LEVEL = Access.confidential;
/** The domain of an instance's record. */
export const INSTANCE_RECORD_DOMAIN = "instance-record";

// X-DECISION: an instance is an ActivityStreams Service, as a peer space is. Its record states what the handshake states, the host id and the
// site principal, and where it was launched from. It doesn't state a status, since the verdict of the handshake is the waypoint assertion
// `instanceServes` names. The record is the cli's own type, since core declares no type for an instance a supervisor launches and a
// space's record states owners and a quorum that a launched instance doesn't hold.
/** An instance's record: the origin it serves at, which is its id, its host id, its site principal, the directory it was launched from,
 *  which a read leaves out, and when the record was written. */
export const InstanceSchema = PersistedVertexSchema.extend({
	origin: z.url(),
	hostId: z.number().int().min(0),
	site: z.string().min(1),
	directory: z.string().min(1).optional(),
	generatedAtTime: GeneratedAtTimeTextSchema,
});
export type TInstance = z.output<typeof InstanceSchema>;

export const instanceRecordDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "instance", plural: "instances" },
	selectors: [INSTANCE_RECORD_DOMAIN],
	schema: InstanceSchema,
	description: "An instance a supervisor launched: the origin it serves at, its host id, its site principal and the directory it was launched from",
	topology: {
		persistedAs: INSTANCE_LABEL,
		identity: namedByItself("origin"),
		displayLabel: "origin",
		type: AS_SERVICE,
		accessLevel: INSTANCE_LEVEL,
		id: "origin",
		properties: {
			origin: LinkRelations.IDENTIFIER.rel,
			hostId: LinkRelations.HOST_ID.rel,
			directory: LinkRelations.HOST_PATH.rel,
			generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
		},
		// The site is the principal another instance states, whose record this store may not hold.
		edges: { site: { rel: LinkRelations.CONTROLLER.rel, range: PRINCIPAL_LABEL, reference: true, maker: MAKER.source } },
	},
});

// X-DECISION: the waypoint outcome a launched instance proves is `instance "{origin}" serves`: the instance, named by the origin that its
// record and a standing actuality's `ranOn` state, quoted as a feature line states a literal, and the state its handshake reports,
// `serving`. The handshake of the launch is the proof.
/** The waypoint outcome of an instance that serves, with the instance's origin as `{origin}`, as a waypoint library states it. */
export const INSTANCE_SERVES = "instance {origin} serves";

/** Returns the waypoint outcome that the instance serving at `origin` proves. */
export const instanceServes = (origin: string): string => INSTANCE_SERVES.replace("{origin}", quotedTerm(origin));

// X-DECISION: the test subject of the waypoint that a launched instance proves is the instance, by the origin it serves at, as the subject of a
// config's run is the config by its URL.
/** The test subject of an instance a supervisor launched: the instance, by its origin. */
export const instanceSubject = (origin: string) => ({ id: origin, url: origin });
