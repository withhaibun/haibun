/**
 * A statement `on host` sends to another host: each step of the statement, with the contexts and combinators it states, runs at that host,
 * which opens each context against its own store and authorizes each step against the capability the request verified. Two hosts run in
 * this process, each with its own world and store: the host serves RPC under a stand-in authority, and the launcher reaches it through a
 * remote proxy that signs as one holder.
 */
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { AUTHORITY_CAPABILITIES, READS_NOTHING_ITSELF } from "@haibun/core/lib/domains/actions.js";
import { MODIFIER_USE, withModifiers } from "@haibun/core/lib/domains/modifiers.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { DEF_PROTO_OPTIONS, freePort, getTestWorldWithOptions, passWithDefaults, testWithWorld } from "@haibun/core/lib/test/lib.js";
import TestSteps from "@haibun/core/lib/test/TestSteps.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import FakeAuthorityStepper, { FakeInvoker } from "@haibun/core/lib/test/fake-authority.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { AStepper, declareSteps, type CStepper } from "@haibun/core/lib/steps/domains/stepper.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import { RemoteStepperProxy } from "@haibun/core/lib/transport/remote-proxy-stepper.js";
import { heldAuthority } from "@haibun/core/lib/domains/session-authority.js";
import { actualityTag } from "@haibun/core/lib/domains/ttag.js";
import { getStepperOptionName, actionNotOK, actionOKWithProducts } from "@haibun/core/lib/domains/util.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { OF_FEATURE_ACTION, requestRemedy } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { SHOW_STEPS_ACTION } from "@haibun/core/lib/steps/domains/step-discovery.js";
import { ASSUMING_MODE, EARL_LABEL, EARL_OUTCOME, earlDomainDefinitions } from "@haibun/core/lib/domains/earl.js";
import {
	Access,
	ACCESS_BROADEST_FIRST,
	AccessQuery,
	LinkRelations,
	NOTE_LABEL,
	noteDomainDefinition,
	PersistedVertexSchema,
	PRINCIPAL_LABEL,
} from "@haibun/core/lib/domains/resources.js";
import { DOMAIN_INDIVIDUAL_ADDRESS } from "@haibun/core/lib/domains/references.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { DOMAIN_TEXT } from "@haibun/core/lib/domains/domains.js";
import { OK, VERDICT, verdictOf, type THaibunEvent, type TStepResult } from "@haibun/core/lib/domains/protocol.js";
import { callLevelOf } from "@haibun/core/lib/domains/capability-context.js";
import { recordChange, UNITS_GIVEN } from "@haibun/core/lib/steps/domains/contract.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { quotedTerm } from "@haibun/core/lib/steps/domains/quoted-term.js";
import WebServerStepper from "./web-server-stepper.js";

/** The host's id, which `on host` names and its handshake states. */
const HOST = 2;
const PAGE = "urn:example:page";
const CRITERION = "urn:example:criterion";
const AT = "2026-12-06T00:00:00.000Z";
/** The actions the stand-in's steps require. */
const PROBE = { a: "Probe:a", b: "Probe:b", posts: "Probe:posts" } as const;
/** Each holder the launcher signs as, and what the host grants it. Each holds the read of the host's steps and the statement of a feature's step. */
const HOLDER = {
	every: { name: "launcher", grant: ["*"] },
	readsOnly: { name: "reads-only", grant: [SHOW_STEPS_ACTION, OF_FEATURE_ACTION] },
	probeA: { name: "probe-a", grant: [SHOW_STEPS_ACTION, OF_FEATURE_ACTION, PROBE.a] },
} as const;
type THolder = (typeof HOLDER)[keyof typeof HOLDER];

