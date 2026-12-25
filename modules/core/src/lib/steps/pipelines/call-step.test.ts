import { beforeAll, describe, expect, it } from "vitest";
import * as z from "zod";
import { AStepper, declareSteps, type IHasCycles, type IStepperCycles } from "../domains/stepper.js";
import { actionNotOK, actionOK, actionOKWithProducts } from "../../domains/util.js";
import { failWithDefaults, passWithDefaults, warmPipeline } from "../../test/lib.js";
import { TEST_STEP } from "../../test/test-step.js";
import { TEST_DOMAIN, declaresTestDomains } from "../../test/test-domains.js";
import { Access, LinkRelations } from "../../domains/resources.js";
import { accessBound, inCall, runAuthorizedWith } from "../../domains/capability-context.js";
import { readAction, writeAction } from "../../domains/actions.js";
import { recordChange } from "../domains/contract.js";
import { stepMethodName } from "../domains/step-method.js";
import { heldAuthority } from "../../domains/session-authority.js";
import { componentReadsAtClause, noDelegationRecordedRefusal, revokedReason, undeclaredCallSaid } from "../../pipelines/session-authority.js";
import { runSteppers } from "../../actuality/domains/world.js";
import AuthorityStepper from "../../../steps/authority-stepper.js";
import Haibun from "../../../steps/haibun-stepper.js";
import { QUALIFIER } from "../../domains/qualifiers.js";
import { runRegistry } from "./step-registry.js";
import { answeredFor, callStatedStepFrom, callStepAsComponent, componentGrants, runAsComponent, undeclaredReadsRefusal, unreadReferencesRefusal } from "./call-step.js";
import { componentPath, componentTargetPath } from "../../domains/authority-types.js";
import { declareDomain } from "../../domains/declared-at.js";
import type { TActionResult, TStepResult } from "../../domains/protocol.js";
import { DOMAIN_NUMBER } from "../../domains/domains.js";
import { invalidInputLead, requiredParameterSaid } from "../derivations/tool-validation.js";
import { HOLDER_KIND } from "../../domains/caveats.js";

/** A record type the component's step changes, stored public. */
const NOTICE = "Notice";
/** The test's component, and the capability of its delegation. */
const POSTER = "notice-poster";
const DELEGATION = "urn:test:notice-poster";
/** The party the poster's protocol proves. */
const POSTER_PARTY = "did:example:poster";
/** What the component's step held, and the principal it ran as. */
let held: string | readonly string[] | undefined;
let principal: string | undefined;
/** The types the call's reads are confined to. */
let reads: readonly string[] | undefined;

class ComponentStepper extends AStepper implements IHasCycles {
	description = "A component's step that changes a public record, and steps that hold the component's delegation and call the step as the component does.";
	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({
					selectors: ["notice"],
					schema: z.object({ id: z.string() }),
					topology: { persistedAs: NOTICE, id: "id", properties: {}, accessLevel: Access.public },
					description: "A notice a component posts",
				}),
			],
			components: [{ component: POSTER, allows: { steps: ["postNotice", "readNotice"], reads: [NOTICE] }, because: "the test's protocol proves who posts a notice" }],
		}),
	};
	/** Calls `method` as the component, acting as `party`, the party its protocol proved, or as an unnamed principal. */
	private async asComponent(method: string, party: string | undefined) {
		const { result } = await callStepAsComponent(this.getWorld(), POSTER, stepMethodName(this, method), {}, party);
		return result.ok ? actionOK() : actionNotOK(result.errorMessage);
	}
	steps = declareSteps({
		postNotice: {
			description: TEST_STEP,
			gwta: "post the notice",
			readsAt: Access.private,
			contract: { changes: [recordChange(NOTICE)] },
			action: () => {
				held = inCall()?.held;
				principal = inCall()?.principal;
				reads = accessBound().reads;
				return actionOK();
			},
		},
		readNotice: {
			description: TEST_STEP,
			gwta: "read the notice",
			readsAt: Access.public,
			action: () => {
				held = inCall()?.held;
				principal = inCall()?.principal;
				return actionOK();
			},
		},
		holdThePoster: {
			description: TEST_STEP,
			gwta: "hold the poster's delegation",
			action: () => {
				const [grant] = componentGrants(this.getWorld(), runSteppers(this.getWorld()));
				if (grant === undefined) return actionNotOK("the stepper declares a component");
				const restsOn = {
					capabilities: [DELEGATION],
					controllers: ["did:example:component"],
					delegators: [],
					expires: new Date(Date.now() + 60_000).toISOString(),
					delegation: { label: "Capability", id: DELEGATION },
					holder: HOLDER_KIND.agent,
				};
				heldAuthority(this.getWorld().runtime, "the test").holdComponent(grant, {
					ok: true,
					principal: "did:example:component",
					allowedAction: [...grant.allowedAction],
					restsOn,
					invocationTarget: `http://poster.test${componentTargetPath(grant)}`,
				});
				return actionOK();
			},
		},
		revokeThePoster: {
			description: TEST_STEP,
			gwta: "revoke the poster's delegation",
			action: () => {
				heldAuthority(this.getWorld().runtime, "the test").revoked(DELEGATION);
				return actionOK();
			},
		},
		postAsThePoster: { description: TEST_STEP, gwta: "post as the poster", action: () => this.asComponent("postNotice", POSTER_PARTY) },
		readAsThePoster: { description: TEST_STEP, gwta: "read as the poster for an unproved party", action: () => this.asComponent("readNotice", undefined) },
		postUndeclared: { description: TEST_STEP, gwta: "call an undeclared step as the poster", action: () => this.asComponent("holdThePoster", POSTER_PARTY) },
	});
}

