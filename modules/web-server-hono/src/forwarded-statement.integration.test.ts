/**
 * A statement `on host` sends to another host: each step of the statement, with the contexts and combinators it states, runs at that host,
 * which opens each context against its own store and authorizes each step against the capability the request verified. Two hosts run in
 * this process, each with its own world and store: the host serves RPC under a stand-in authority, and the launcher reaches it through a
 * remote proxy that signs as one holder.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEF_PROTO_OPTIONS, freePort, getTestWorldWithOptions, passWithDefaults, testWithWorld } from "@haibun/core/lib/test/lib.js";
import TestSteps from "@haibun/core/lib/test/TestSteps.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import FakeAuthorityStepper, { FakeInvoker } from "@haibun/core/lib/test/fake-authority.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { AStepper, declareSteps, READING, STATEMENT_PRODUCTS, type CStepper } from "@haibun/core/lib/steps/domains/stepper.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import { RemoteStepperProxy } from "@haibun/core/lib/transport/remote-proxy-stepper.js";
import { heldAuthority } from "@haibun/core/lib/domains/session-authority.js";
import { getRunTag } from "@haibun/core/lib/domains/ttag.js";
import { getStepperOptionName, actionNotOK, actionOKWithProducts } from "@haibun/core/lib/domains/util.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { outsideSignerRefusal, runSigningAs } from "@haibun/core/lib/domains/capability-context.js";
import { OF_FEATURE_ACTION, PROVE_KEY } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { SHOW_STEPS_ACTION } from "@haibun/core/lib/steps/domains/step-discovery.js";
import { ASSUMING_MODE, EARL_LABEL, EARL_OUTCOME, earlDomainDefinitions } from "@haibun/core/lib/domains/earl.js";
import { Access, PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import { DOMAIN_INDIVIDUAL_ADDRESS } from "@haibun/core/lib/domains/typed-links.js";
import { DOMAIN_STATEMENT, DOMAIN_TEXT } from "@haibun/core/lib/domains/domains.js";
import { OK, VERDICT, verdictOf, type TStepResult } from "@haibun/core/lib/domains/protocol.js";
import { UNITS_GIVEN } from "@haibun/core/lib/steps/domains/contract.js";
import WebServerStepper from "./web-server-stepper.js";

/** The host's id, which `on host` names and its handshake states. */
const HOST = 2;
const PAGE = "urn:example:page";
const CRITERION = "urn:example:criterion";
const AT = "2026-12-06T00:00:00.000Z";
/** The actions the stand-in's steps require. */
const PROBE = { a: "Probe:a", b: "Probe:b" } as const;
/** Each holder the launcher signs as, and what the host grants it. Each holds the read of the host's steps and the statement of a feature's step. */
const HOLDER = {
	every: { name: "launcher", grant: ["*"] },
	withoutNarrowing: { name: "without-narrowing", grant: [SHOW_STEPS_ACTION, OF_FEATURE_ACTION, "Haibun:atAccess"] },
	probeA: { name: "probe-a", grant: [SHOW_STEPS_ACTION, OF_FEATURE_ACTION, "AuthorityStepper:holdingOnly", PROBE.a] },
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
				const set = { "@type": EARL_LABEL.assertionSet, name: "fails", mode: ASSUMING_MODE.inPlaceOf, members, generatedAtTime: AT, accessLevel: Access.public };
				return actionOKWithProducts({ persistedAs: EARL_LABEL.assertionSet, id: await this.getWorld().shared.getStore().create(set) });
			},
		},
	});
}

/** The value each `probe reads` received, as the host that ran it read it. */
const READ: string[] = [];
/** The id `probe supplies` gives, which the launcher holds as a variable the host doesn't hold. */
const SUPPLIED = "urn:example:supplied";

/** Steps that each require an action of their own. */
class Probe extends AStepper {
	description = "Steps that require an action each.";
	steps = declareSteps({
		supplies: {
			description: TEST_STEP,
			gwta: "probe supplies",
			contract: { changes: [], products: DOMAIN_INDIVIDUAL_ADDRESS },
			action: () => Promise.resolve(actionOKWithProducts({ persistedAs: "Probe", id: SUPPLIED })),
		},
		reads: {
			description: TEST_STEP,
			gwta: `probe reads {value: ${DOMAIN_TEXT}}`,
			action: ({ value }: { value: string }) => {
				READ.push(value);
				return Promise.resolve(OK);
			},
		},
		a: { description: TEST_STEP, gwta: "probe a", capability: PROBE.a, action: async () => OK },
		b: { description: TEST_STEP, gwta: "probe b", capability: PROBE.b, action: async () => OK },
		undecided: { description: TEST_STEP, gwta: "probe undecided", action: async () => ({ ...actionNotOK("no assertion"), verdict: VERDICT.unknown }) },
	});
}

