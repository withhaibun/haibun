import { describe, expect, it } from "vitest";
import * as z from "zod";
import { AStepper, declareSteps, type IHasCycles, type IStepperCycles } from "../domains/stepper.js";
import { actionNotOK, actionOK } from "../../domains/util.js";
import { passWithDefaults } from "../../test/lib.js";
import { TEST_STEP } from "../../test/test-step.js";
import { Access } from "../../domains/resources.js";
import { inCall } from "../../domains/capability-context.js";
import { readAction, writeAction } from "../../domains/actions.js";
import { recordChange } from "../domains/contract.js";
import { stepMethodName } from "../domains/step-method.js";
import { heldAuthority } from "../../domains/session-authority.js";
import { runSteppers } from "../../actuality/domains/world.js";
import AuthorityStepper from "../../../steps/authority-stepper.js";
import { callStepAsComponent, componentGrants } from "./call-step.js";
import { declareDomain } from "../../domains/declared-at.js";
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
			components: [{ component: POSTER, allows: { steps: ["postNotice", "readNotice"] }, because: "the test's protocol proves who posts a notice" }],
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
					expires: new Date(Date.now() + 60_000).toISOString(),
					delegation: { label: "Capability", id: DELEGATION },
					holder: HOLDER_KIND.agent,
				};
				heldAuthority(this.getWorld().runtime, "the test").holdComponent(grant, { ok: true, principal: "did:example:component", allowedAction: [...grant.allowedAction], restsOn });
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
		expect(res.ok, JSON.stringify(res.featureResults?.[0]?.stepResults.at(-1))).toBe(true);
		expect(held, "the public notice the contract changes").toContain(writeAction(Access.public));
		expect(held, "the read at the step's readsAt").toContain(readAction(Access.private));
		expect(principal).toBe(POSTER_PARTY);
	});

	it("holds the actions of the step it calls alone, and acts as an unnamed principal where its protocol doesn't prove a party", async () => {
		const res = await passWithDefaults(["hold the poster's delegation", "read as the poster for an unproved party"].join("\n"), [AuthorityStepper, ComponentStepper]);
		expect(res.ok, JSON.stringify(res.featureResults?.[0]?.stepResults.at(-1))).toBe(true);
		expect(held, "the read step's own read").toContain(readAction(Access.public));
		expect(held, "the other step's write, which the delegation allows").not.toContain(writeAction(Access.public));
		expect(principal, "the component's own key").toBeUndefined();
	});

	it("is refused where the component doesn't hold its delegation, once it is revoked, and for a step it doesn't declare", async () => {
		const refusal = async (lines: string[]) =>
			(await passWithDefaults(lines.join("\n"), [AuthorityStepper, ComponentStepper])).featureResults?.[0]?.stepResults.at(-1)?.errorMessage;
		expect(await refusal(["post as the poster"])).toContain(`the instance didn't record a delegation to ${POSTER}`);
		expect(await refusal(["hold the poster's delegation", "revoke the poster's delegation", "post as the poster"])).toContain(`${DELEGATION} was revoked`);
		expect(await refusal(["hold the poster's delegation", "call an undeclared step as the poster"])).toContain("doesn't call ComponentStepper-holdThePoster");
	});
});
