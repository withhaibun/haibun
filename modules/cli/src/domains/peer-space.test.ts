/** A peer space's request, the config its supervisor writes for it, the option that states its quorum, and when it is idle. */
import path from "node:path";
import { describe, expect, it } from "vitest";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { isIdle, quorumOptionOf, spaceConfigOf, spaceDirectory, spaceNameOutsideRefusal } from "../derivations/peer-spaces.js";
import type { TServingSpace } from "../derivations/peer-spaces.js";
import { OWNER_KEYS_ENV, PeerSpaceRequestSchema, QUORUM_ISSUE, SPACE_FIELD, statedQuorumOf } from "./peer-space.js";
import { HOLDER_KIND } from "@haibun/core/lib/domains/caveats.js";
import { ATTESTER_KINDS_UNSTATED, QUORUM_ABOVE_ATTESTERS, StatedQuorumTextSchema } from "@haibun/core/lib/domains/quorum.js";
import { INSTANCE_ORIGINS_ENV, INSTANCE_PORT_ENV } from "./run.js";

const [KEIKO, TAMPOPO] = ["did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK", "did:key:z6MkfrQREj6ptzHkmGc9ky7Q5EbYsdYdZ3drC6iXk9gjUJxa"];
const SPACE = {
	name: "dessert-review",
	ownerKeys: [KEIKO, TAMPOPO],
	origins: ["http://localhost:8461"],
	quorum: 2,
	attesterKinds: [HOLDER_KIND.person],
	agentKeys: [],
	port: 8461,
	hostId: 21,
};
/** The field and message of the first issue a request's parse states. */
const firstIssue = (request: Record<string, unknown>) => {
	const parsed = PeerSpaceRequestSchema.safeParse(request);
	return parsed.success ? undefined : { path: parsed.error.issues[0]?.path.join("."), message: parsed.error.issues[0]?.message };
};

describe("a space's request", () => {
	it("takes a name, owners, origins, a quorum no larger than its distinct owners, a port and a host id", () => {
		expect(PeerSpaceRequestSchema.parse(SPACE)).toEqual(SPACE);
	});

	it("refuses a name that addresses a path outside SPACES_DIR, or holds a character a directory's name doesn't", () => {
		for (const name of ["..", "../other", "a/b", ".hidden", "Upper", "", "space.name", `${"a".repeat(64)}`]) expect(firstIssue({ ...SPACE, name })?.path, name).toBe("name");
	});

	it("counts an owner named twice once, so a quorum larger than the distinct owners is refused and the space doesn't start", () => {
		expect(firstIssue({ ...SPACE, ownerKeys: [KEIKO, KEIKO] })).toEqual({ path: "quorum", message: QUORUM_ABOVE_ATTESTERS });
		expect(firstIssue({ ...SPACE, ownerKeys: [KEIKO], quorum: 1 })).toBeUndefined();
	});

	it("counts the agents its quorum names in place of the owners, so two owners don't reach a quorum of agents", () => {
		const ofAgents = { ...SPACE, attesterKinds: [HOLDER_KIND.agent] };
		expect(firstIssue(ofAgents)).toEqual({ path: "quorum", message: QUORUM_ABOVE_ATTESTERS });
		expect(firstIssue({ ...ofAgents, ownerKeys: [KEIKO], agentKeys: [KEIKO, TAMPOPO] })).toBeUndefined();
		expect(firstIssue({ ...SPACE, attesterKinds: [] })).toEqual({ path: "attesterKinds", message: ATTESTER_KINDS_UNSTATED });
	});

	it("refuses an owner that isn't a did:key, an origin with a path or another scheme, and a port outside TCP's", () => {
		expect(firstIssue({ ...SPACE, ownerKeys: ["did:web:example.org", TAMPOPO] })?.path).toBe("ownerKeys.0");
		expect(firstIssue({ ...SPACE, origins: ["http://localhost:8461/shu"] })?.path).toBe("origins.0");
		expect(firstIssue({ ...SPACE, origins: ["file://localhost"] })?.path).toBe("origins.0");
		expect(firstIssue({ ...SPACE, origins: ["http://[unclosed"] })?.path).toBe("origins.0");
		expect(firstIssue({ ...SPACE, port: 70_000 })?.path).toBe("port");
		expect(firstIssue({ ...SPACE, extra: true })?.path).toBe("");
	});
});