beforeAll(warmPipeline);

/** A step that takes a count, and a step that calls it without one. */
class CountStepper extends AStepper {
	description = "A step that takes a count, and a step that calls it without one.";
	private async withoutCount(): Promise<TActionResult> {
		return (await callStatedStepFrom({ getWorld: () => this.getWorld(), steppers: [this] }, TAKE_COUNT, {})).result;
	}
	steps = declareSteps({
		takeCount: { description: TEST_STEP, gwta: `take {count: ${DOMAIN_NUMBER}}`, action: () => actionOK() },
		callWithout: { description: TEST_STEP, gwta: "call without a count", action: () => this.withoutCount() },
	});
}
const TAKE_COUNT = stepMethodName(CountStepper.name, "takeCount");

describe("a step's call whose input the step it calls doesn't accept", () => {
	it("fails the step that makes it, naming the call and what its input lacks, since the step's caller stated no such field", async () => {
		const failed = (await failWithDefaults("call without a count", [CountStepper])).featureResults[0]?.stepResults.at(-1);
		expect(failed?.errorMessage).toContain(invalidInputLead(TAKE_COUNT));
		expect(failed?.errorMessage).toContain(requiredParameterSaid("count"));
		expect(failed, "no field to correct").not.toHaveProperty("refused");
	});
});

/** The action of the step that moves, which the step that shows where it moved to doesn't require. */
const MOVES = "MovingStepper:move";
/** What the step that moves returns itself, and what the read that answers it returns. */
const [MOVED, READ] = [{ count: 1 }, { count: 2 }];
/** What the caller that may not make the read received. */
let answered: TStepResult | undefined;

/** A step that writes at a level its caller states, a step whose result another step answers, and the calls of each that a test states. */
class MovingStepper extends AStepper {
	description = "Steps that a caller calls by name: one that requires a level, and one that a read answers.";
	cycles = declaresTestDomains();
	private from = () => ({ getWorld: () => this.getWorld(), steppers: runSteppers(this.getWorld()) });
	steps = declareSteps({
		writeAtALevel: { description: TEST_STEP, gwta: "write at a level", requiresQualifiers: ["atAccess"], contract: { changes: [] }, action: () => actionOK() },
		callTheWrite: {
			description: TEST_STEP,
			gwta: "call the write",
			readsQualifiers: ["atAccess"],
			action: async () => (await callStatedStepFrom(this.from(), stepMethodName(MovingStepper.name, "writeAtALevel"), {})).result,
		},
		move: {
			description: TEST_STEP,
			gwta: "move",
			capability: MOVES,
			answeredBy: "showWhere",
			contract: { products: TEST_DOMAIN.count, changes: [] },
			action: () => actionOKWithProducts(MOVED),
		},
		showWhere: { description: TEST_STEP, gwta: "show where", readsAt: Access.private, contract: { products: TEST_DOMAIN.count }, action: () => actionOKWithProducts(READ) },
		moveUnread: {
			description: TEST_STEP,
			gwta: "move without a read",
			action: () =>
				runAuthorizedWith([MOVES], async () => {
					const { getWorld, steppers } = this.from();
					const { result } = await callStatedStepFrom({ getWorld, steppers }, stepMethodName(MovingStepper.name, "move"), {});
					const world = getWorld();
					answered = await answeredFor({ registry: runRegistry(world), world, steppers }, runRegistry(world).named(stepMethodName(MovingStepper.name, "move")), result);
					return actionOK();
				}),
		},
	});
}