/** A context that names the key a statement's requests to other hosts are signed with, as a stepper that holds keys states it. */
class Signing extends AStepper {
	description = "Names the key a statement's requests are signed with.";
	steps = declareSteps({
		signingAs: {
			gwta: `signing as {key: ${DOMAIN_TEXT}}, {statement: ${DOMAIN_STATEMENT}}`,
			description: TEST_STEP,
			contract: { products: STATEMENT_PRODUCTS, changes: [] },
			reading: READING.within,
			context: ({ key }) => {
				const outside = outsideSignerRefusal(String(key));
				if (outside !== undefined) return Promise.resolve({ refused: outside.refused, remedy: outside.remedy });
				return Promise.resolve(<T>(run: () => Promise<T>) => runSigningAs(String(key), run));
			},
		},
	});
}

/** The host serves until the cases end. */
const serving = { ready: Promise.withResolvers<void>(), released: Promise.withResolvers<void>() };
class Serves extends AStepper {
	description = "Serves until the cases end.";
	steps = declareSteps({
		servesUntilReleased: {
			description: TEST_STEP,
			gwta: "serves until released",
			action: async () => {
				serving.ready.resolve();
				await serving.released.promise;
				return OK;
			},
		},
	});
}

/** The steppers each host loads, so the launcher resolves each line it sends and the host resolves it again as it arrives. */
const SHARED: CStepper[] = [AuthorityStepper, Haibun, LogicStepper, VariablesStepper, TestSteps, Hypotheses, Probe, Signing];

describe("a statement on another host", () => {
	let port: number;
	let hostRan: Promise<unknown>;

	beforeAll(async () => {
		port = await freePort();
		const world = getTestWorldWithOptions({
			...DEF_PROTO_OPTIONS,
			moduleOptions: { [getStepperOptionName(WebServerStepper, "PORT")]: String(port), [getStepperOptionName(WebServerStepper, "RPC")]: "true" },
		});
		world.tag = getRunTag(0, undefined, {}, false, HOST);
		const grants = Object.values(HOLDER).map(({ name, grant }) => `accept authority from "${name}" for "${grant.join(",")}"`);
		const content = ['webserver is listening for "forwarded statements"', ...grants, "serves until released"].join("\n");
		hostRan = testWithWorld(world, content, [WebServerStepper, FakeAuthorityStepper, Serves, ...SHARED]);
		await Promise.race([serving.ready.promise, hostRan.then((ran) => Promise.reject(new Error(`the host ended before serving: ${JSON.stringify(ran)}`)))]);
	});

	afterAll(async () => {
		serving.released.resolve();
		await hostRan;
	});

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
				heldAuthority(world.runtime, "signing the launcher's requests").registerInvoker(new FakeInvoker(holder.name));
			}
			steps = declareSteps({});
		}
		const [first, ...rest] = SHARED;
		if (first === undefined) throw new Error("the launcher loads AuthorityStepper first");
		const result = await passWithDefaults(lines.join("\n"), [first, LauncherKey, HostProxy, ...rest]);
		return itemAt(result.featureResults ?? [], 0).stepResults;
	};
	const lastOf = async (holder: THolder, lines: string[]) => {
		const last = (await launched(holder, lines)).at(-1);
		if (last === undefined) throw new Error("the launcher ran no line");
		return last;
	};

	it("opens a hypothesis against the host's store, which alone holds the set", async () => {
		const last = await lastOf(HOLDER.every, [
			`set hypothesis from on host ${HOST}, the page is assumed to fail`,
			`on host ${HOST}, assuming hypothesis, "${PAGE}" states ${EARL_OUTCOME.failed} against "${CRITERION}"`,
		]);
		expect(last.ok, JSON.stringify(last)).toBe(true);
		expect(verdictOf(last)).toBe(VERDICT.proved);
	});

	it("refuses a context the caller's capability doesn't allow at the host, which authorizes it against the verified request", async () => {
		const last = await lastOf(HOLDER.withoutNarrowing, [`on host ${HOST}, at access "${Access.public}", holding only "${PROBE.a}", passes`]);
		expect(last).toMatchObject({ ok: false, refused: { cause: REFUSAL_CAUSE.lacksAction, action: "AuthorityStepper:holdingOnly" } });
	});

	it("refuses a key the statement names to sign with at the host, since a caller outside it doesn't select its keys", async () => {
		const last = await lastOf(HOLDER.every, [`on host ${HOST}, signing as "did:key:host", passes`]);
		expect(last).toMatchObject({
			ok: false,
			refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: PRINCIPAL_LABEL, id: "did:key:host" }, holder: HOLDER.every.name },
			remedy: PROVE_KEY,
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
			"set supplied from probe supplies",
			`on host ${HOST}, at access "${Access.public}", at access "${Access.public}", probe reads supplied.id`,
			`on host ${HOST}, at access "${Access.public}", probe reads "{supplied.id}"`,
		]);
		expect(last.ok, JSON.stringify(last)).toBe(true);
		expect(READ).toEqual([SUPPLIED, SUPPLIED]);
	});
});
