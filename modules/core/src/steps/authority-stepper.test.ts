/**
 * Tests `holding only {actions}, {what}`. The statement runs as the same caller with only those of the listed actions that
 * its caller holds. The step narrows what a caller holds and never widens it, so a feature can state a caller that holds
 * some actions and not others. The file also tests `confirming {actions}, {what}`, `show held calls` and `delegations to the caller`.
 */
import { counted } from "../lib/domains/hypermedia.js";
import { listedProducts, matchingItems } from "../lib/domains/lists.js";
import { beforeAll, describe, expect, it } from "vitest";
import { getDefaultWorld, passWithDefaults, callOfTest, warmSteppers } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import { AStepper, declareSteps } from "../lib/steps/domains/stepper.js";
import { OK } from "../lib/domains/protocol.js";
import { actionNotOK } from "../lib/domains/util.js";
import { readingAt, runInCall } from "../lib/domains/capability-context.js";
import { getAuthority } from "../lib/domains/session-authority.js";
import { buildStepRegistry } from "../lib/steps/pipelines/step-registry.js";
import { DELEGATIONS_READ_ACTION, DELEGATIONS_READ_METHOD } from "../lib/domains/authority-types.js";
import { stubVerifier } from "../lib/test/fake-authority.js";
import AuthorityStepper from "./authority-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import { addStepperConcerns } from "../lib/actuality/pipelines/executor.js";
import { DOMAIN_TEXT } from "../lib/domains/domains.js";
import { readAction } from "../lib/domains/actions.js";
import { Access } from "../lib/domains/resources.js";
import { TEST_STEP } from "../lib/test/test-step.js";

const READS_PUBLIC = readAction(Access.unrestricted);

class PingStepper extends AStepper {
	description = "Provides the steps that these tests run.";
	steps = declareSteps({
		protectedPing: { description: TEST_STEP, exact: "protected ping", capability: "Ping:protected", action: () => Promise.resolve(OK) },
		otherPing: { description: TEST_STEP, exact: "other ping", capability: "Ping:other", action: () => Promise.resolve(OK) },
		readsPublicOnly: {
			description: TEST_STEP,
			exact: "reads unrestricted only",
			action: () => Promise.resolve(readingAt() === Access.unrestricted ? OK : actionNotOK(`reads at ${readingAt() ?? "every level"}`)),
		},
		repeats: { description: TEST_STEP, gwta: `repeats {said: ${DOMAIN_TEXT}}`, action: ({ said }) => Promise.resolve(said === KEPT ? OK : actionNotOK(`was given ${said}`)) },
		holdsACall: {
			description: TEST_STEP,
			exact: "holds a call",
			action: () => {
				const authority = getAuthority(this.getWorld().runtime);
				if (!authority) return Promise.resolve(actionNotOK("actuality doesn't hold an authority"));
				authority.holdWhile({ capabilities: [HELD_ON] });
				return Promise.resolve(OK);
			},
		},
		readsKept: {
			description: TEST_STEP,
			exact: "reads kept",
			action: async () => ((await this.getWorld().shared.get(KEPT_NAME)) === undefined ? OK : actionNotOK("read actuality's variable above its ceiling")),
		},
	});
}

/** The capability on which a held call rests. */
const HELD_ON = "urn:uuid:held-on";

/** A variable that actuality sets. A narrowed statement names this variable. */
const [KEPT_NAME, KEPT] = ["kept", "actuality's"];

const STEPPERS = [AuthorityStepper, VariablesStepper, PingStepper, LogicStepper];
const holds = async (content: string) => (await passWithDefaults([{ path: "/features/holding.feature", content }], STEPPERS)).ok;

// The first proof through steppers the engine hasn't seen translates their rules, so the file warms them once before its tests.
beforeAll(() => warmSteppers(STEPPERS));

describe("holding only", () => {
	it("runs a statement with a listed action its caller holds", async () => {
		expect(await holds(`holding only "Ping:protected", protected ping`)).toBe(true);
	});

	it("refuses a step whose action the statement doesn't list, though its caller holds it", async () => {
		expect(await holds(`given refused as unknown whether holding only "Ping:other", protected ping\nvariable refused.action is "Ping:protected"`)).toBe(true);
		expect(await holds(`holding only "Ping:other", protected ping`), "the refusal fails the statement").toBe(false);
	});

	it("never widens: a statement inside a narrower one holds only what both list", async () => {
		expect(
			await holds(
				`given refused as unknown whether holding only "Ping:other,${readAction(Access.unrestricted)}", holding only "Ping:protected", protected ping\nvariable refused.action is "Ping:protected"`,
			),
		).toBe(true);
	});
});