/** Holds, at the host alone, a hypothesis that the page failed the criterion, read in place of the stored assertions. */
class Hypotheses extends AStepper {
	description = "Holds a hypothesis of a page.";
	cycles = { getConcerns: () => ({ domains: earlDomainDefinitions }) };
	steps = declareSteps({
		assumesFailed: {
			description: TEST_STEP,
			gwta: "the page is assumed to fail",
			contract: { changes: [UNITS_GIVEN], products: DOMAIN_INDIVIDUAL_ADDRESS },
			action: async () => {
				const members = [{ subject: PAGE, test: CRITERION, outcome: EARL_OUTCOME.failed, info: "assumed" }];
				const set = { "@type": EARL_LABEL.assertionSet, name: "fails", mode: ASSUMING_MODE.inPlaceOf, members, generatedAtTime: AT, accessLevel: Access.unrestricted };
				return actionOKWithProducts({ persistedAs: EARL_LABEL.assertionSet, id: await this.getWorld().shared.getStore().create(set) });
			},
		},
	});
}

/** A type whose records every reader reads. */
const POSTING = "Posting";
const postingDomain = declareDomain({
	selectors: ["test-posting"],
	schema: PersistedVertexSchema.extend({ id: z.string(), generatedAtTime: z.string() }),
	description: "A record every reader reads",
	topology: {
		persistedAs: POSTING,
		identity: MADE_HERE,
		id: "id",
		accessLevel: Access.unrestricted,
		properties: { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel },
	},
});

/** The value each `probe reads` received, as the host that ran it read it. */
const READ: string[] = [];
/** The id `probe supplies` gives, which the launcher holds as a variable the host doesn't hold. */
const SUPPLIED = "urn:example:supplied";

/** Steps that each require an action of their own. */
class Probe extends AStepper {
	description = "Steps that require an action each.";
	cycles = { getConcerns: () => ({ domains: [noteDomainDefinition, postingDomain] }) };
	steps = declareSteps({
		supplies: {
			capability: READS_NOTHING_ITSELF,
			description: TEST_STEP,
			gwta: "probe supplies",
			contract: { changes: [], products: DOMAIN_INDIVIDUAL_ADDRESS },
			action: () => Promise.resolve(actionOKWithProducts({ persistedAs: "Probe", id: SUPPLIED })),
		},
		reads: {
			description: TEST_STEP,
			gwta: `probe reads {value: ${DOMAIN_TEXT}}`,
			readsQualifiers: ["atAccess"],
			action: ({ value }: { value: string }) => {
				READ.push(value);
				return Promise.resolve(OK);
			},
		},
		notes: {
			description: TEST_STEP,
			gwta: withModifiers("probe notes", { because: MODIFIER_USE.required }),
			action: ({ reason }) => {
				READ.push(reason);
				return Promise.resolve(OK);
			},
		},
		keeps: {
			description: TEST_STEP,
			gwta: `probe keeps {value: ${DOMAIN_TEXT}}`,
			contract: { changes: [recordChange(NOTE_LABEL)] },
			action: async ({ value }: { value: string }) => {
				const world = this.getWorld();
				await world.shared
					.getStore()
					.create({ "@type": NOTE_LABEL, body: value, author: "probe", generatedAtTime: AT, accessLevel: callLevelOf({ type: NOTE_LABEL, levels: ACCESS_BROADEST_FIRST }) });
				world.eventLogger.info(`${value} is kept`);
				return OK;
			},
		},
		posts: {
			description: TEST_STEP,
			gwta: `probe posts {value: ${DOMAIN_TEXT}}`,
			contract: { changes: [recordChange(POSTING)] },
			action: async ({ value }: { value: string }) => {
				this.getWorld().eventLogger.info(`${value} is posted`);
				await this.getWorld()
					.shared.getStore()
					.create({ "@type": POSTING, id: value, generatedAtTime: AT, accessLevel: callLevelOf({ type: POSTING, levels: [Access.unrestricted] }) });
				return OK;
			},
		},
		a: { description: TEST_STEP, gwta: "probe a", capability: PROBE.a, action: async () => OK },
		b: { description: TEST_STEP, gwta: "probe b", capability: PROBE.b, action: async () => OK },
		refuses: {
			description: TEST_STEP,
			gwta: `probe refuses {value: ${DOMAIN_TEXT}}`,
			action: ({ value }: { value: string }) => Promise.resolve(actionNotOK(`the probe doesn't take ${value}`)),
		},
		undecided: { description: TEST_STEP, gwta: "probe undecided", action: async () => ({ ...actionNotOK("no assertion"), verdict: VERDICT.unknown }) },
	});
}