describe("a call of a step that requires a qualifier", () => {
	const lastOf = async (line: string) => (await passWithDefaults(line, [Haibun, AuthorityStepper, MovingStepper])).featureResults[0]?.stepResults.at(-1);

	it("is refused where the call doesn't state it, and runs in a call that does", async () => {
		expect(await lastOf("call the write"), "no level is stated").toMatchObject({ ok: false, errorMessage: expect.stringContaining(QUALIFIER.atAccess.phrase) });
		expect(await lastOf(`at access ${Access.private}, call the write`)).toMatchObject({ ok: true });
	});
});

describe("the answer to a call whose step another step answers", () => {
	it("is the step's own result where its caller may not run the read, since the step took effect", async () => {
		await passWithDefaults("move without a read", [AuthorityStepper, MovingStepper]);
		expect(answered).toMatchObject({ ok: true, products: MOVED });
	});
});

describe("a component's call", () => {
	it("holds the actions the steps it declares require, as the party its protocol proved", async () => {
		const res = await passWithDefaults(["hold the poster's delegation", "post as the poster"].join("\n"), [AuthorityStepper, ComponentStepper]);
		expect(res.ok, JSON.stringify(res.featureResults[0]?.stepResults.at(-1))).toBe(true);
		expect(held, "the public notice the contract changes").toContain(writeAction(Access.public));
		expect(held, "the read at the step's readsAt").toContain(readAction(Access.private));
		expect(principal).toBe(POSTER_PARTY);
		expect(reads, "the types its delegation's target names").toEqual([NOTICE]);
	});

	it("holds the actions of the step it calls alone, and acts as an unnamed principal where its protocol doesn't prove a party", async () => {
		const res = await passWithDefaults(["hold the poster's delegation", "read as the poster for an unproved party"].join("\n"), [AuthorityStepper, ComponentStepper]);
		expect(res.ok, JSON.stringify(res.featureResults[0]?.stepResults.at(-1))).toBe(true);
		expect(held, "the read step's own read").toContain(readAction(Access.public));
		expect(held, "the other step's write, which the delegation allows").not.toContain(writeAction(Access.public));
		expect(principal, "the component's own key").toBeUndefined();
	});

	it("is refused where the component doesn't hold its delegation, once it is revoked, and for a step it doesn't declare", async () => {
		const refusal = async (lines: string[]) => (await passWithDefaults(lines.join("\n"), [AuthorityStepper, ComponentStepper])).featureResults[0]?.stepResults.at(-1)?.errorMessage;
		expect(await refusal(["post as the poster"])).toContain(noDelegationRecordedRefusal(POSTER));
		expect(await refusal(["hold the poster's delegation", "revoke the poster's delegation", "post as the poster"])).toContain(revokedReason(DELEGATION));
		expect(await refusal(["hold the poster's delegation", "call an undeclared step as the poster"])).toContain(undeclaredCallSaid(POSTER, "ComponentStepper-holdThePoster"));
	});
});

describe("the target of a component's delegation", () => {
	it("names each type it reads once, in one order whatever order they are declared in, and is the component's own path where it reads none", () => {
		const target = (reads: readonly string[]) => componentTargetPath({ component: POSTER, reads });
		expect(target(["B", "A", "B"])).toBe(`${componentPath(POSTER)}/reads/A,B`);
		expect(target(["A", "B"])).toBe(target(["B", "A"]));
		expect(target([])).toBe(componentPath(POSTER));
	});
});