describe("confirming", () => {
	it("holds a listed action of its statement, and lets each other one run", async () => {
		expect(await holds(`given refused as unknown whether confirming "Ping:protected", protected ping\nvariable refused.action is "Ping:protected"`)).toBe(true);
		expect(await holds(`confirming "Ping:other", protected ping`)).toBe(true);
	});

	it("takes no action out: a statement inside, which states others or narrows what its caller holds, holds it too", async () => {
		for (const inside of ['confirming "Ping:other"', 'holding only "Ping:protected"'])
			expect(await holds(`given refused as unknown whether confirming "Ping:protected", ${inside}, protected ping\nvariable refused.action is "Ping:protected"`), inside).toBe(
				true,
			);
	});

	it("takes only an action that a step requires, and names the nearest one in place of another", async () => {
		expect(
			await holds(
				'given refused as unknown whether confirming "Ping:protectd", protected ping\nvariable refused.issue is "no step requires Ping:protectd. The nearest action is Ping:protected."',
			),
		).toBe(true);
		expect(await holds('confirming "Ping:protectd", protected ping')).toBe(false);
		expect(await holds('confirming "Storage:files.read,Storage:files.write", protected ping'), "the actions that only an argument determines").toBe(true);
	});

	it("refuses every action at once, since the step that proposes a call would be held too", async () => {
		expect(await holds(`confirming "*", protected ping`)).toBe(false);
	});
});

describe("holding only a read", () => {
	it("bounds what the statement reads to the level listed", async () => {
		expect(await holds(`holding only "PingStepper:readsPublicOnly,Read:${Access.unrestricted}", reads unrestricted only`)).toBe(true);
		expect(await holds(`reads unrestricted only`), "actuality outside a narrowed statement reads at every level").toBe(false);
	});
});

describe("reading at", () => {
	it("bounds each read of its statement to the level stated, and keeps the other actions its caller holds", async () => {
		expect(await holds(`reading at ${Access.unrestricted}, reads unrestricted only`)).toBe(true);
		expect(await holds(`reading at ${Access.unrestricted}, protected ping`), "the statement holds the caller's other actions").toBe(true);
		expect(await holds(`reading at ${Access.confidential}, reads unrestricted only`), "the statement reads at the level stated").toBe(false);
		expect(await holds(`reading at ${Access.disclosed}, reads unrestricted only`), "opened is a level of a stored record, and no reader reads at it").toBe(false);
	});

	it("refuses a level its caller doesn't hold, with the action the caller lacks", async () => {
		const narrowed = `holding only "PingStepper:readsPublicOnly,${READS_PUBLIC}", reading at ${Access.confidential}, reads unrestricted only`;
		expect(await holds(`given refused as unknown whether ${narrowed}\nvariable refused.action is "${readAction(Access.confidential)}"`)).toBe(true);
		expect(await holds(narrowed), "the refusal fails the statement").toBe(false);
	});

	it("reads at the narrowest level of nested statements", async () => {
		expect(await holds(`reading at ${Access.unrestricted}, reading at ${Access.confidential}, reads unrestricted only`)).toBe(true);
		expect(await holds(`reading at ${Access.confidential}, reading at ${Access.unrestricted}, reads unrestricted only`)).toBe(true);
	});

	it.each(["all", "secret"])("refuses the level %s, which isn't a level a record is held at", async (level) => {
		expect(await holds(`reading at ${level}, reads unrestricted only`)).toBe(false);
	});
});