/** The host serves until the cases end, and is ready with its world, whose store holds the feature's records. */
const serving = { ready: Promise.withResolvers<TWorld>(), released: Promise.withResolvers<void>() };
class Serves extends AStepper {
	description = "Serves until the cases end.";
	steps = declareSteps({
		servesUntilReleased: {
			description: TEST_STEP,
			gwta: "serves until released",
			action: async () => {
				serving.ready.resolve(this.getWorld());
				await serving.released.promise;
				return OK;
			},
		},
	});
}

/** The steppers each host loads, so the launcher resolves each line it sends and the host resolves it again as it arrives. */
const SHARED: CStepper[] = [AuthorityStepper, Haibun, LogicStepper, VariablesStepper, TestSteps, Hypotheses, Probe];

describe("a statement on another host", () => {
	let port: number;
	let host: TWorld;
	/** The events the host logged. */
	const logged: THaibunEvent[] = [];
	let hostRan: Promise<unknown>;

	beforeAll(async () => {
		port = await freePort();
		const world = getTestWorldWithOptions({
			...DEF_PROTO_OPTIONS,
			moduleOptions: { [getStepperOptionName(WebServerStepper, "PORT")]: String(port), [getStepperOptionName(WebServerStepper, "RPC")]: "true" },
		});
		world.tag = actualityTag(HOST);
		world.eventLogger.subscribe((event) => void logged.push(event));
		const grants = Object.values(HOLDER).map(({ name, grant }) => `accept authority from "${name}" for "${grant.join(",")}"`);
		const content = ['webserver is listening for "forwarded statements"', ...grants, "serves until released"].join("\n");
		hostRan = testWithWorld(world, content, [WebServerStepper, FakeAuthorityStepper, Serves, ...SHARED]);
		host = await Promise.race([serving.ready.promise, hostRan.then((ran) => Promise.reject<TWorld>(new Error(`the host ended before serving: ${JSON.stringify(ran)}`)))]);
	});

	afterAll(async () => {
		serving.released.resolve();
		await hostRan;
	});

	/** The events that the last launcher logged, and its world. */
	const launcher: { events: THaibunEvent[]; world?: TWorld } = { events: [] };
	/** The result of each line of a launcher's feature, which signs its calls to the host as `holder`. */
	const launched = async (holder: THolder, lines: string[]): Promise<TStepResult[]> => {
		const url = `http://localhost:${port}`;
		class HostProxy extends RemoteStepperProxy {
			constructor() {
				super(url);
			}
		}
		class LauncherKey extends AStepper {
			description = "Signs this process's requests as one holder.";
			async setWorld(world: TWorld, steppers: AStepper[]) {
				await super.setWorld(world, steppers);
				Object.assign(launcher, { events: [], world });
				world.eventLogger.subscribe((event) => void launcher.events.push(event));
				heldAuthority(world.runtime, "signing the launcher's requests").registerInvoker(new FakeInvoker(holder.name));
			}
			steps = declareSteps({});
		}
		const [first, ...rest] = SHARED;
		if (first === undefined) throw new Error("the launcher loads AuthorityStepper first");
		const result = await passWithDefaults(lines.join("\n"), [first, LauncherKey, HostProxy, ...rest]);
		return itemAt(result.featureResults, 0).stepResults;
	};
	const lastOf = async (holder: THolder, lines: string[]) => {
		const last = (await launched(holder, lines)).at(-1);
		if (last === undefined) throw new Error("the launcher ran no line");
		return last;
	};

	it("opens a hypothesis against the host's store, which alone holds the set", async () => {
		const last = await lastOf(HOLDER.every, [
			`given hypothesis as on host ${HOST}, the page is assumed to fail`,
			`on host ${HOST}, assuming hypothesis, "${PAGE}" states ${EARL_OUTCOME.failed} against "${CRITERION}"`,
		]);
		expect(last.ok, JSON.stringify(last)).toBe(true);
		expect(verdictOf(last)).toBe(VERDICT.proved);
	});

	it("runs a context that changes nothing as an unrestricted read at the host, and refuses the statement inside it an action the caller lacks", async () => {
		const last = await lastOf(HOLDER.readsOnly, [`on host ${HOST}, at access "${Access.unrestricted}", holding only "${PROBE.a}", probe reads "x"`]);
		expect(last).toMatchObject({ ok: false, refused: { cause: REFUSAL_CAUSE.lacksAction, action: "Probe:reads" } });
	});

	it("signs a line's request to the host with the key its first qualifier names, as a statement of the launcher itself", async () => {
		const last = await lastOf(HOLDER.every, [`signing as "${HOLDER.every.name}", on host ${HOST}, passes`]);
		expect(last.ok, JSON.stringify(last)).toBe(true);
	});

	it("refuses a key the statement names to sign with at the host, since the key's party delegated nothing to the caller", async () => {
		const last = await lastOf(HOLDER.every, [`on host ${HOST}, signing as "did:key:host", on host ${HOST}, passes`]);
		expect(last).toMatchObject({
			ok: false,
			refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: PRINCIPAL_LABEL, id: "did:key:host" }, holder: HOLDER.every.name },
			remedy: requestRemedy(AUTHORITY_CAPABILITIES.signRequest),
		});
	});

	it("narrows the verified capability with holding only at the host, and doesn't widen it", async () => {
		expect((await lastOf(HOLDER.probeA, [`on host ${HOST}, holding only "${PROBE.a}", probe a`])).ok, "an action the caller holds and lists").toBe(true);
		expect(await lastOf(HOLDER.probeA, [`on host ${HOST}, holding only "${PROBE.a},${PROBE.b}", probe b`]), "an action the caller doesn't hold").toMatchObject({
			ok: false,
			refused: { cause: REFUSAL_CAUSE.lacksAction, action: PROBE.b },
		});
		expect(await lastOf(HOLDER.probeA, [`on host ${HOST}, holding only "${SHOW_STEPS_ACTION}", probe a`]), "an action the caller holds and doesn't list").toMatchObject({
			ok: false,
			refused: { cause: REFUSAL_CAUSE.lacksAction, action: PROBE.a },
		});
	});

	it("reads the verdict the host computed for a step: unknown arrives as unknown and proved as proved", async () => {
		const unknown = await lastOf(HOLDER.every, [`on host ${HOST}, probe undecided`]);
		expect(unknown.ok).toBe(false);
		expect(verdictOf(unknown), "a step with no determination at the host").toBe(VERDICT.unknown);
		expect(verdictOf(await lastOf(HOLDER.every, [`on host ${HOST}, probe a`])), "a step that passed").toBe(VERDICT.proved);
	});

	it("holds `unknown whether` of a statement with no determination at the host", async () => {
		const last = await lastOf(HOLDER.every, [`unknown whether on host ${HOST}, probe undecided`]);
		expect(last.ok, JSON.stringify(last)).toBe(true);
		expect(verdictOf(last)).toBe(VERDICT.proved);
	});

	it("reads a launcher's variable where the launcher holds it and sends its value, which the host doesn't hold", async () => {
		READ.length = 0;
		const last = await lastOf(HOLDER.every, [
			"given supplied as probe supplies",
			`on host ${HOST}, at access "${Access.unrestricted}", at access "${Access.unrestricted}", probe reads supplied.id`,
			`on host ${HOST}, at access "${Access.unrestricted}", probe reads "{supplied.id}"`,
		]);
		expect(last.ok, JSON.stringify(last)).toBe(true);
		expect(READ).toEqual([SUPPLIED, SUPPLIED]);
	});

	it.each([
		["a line that binds it there", "given z as", true],
		["a line whose refusal quotes it", "probe refuses", false],
	])("holds no text of a secret that it sends in %s, in the launcher's events, records and results", async (_name, line, ok) => {
		const secret = `low "tide" at the pier`;
		const results = await launched(HOLDER.every, [`given password as ${quotedTerm(secret)}`, `on host ${HOST}, ${line} "{password}"`]);
		expect(results.at(-1)?.ok, JSON.stringify(results.at(-1))).toBe(ok);
		const { world, events } = launcher;
		if (world === undefined) throw new Error("the launcher didn't start");
		const records = await world.shared.getStore().query({});
		expect([events.length, records.length].every((count) => count > 0)).toBe(true);
		for (const text of ["tide", "pier"]) expect(JSON.stringify([results, events, records]), text).not.toContain(text);
	});

	it("sends a modifier's value to the host as a parameter of its step", async () => {
		READ.length = 0;
		const last = await lastOf(HOLDER.every, [`on host ${HOST}, probe notes because "its key was revoked"`]);
		expect(last.ok, JSON.stringify(last)).toBe(true);
		expect(READ).toEqual(["its key was revoked"]);
	});

	it.each([
		["refuses, where the launcher states no level,", "", false],
		["writes, at the level the launcher states,", `at access "${Access.unrestricted}", `, true],
	])("%s an unrestricted record that a statement holding no read there derives from a confidential argument", async (_name, stated, written) => {
		const id = `posting ${written}`;
		const last = await lastOf(HOLDER.every, [`given word as "${id}"`, `on host ${HOST}, ${stated}holding only "${PROBE.posts}", probe posts word`]);
		expect(last.ok, JSON.stringify(last)).toBe(written);
		const postings = await readUpTo(host.shared.getStore(), { accessLevel: AccessQuery.unrestricted, label: POSTING }, MAX_PAGE_ROWS);
		expect(postings.filter((posting) => posting.id === id)).toHaveLength(written ? 1 : 0);
		const events = logged.filter((event) => JSON.stringify(event).includes(id));
		expect(events.length).toBeGreaterThan(0);
		expect(
			events.filter(({ accessLevel }) => accessLevel !== Access.confidential).map(({ kind }) => kind),
			"the events that quote it",
		).toEqual([]);
	});

	it.each([
		["at a level no more readers read than its arguments, where the launcher states none", "", Access.confidential],
		["at the level the launcher states", `at access "${Access.unrestricted}", `, Access.unrestricted],
	])("holds what the host derives from a confidential argument %s", async (_name, stated, level) => {
		const word = `word at ${level}`;
		const last = await lastOf(HOLDER.every, [`given word as "${word}"`, `on host ${HOST}, ${stated}reading at "${Access.unrestricted}", probe keeps word`]);
		expect(last.ok, JSON.stringify(last)).toBe(true);
		const notes = await readUpTo(host.shared.getStore(), { accessLevel: AccessQuery.all, label: NOTE_LABEL }, MAX_PAGE_ROWS);
		expect(
			notes.filter((note) => JSON.stringify(note).includes(word)).map(({ accessLevel }) => accessLevel),
			"the record its step writes",
		).toEqual([level]);
		const events = logged.filter((event) => JSON.stringify(event).includes(word));
		expect(events.length).toBeGreaterThan(0);
		expect(
			events.filter(({ accessLevel }) => accessLevel !== Access.confidential).map(({ kind }) => kind),
			"the events that quote it",
		).toEqual([]);
	});
});