describe("a space's directory and config", () => {
	it("is the directory of its name under SPACES_DIR", () => {
		expect(spaceDirectory("/srv/spaces", SPACE.name)).toBe(path.join("/srv/spaces", SPACE.name));
		expect(() => spaceDirectory("/srv/spaces", "../etc")).toThrow(spaceNameOutsideRefusal("../etc", "/srv/spaces"));
	});

	it("extends the template's config by its path from the space's directory, and states the owners, origins, port and quorum", () => {
		const dir = "/srv/spaces/dessert-review";
		expect(spaceConfigOf(SPACE, dir, "/srv/templates/review/config.json", "HAIBUN_O_GRAPHSTEPPER_QUORUM")).toMatchObject({
			extends: "../../templates/review/config.json",
			steppers: [],
			env: { [OWNER_KEYS_ENV]: `${KEIKO},${TAMPOPO}`, [INSTANCE_ORIGINS_ENV]: "http://localhost:8461" },
			moduleOptions: { [INSTANCE_PORT_ENV]: "8461", HAIBUN_O_GRAPHSTEPPER_QUORUM: JSON.stringify(statedQuorumOf(SPACE)) },
		});
		expect(StatedQuorumTextSchema.parse(JSON.stringify(statedQuorumOf(SPACE)))).toEqual(statedQuorumOf(SPACE));
		expect(spaceConfigOf({ ...SPACE, quorum: 1 }, dir, "/srv/templates/review/config.json", undefined).moduleOptions).toEqual({ [INSTANCE_PORT_ENV]: "8461" });
	});
});

describe("the option that states a space's quorum", () => {
	it("is the one the template's steppers declare, and a quorum of 1 holds where none declares it", () => {
		expect(quorumOptionOf(["HAIBUN_O_GRAPHSTEPPER_QUORUM"], 2)).toEqual({ option: "HAIBUN_O_GRAPHSTEPPER_QUORUM" });
		expect(quorumOptionOf([], 1)).toEqual({ option: undefined });
	});

	it("is refused for a quorum above 1 that no stepper declares, and where two steppers declare it", () => {
		expect(quorumOptionOf([], 2)).toMatchObject({ refused: { cause: REFUSAL_CAUSE.invalid, field: SPACE_FIELD.quorum, issue: QUORUM_ISSUE.undeclared } });
		expect(quorumOptionOf(["HAIBUN_O_A_QUORUM", "HAIBUN_O_B_QUORUM"], 1)).toMatchObject({
			refused: { cause: REFUSAL_CAUSE.invalid, field: SPACE_FIELD.template, issue: QUORUM_ISSUE.declaredTwice },
			remedy: { do: "edit", field: SPACE_FIELD.template },
		});
	});
});

describe("an idle space", () => {
	const AT = Date.parse("2026-12-06T12:00:00Z");
	/** A serving space read by its handshake: its last request and start, and how many requests its server is serving, of which none. */
	const read = (over: { lastRequestAt?: string; servingSince: number; requestsInFlight?: number }): TServingSpace => ({ lastRequestAt: undefined, requestsInFlight: 0, ...over });
	it("is one whose last request from outside is at least the idle time before now", () => {
		expect(isIdle(read({ lastRequestAt: new Date(AT - 2_000).toISOString(), servingSince: AT - 60_000 }), AT, 2)).toBe(true);
		expect(isIdle(read({ lastRequestAt: new Date(AT - 1_999).toISOString(), servingSince: AT - 60_000 }), AT, 2)).toBe(false);
	});

	it("is one that served no request since it began serving at least the idle time before now", () => {
		expect(isIdle(read({ servingSince: AT - 2_000 }), AT, 2)).toBe(true);
		expect(isIdle(read({ servingSince: AT - 1_000 }), AT, 2)).toBe(false);
	});

	it("isn't one started again since its last request, whose earlier instance served that request", () => {
		expect(isIdle(read({ lastRequestAt: new Date(AT - 60_000).toISOString(), servingSince: AT - 1_000 }), AT, 2)).toBe(false);
	});

	it("isn't one whose server is serving a request, however long its last request's time is past the idle time", () => {
		const idleFor = { lastRequestAt: new Date(AT - 60_000).toISOString(), servingSince: AT - 120_000 };
		expect(isIdle(read({ ...idleFor, requestsInFlight: 1 }), AT, 2)).toBe(false);
		expect(isIdle(read({ ...idleFor, requestsInFlight: 3 }), AT, 2)).toBe(false);
		expect(isIdle(read({ ...idleFor, requestsInFlight: 0 }), AT, 2)).toBe(true);
	});
});