describe("what a narrowed statement reads", () => {
	it("resolves its arguments with what actuality holds, and its step reads only within what the statement holds", async () => {
		expect(await holds(`given ${KEPT_NAME} as "${KEPT}"\nholding only "PingStepper:repeats,${READS_PUBLIC}", repeats ${KEPT_NAME}`)).toBe(true);
		expect(await holds(`given ${KEPT_NAME} as "${KEPT}"\nholding only "PingStepper:readsKept,${READS_PUBLIC}", reads kept`)).toBe(true);
	});

	it("resolves the arguments of a statement that reads at a stated level in its author's scope, at each depth, and its step reads at the level", async () => {
		expect(await holds(`given ${KEPT_NAME} as "${KEPT}"\nreading at unrestricted, repeats ${KEPT_NAME}`)).toBe(true);
		expect(await holds(`given ${KEPT_NAME} as "${KEPT}"\nreading at unrestricted, not that not that repeats ${KEPT_NAME}`), "a statement nested in the qualified one").toBe(true);
		expect(await holds(`given ${KEPT_NAME} as "${KEPT}"\nreading at unrestricted, reads kept`), "the step's own read is at unrestricted, and doesn't return the variable").toBe(
			true,
		);
	});
});

describe("the calls held open", () => {
	it("are listed by the capability each rests on", async () => {
		const result = await passWithDefaults([{ path: "/features/held.feature", content: "holds a call\nshow held calls\n" }], [AuthorityStepper, PingStepper, LogicStepper]);
		expect(result.featureResults[0]?.stepResults.at(-1)?.products).toMatchObject({ capabilities: [{ capability: HELD_ON, calls: 1 }] });
	});
});

describe("delegations to the caller", () => {
	const delegation = { id: "urn:uuid:pool", controller: "did:key:zSwimmer", allowedAction: ["Pool:enter"] };
	const records = { [delegation.id]: { persistedAs: "Capability", accessLevel: Access.confidential } };
	const verifier = stubVerifier({
		verify: () => Promise.resolve({ ok: false as const, error: "the stub verifier refuses every proof" }),
		delegationsTo: (controller) => Promise.resolve({ delegations: controller === delegation.controller ? [delegation] : [], records }),
	});
	const opened = async () => {
		const world = getDefaultWorld();
		const stepper = new AuthorityStepper();
		await stepper.setWorld(world, [stepper]);
		addStepperConcerns(world, [stepper]);
		return { world, stepper, readAs: (controller?: string) => runInCall({ ...callOfTest(), principal: controller, step: undefined }, () => stepper.steps.delegationsTo.action()) };
	};

	it("requires the action that only a key's own root grants, under the method that pages and launched instances call", async () => {
		const { world, stepper } = await opened();
		expect(buildStepRegistry([stepper], world).get(DELEGATIONS_READ_METHOD)?.descriptor.capability).toBe(DELEGATIONS_READ_ACTION);
	});

	it("returns the registered verifier's delegations to the key the call proved, and an empty list where a verifier isn't registered", async () => {
		const { world, readAs } = await opened();
		expect((await readAs(delegation.controller)).products, "a delegation isn't returned without a registered verifier").toEqual({ delegations: [], ...counted(0) });
		getAuthority(world.runtime)?.registerVerifier(verifier);
		expect((await readAs(delegation.controller)).products).toEqual({ delegations: [delegation], records, ...counted(1) });
		expect((await readAs("did:key:zStranger")).products, "another key's own delegations are returned").toEqual({ delegations: [], records, ...counted(0) });
	});

	it("keeps the records of the delegations a combinator keeps, by each document's id", () => {
		const declared = new AuthorityStepper().cycles.getConcerns?.().domains?.find(({ selectors }) => selectors.includes("delegations"))?.list;
		if (declared === undefined) throw new Error("the delegations domain doesn't declare its list");
		const other = { id: "urn:uuid:gym", controller: delegation.controller, allowedAction: ["Gym:enter"] };
		const both = { ...records, [other.id]: { persistedAs: "Capability", accessLevel: Access.confidential } };
		const listed = listedProducts({ delegations: [delegation, other], records: both, ...counted(2) }, declared, [{ listing: matchingItems("Pool") }], false);
		expect(listed).toEqual({ products: { delegations: [delegation], records, ...counted(1) } });
	});

	it("refuses a call that doesn't prove a key, since the read returns only the delegations to the calling key", async () => {
		const { world, readAs } = await opened();
		getAuthority(world.runtime)?.registerVerifier(verifier);
		const refused = await readAs(undefined);
		expect(refused.ok).toBe(false);
		expect(refused.ok === false && refused.errorMessage).toBe("the call doesn't prove a key, and the delegation read returns only the signing key's delegations. Sign the call.");
	});
});
