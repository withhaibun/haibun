/** A component's calls: what each holds and reads under the delegation the instance recorded to the component, and the declarations the instance refuses. */
import { MADE_HERE } from "../../domains/record-identity.js";
import { beforeAll, describe, expect, it } from "vitest";
import * as z from "zod";
import { AStepper, declareSteps, type IHasCycles, type IStepperCycles } from "../domains/stepper.js";
import { actionNotOK, actionOK } from "../../domains/util.js";
import { passWithDefaults, warmPipeline } from "../../test/lib.js";
import { TEST_STEP } from "../../test/test-step.js";
import { Access, LinkRelations } from "../../domains/resources.js";
import { accessBound, inCall } from "../../domains/capability-context.js";
import { readAction, writeAction } from "../../domains/actions.js";
import { recordChange } from "../domains/contract.js";
import { stepMethodName } from "../domains/step-method.js";
import { heldAuthority } from "../../domains/session-authority.js";
import { componentReadsAtClause, noDelegationRecordedRefusal, revokedReason, undeclaredCallSaid } from "../../pipelines/session-authority.js";
import { runSteppers } from "../../actuality/domains/world.js";
import AuthorityStepper from "../../../steps/authority-stepper.js";

import { ComponentCalls, undeclaredReadsRefusal, unreadReferencesRefusal } from "./component-calls.js";
import { componentPath, componentTargetPath } from "../../domains/authority-types.js";
import { declareDomain } from "../../domains/declared-at.js";
import { HOLDER_KIND } from "../../domains/caveats.js";

beforeAll(warmPipeline);

/** A record type the component's step changes, stored unrestricted. */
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
	description = "A component's step that changes an unrestricted record, and steps that hold the component's delegation and call the step as the component does.";
	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({
					selectors: ["notice"],
					schema: z.object({ id: z.string() }),
					topology: { persistedAs: NOTICE, identity: MADE_HERE, id: "id", properties: {}, accessLevel: Access.unrestricted },
					description: "A notice a component posts",
				}),
			],
			components: [{ component: POSTER, allows: { steps: ["postNotice", "readNotice"], reads: [NOTICE] }, because: "the test's protocol proves who posts a notice" }],
		}),
	};
	/** Calls `method` as the component, acting as `party`, the party its protocol proved, or as an unnamed principal. */
	private async asComponent(method: string, party: string | undefined) {
		const { result } = await new ComponentCalls(this.getWorld()).call(POSTER, stepMethodName(this, method), {}, party);
		return result.ok ? actionOK() : actionNotOK(result.errorMessage);
	}
	steps = declareSteps({
		postNotice: {
			description: TEST_STEP,
			gwta: "post the notice",
			readsRecordsAt: Access.confidential,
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
			readsRecordsAt: Access.unrestricted,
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
				const [grant] = new ComponentCalls(this.getWorld()).grants(runSteppers(this.getWorld()));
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

describe("a component's call", () => {
	it("holds the actions the steps it declares require, as the party its protocol proved", async () => {
		const res = await passWithDefaults(["hold the poster's delegation", "post as the poster"].join("\n"), [AuthorityStepper, ComponentStepper]);
		expect(res.ok, JSON.stringify(res.featureResults[0]?.stepResults.at(-1))).toBe(true);
		expect(held, "the unrestricted notice the contract changes").toContain(writeAction(Access.unrestricted));
		expect(held, "the read at the level of the records the step reads").toContain(readAction(Access.confidential));
		expect(principal).toBe(POSTER_PARTY);
		expect(reads, "the types its delegation's target names").toEqual([NOTICE]);
	});

	it("holds the actions of the step it calls alone, and acts as an unnamed principal where its protocol doesn't prove a party", async () => {
		const res = await passWithDefaults(["hold the poster's delegation", "read as the poster for an unproved party"].join("\n"), [AuthorityStepper, ComponentStepper]);
		expect(res.ok, JSON.stringify(res.featureResults[0]?.stepResults.at(-1))).toBe(true);
		expect(held, "the read step's own read").toContain(readAction(Access.unrestricted));
		expect(held, "the other step's write, which the delegation allows").not.toContain(writeAction(Access.unrestricted));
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

/** A record type a reading component reads, stored confidential, and the component. */
const BULLETIN = "Bulletin";
const READER = "bulletin-reader";
/** A record type stored unrestricted, whose schema requires the bulletin it corrects. */
const CORRECTION = "Correction";
/** The type the reader declares it reads, which a case names as a type that isn't declared, and another as one whose bulletins it doesn't read. */
let readerReads = [BULLETIN];
/** What the reader's call reads within. */
let readBound: ReturnType<typeof accessBound> | undefined;

class ReaderStepper extends AStepper implements IHasCycles {
	description = "A component that reads one type's confidential records, and steps that hold its delegation over a target and read as it.";
	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({
					selectors: ["bulletin"],
					schema: z.object({ id: z.string() }),
					topology: { persistedAs: BULLETIN, identity: MADE_HERE, id: "id", properties: {}, accessLevel: Access.confidential },
					description: "A bulletin a component reads",
				}),
				declareDomain({
					selectors: ["correction"],
					schema: z.object({ id: z.string(), corrects: z.string() }),
					topology: {
						persistedAs: CORRECTION,
						identity: MADE_HERE,
						id: "id",
						properties: {},
						edges: { corrects: { rel: LinkRelations.TARGET.rel, range: BULLETIN } },
						accessLevel: Access.unrestricted,
					},
					description: "A correction of a bulletin",
				}),
			],
			components: [{ component: READER, allows: { actions: [readAction(Access.confidential)], reads: readerReads }, because: "the test's component reads bulletins" }],
		}),
	};
	/** Holds the reader's delegation, whose verdict states `path` under the origin as its target. */
	private holdOver(path: string) {
		const [grant] = new ComponentCalls(this.getWorld()).grants(runSteppers(this.getWorld()));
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
				readBound = await new ComponentCalls(this.getWorld()).run(READER, () => Promise.resolve(accessBound()));
				return actionOK();
			},
		},
	});
}

describe("a component that reads one type", () => {
	const run = async (lines: string[]) => (await passWithDefaults(lines.join("\n"), [AuthorityStepper, ReaderStepper])).featureResults[0]?.stepResults.at(-1);
	it("reads at confidential, confined to the type its delegation's target names under its own path", async () => {
		const last = await run(["hold the reader's delegation over its type", "read as the reader"]);
		expect(last?.ok, last?.errorMessage).toBe(true);
		expect(readBound).toMatchObject({ ceiling: Access.confidential, reads: [BULLETIN] });
	});

	it("is refused a delegation over its own path, which doesn't name its type, a type that isn't declared, and a type without the confidential type its records are required to name", async () => {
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