/** A record type a reading component reads, stored private, and the component. */
const BULLETIN = "Bulletin";
const READER = "bulletin-reader";
/** A record type stored public, whose schema requires the bulletin it corrects. */
const CORRECTION = "Correction";
/** The type the reader declares it reads, which a case names as a type that isn't declared, and another as one whose bulletins it doesn't read. */
let readerReads = [BULLETIN];
/** What the reader's call reads within. */
let readBound: ReturnType<typeof accessBound> | undefined;

class ReaderStepper extends AStepper implements IHasCycles {
	description = "A component that reads one type's private records, and steps that hold its delegation over a target and read as it.";
	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({
					selectors: ["bulletin"],
					schema: z.object({ id: z.string() }),
					topology: { persistedAs: BULLETIN, id: "id", properties: {}, accessLevel: Access.private },
					description: "A bulletin a component reads",
				}),
				declareDomain({
					selectors: ["correction"],
					schema: z.object({ id: z.string(), corrects: z.string() }),
					topology: { persistedAs: CORRECTION, id: "id", properties: {}, edges: { corrects: { rel: LinkRelations.TARGET.rel, range: BULLETIN } }, accessLevel: Access.public },
					description: "A correction of a bulletin",
				}),
			],
			components: [{ component: READER, allows: { actions: [readAction(Access.private)], reads: readerReads }, because: "the test's component reads bulletins" }],
		}),
	};
	/** Holds the reader's delegation, whose verdict states `path` under the origin as its target. */
	private holdOver(path: string) {
		const [grant] = componentGrants(this.getWorld(), runSteppers(this.getWorld()));
		if (grant === undefined) return actionNotOK("the stepper declares a component");
		const restsOn = {
			capabilities: [DELEGATION],
			controllers: ["did:example:reader"],
			delegators: [],
			expires: new Date(Date.now() + 60_000).toISOString(),
			delegation: { label: "Capability", id: DELEGATION },
			holder: HOLDER_KIND.agent,
		};
		const verdict = { ok: true as const, principal: "did:example:reader", allowedAction: [...grant.allowedAction], restsOn, invocationTarget: `http://reader.test${path}` };
		heldAuthority(this.getWorld().runtime, "the test").holdComponent(grant, verdict);
		return actionOK();
	}
	steps = declareSteps({
		holdOverType: {
			description: TEST_STEP,
			gwta: "hold the reader's delegation over its type",
			action: () => this.holdOver(componentTargetPath({ component: READER, reads: [BULLETIN] })),
		},
		holdOverOwnPath: { description: TEST_STEP, gwta: "hold the reader's delegation over its own path", action: () => this.holdOver(componentPath(READER)) },
		readAsReader: {
			description: TEST_STEP,
			gwta: "read as the reader",
			action: async () => {
				readBound = await runAsComponent(this.getWorld(), READER, () => Promise.resolve(accessBound()));
				return actionOK();
			},
		},
	});
}

describe("a component that reads one type", () => {
	const run = async (lines: string[]) => (await passWithDefaults(lines.join("\n"), [AuthorityStepper, ReaderStepper])).featureResults[0]?.stepResults.at(-1);
	it("reads at private, confined to the type its delegation's target names under its own path", async () => {
		const last = await run(["hold the reader's delegation over its type", "read as the reader"]);
		expect(last?.ok, last?.errorMessage).toBe(true);
		expect(readBound).toMatchObject({ ceiling: Access.private, reads: [BULLETIN] });
	});

	it("is refused a delegation over its own path, which doesn't name its type, a type that isn't declared, and a type without the private type its records are required to name", async () => {
		expect((await run(["hold the reader's delegation over its own path"]))?.errorMessage).toContain(
			componentReadsAtClause([BULLETIN], componentTargetPath({ component: READER, reads: [BULLETIN] })),
		);
		const refusals = {
			Undeclared: undeclaredReadsRefusal("ReaderStepper", READER, "Undeclared"),
			[CORRECTION]: unreadReferencesRefusal("ReaderStepper", READER, CORRECTION, "corrects", BULLETIN),
		};
		try {
			for (const [type, refusal] of Object.entries(refusals)) {
				readerReads = [type];
				expect((await run(["hold the reader's delegation over its type"]))?.errorMessage).toContain(refusal);
			}
		} finally {
			readerReads = [BULLETIN];
		}
	});
});
