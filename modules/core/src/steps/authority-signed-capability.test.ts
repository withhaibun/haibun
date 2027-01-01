/**
 * Tests the signed-capability step of AuthorityStepper: `holding capability {cap} over {target}, {what}`. A signed
 * capability proves the principal, and a registered IAuthorityVerifier verifies the capability. The verifier in these
 * tests is a test double. haibun-core doesn't implement cryptography, and the consumer implements the ZCAP-LD verifier.
 * The stub verifier doesn't return a principal, so the statement runs as the capability's controller, and authored writes
 * name the controller as author.
 */
import { MADE_HERE } from "../lib/domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { getDefaultWorld, testWithWorld } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import { resolveSitePrincipal } from "../lib/domains/host-id.js";
import { AStepper, type IHasCycles, type IStepperCycles, declareSteps } from "../lib/steps/domains/stepper.js";
import { Access, NOTE_LABEL, LinkRelations, AccessQuery } from "../lib/domains/resources.js";
import { getAuthority, heldAuthority } from "../lib/domains/session-authority.js";
import { EVERY_ACTION, readAction } from "../lib/domains/actions.js";
import type { TAuthorityEvidence } from "../lib/domains/authority-types.js";
import { stubVerifier } from "../lib/test/fake-authority.js";
import { itemAt } from "../lib/domains/item-at.js";
import { readUpTo } from "../lib/records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "../lib/domains/hypermedia.js";
import AuthorityStepper from "./authority-stepper.js";
import ResourcesStepper from "./resources-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import { declareDomain } from "../lib/domains/declared-at.js";
import { admitOpening, attributedCall, callerAt, inCall, runAnothersText, runInCall } from "../lib/domains/capability-context.js";
import { PROVE_KEY, requestRemedy } from "../lib/transport/domains/rpc-wire.js";
import { CAVEAT_TYPE, CAVEATED_ACTION, type TOpeningCaveat } from "../lib/domains/caveats.js";
import { actionOK } from "../lib/domains/util.js";
import { causeSaid, EXCEEDED_BOUND } from "../lib/domains/refusal.js";
import { REFUSAL_CAUSE, RELOAD, REMEDY } from "../lib/domains/refusal-terms.js";
import { TEST_STEP } from "../lib/test/test-step.js";

const TEST_NODE_LABEL = "TestNode";
const testNodeDomain = declareDomain({
	selectors: ["test-node"],
	schema: z.object({ id: z.string() }),
	description: "Minimal persisted type for signed-capability attribution tests",
	topology: { persistedAs: TEST_NODE_LABEL, identity: MADE_HERE, accessLevel: Access.confidential, id: "id", properties: { id: LinkRelations.IDENTIFIER.rel } },
});

class TestNodeStepper extends AStepper implements IHasCycles {
	description = "Declares a minimal persisted type for attribution tests, and a server's bind that the call's caveats admit.";
	cycles: IStepperCycles = { getConcerns: () => ({ domains: [testNodeDomain] }) };
	steps = declareSteps({
		listens: {
			description: TEST_STEP,
			gwta: "listen on port {port: number}",
			action: ({ port }) => (admitOpening({ action: CAVEATED_ACTION.listen, what: "a test's server", port }), Promise.resolve(actionOK())),
		},
	});
}

/** Holds the evidence the registered verifier last received, and the result it returns. StubVerifierStepper registers
 *  the verifier after AuthorityStepper installs the authority. */
const verifierState: { lastEvidence?: TAuthorityEvidence; ok: boolean; error?: string; caveats?: TOpeningCaveat[] } = { ok: true };
/** Sets the result the verifier returns next, with the caveats its chain states, and clears the evidence it last received. */
const verifierDecides = (ok: boolean, error?: string, caveats?: TOpeningCaveat[]) => {
	Object.assign(verifierState, { ok, error, caveats, lastEvidence: undefined });
};

class StubVerifierStepper extends AStepper implements IHasCycles {
	description = "Registers a verifier that returns the result a test sets. The verifier writes the evidence it receives to verifierState.";
	cycles: IStepperCycles = {
		startFeature: () => {
			const verifier = stubVerifier({
				verify: (evidence) => {
					verifierState.lastEvidence = evidence;
					return Promise.resolve(
						verifierState.ok
							? { ok: true, allowedAction: [EVERY_ACTION], ...(verifierState.caveats && { caveats: verifierState.caveats }) }
							: { ok: false, error: verifierState.error ?? "bad signature" },
					);
				},
			});
			getAuthority(this.getWorld().runtime)?.registerVerifier(verifier);
		},
	};
	steps = declareSteps({});
}

const SUBKEY_DID = "did:site:0:alice";
const CAP_JSON = JSON.stringify({
	id: "urn:zcap:alice-note",
	controller: SUBKEY_DID,
	invocationTarget: "urn:res:1",
	allowedAction: ["ResourcesStepper:note", readAction(Access.unrestricted)],
	parentCapability: "urn:zcap:root:res:1",
	proof: { type: "DataIntegrityProof", verificationMethod: `${SUBKEY_DID}#key-1`, proofValue: "z-stub-signature" },
});

const STEPPERS = [AuthorityStepper, StubVerifierStepper, ResourcesStepper, TestNodeStepper, VariablesStepper, LogicStepper];

describe("AuthorityStepper signed-capability path", () => {
	it("attributes authored writes inside `holding capability` to the verified capability's controller", async () => {
		verifierDecides(true);
		const world = getDefaultWorld({ HAIBUN_LOG_LEVEL: "none" });
		world.runtime.keys = { ...world.runtime.keys, principal: resolveSitePrincipal({}) };

		const feature = {
			path: "/features/authority-signed-capability.feature",
			content: `
given cap as ${CAP_JSON}
holding capability cap over "urn:res:1", note on "${TEST_NODE_LABEL}" "node-1" with "hi from the capability holder"
`,
		};

		const result = await testWithWorld(world, [feature], STEPPERS);
		if (!result.ok) {
			const steps = result.featureResults.flatMap((fr) => fr.stepResults.map((sr) => `${sr.in}: ${sr.ok}${sr.ok ? "" : `, ${sr.errorMessage}`}`));
			throw new Error(`failure: ${result.failure?.error.message ?? "none"}\n${steps.join("\n")}`);
		}
		expect(result.ok).toBe(true);

		const store = world.shared.getStore();
		const notes = await readUpTo(store, { accessLevel: AccessQuery.all, label: NOTE_LABEL }, MAX_PAGE_ROWS);
		expect(notes.length).toBe(1);
		expect(itemAt(notes, 0).author).toBe(SUBKEY_DID);

		const evidence = verifierState.lastEvidence;
		if (evidence?.kind !== "document") throw new Error("the verifier didn't receive a document to verify");
		expect(evidence.action, "the evidence doesn't name an action, so the verifier checks the document for every action the document allows").toBeUndefined();
		expect(evidence.target, "the evidence names the invocation target").toBe("urn:res:1");
		expect(evidence.document.id, "the evidence holds the parsed document").toBe("urn:zcap:alice-note");
		expect(evidence.presenter, "the evidence names the root as the presenter, and a verifier checks the presenter against the document's controller").toEqual({ root: true });
	});

	it("refuses a capability's use outside its target, naming the target that exceeds it", async () => {
		verifierDecides(true);
		const world = getDefaultWorld({ HAIBUN_LOG_LEVEL: "none" });
		world.runtime.keys = { ...world.runtime.keys, principal: resolveSitePrincipal({}) };
		const feature = {
			path: "/features/authority-signed-capability-elsewhere.feature",
			content: `
given cap as ${CAP_JSON}
holding capability cap over "urn:res:2", note on "${TEST_NODE_LABEL}" "node-1" with "should never be written"
`,
		};
		const result = await testWithWorld(world, [feature], STEPPERS);
		expect(result.ok).toBe(false);
		const refusals = result.featureResults.flatMap((fr) => fr.stepResults.flatMap((sr) => (sr.ok ? [] : [sr.errorMessage])));
		expect(refusals.join("\n")).toContain(causeSaid({ cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.target, stated: "urn:res:2", held: "urn:res:1" }));
		expect(await readUpTo(world.shared.getStore(), { accessLevel: AccessQuery.all, label: NOTE_LABEL }, MAX_PAGE_ROWS)).toHaveLength(0);
	});

	it("refuses an opening outside a caveat the verified capability's chain states", async () => {
		verifierDecides(true, undefined, [{ type: CAVEAT_TYPE.portRange, from: 8000, to: 8099 }]);
		const holding = (port: number) => {
			const world = getDefaultWorld({ HAIBUN_LOG_LEVEL: "none" });
			world.runtime.keys = { ...world.runtime.keys, principal: resolveSitePrincipal({}) };
			const content = `given cap as ${CAP_JSON}\nholding capability cap over "urn:res:1", listen on port ${port}`;
			return testWithWorld(world, [{ path: `/features/caveat-${port}.feature`, content }], STEPPERS);
		};
		expect((await holding(8080)).ok, "a port within the caveat's range").toBe(true);
		const result = await holding(9000);
		expect(result.ok).toBe(false);
		const refusals = result.featureResults.flatMap((fr) => fr.stepResults.flatMap((sr) => (sr.ok ? [] : [{ refused: sr.refused, remedy: sr.remedy }])));
		const refused = { cause: REFUSAL_CAUSE.exceeds, bound: CAVEAT_TYPE.portRange, stated: "9000", held: "8000 to 8099" };
		expect(refusals).toContainEqual({ refused, remedy: requestRemedy(CAVEATED_ACTION.listen) });
	});

	it("refuses a document that isn't a capability, a caller that proved no key and a capability over another audience than the call's, each by its cause and its remedy", async () => {
		const [own, other] = ["https://a.example/actors/own", "https://a.example/actors/other"];
		const world = getDefaultWorld({ HAIBUN_LOG_LEVEL: "none" });
		const [stepper, logic] = [new AuthorityStepper(), new LogicStepper()];
		for (const loaded of [stepper, logic]) await loaded.setWorld(world, [stepper, logic]);
		heldAuthority(world.runtime, "a test's capability").registerVerifier(
			stubVerifier({ verify: () => Promise.resolve({ ok: true, allowedAction: [EVERY_ACTION], audience: other }) }),
		);
		const opened = (caller: Parameters<typeof callerAt>[0], cap: unknown) =>
			runInCall(callerAt(caller), () => stepper.steps.holdingCapability.context({ cap, target: "urn:res:1", what: undefined } as never, undefined as never));
		const held = [EVERY_ACTION];
		expect(await opened({ held, principal: SUBKEY_DID }, {}), "the document").toMatchObject({
			refused: { cause: REFUSAL_CAUSE.invalid, field: "cap" },
			remedy: { do: REMEDY.edit, field: "cap" },
		});
		expect(await opened({ held, principal: undefined }, CAP_JSON), "the caller").toEqual({ refused: { cause: REFUSAL_CAUSE.unproven }, remedy: PROVE_KEY });
		expect(await opened({ held, principal: SUBKEY_DID, audience: own }, CAP_JSON), "the audience").toEqual({
			refused: { cause: REFUSAL_CAUSE.mismatch, field: "audience", expected: own, stated: other },
			remedy: RELOAD.authority,
		});
	});

	it("holds no more than the call does where a model or a saved line wrote the statement, and what the capability allows where the caller wrote it", async () => {
		const world = getDefaultWorld({ HAIBUN_LOG_LEVEL: "none" });
		const [stepper, logic] = [new AuthorityStepper(), new LogicStepper()];
		for (const loaded of [stepper, logic]) await loaded.setWorld(world, [stepper, logic]);
		heldAuthority(world.runtime, "a test's capability").registerVerifier(stubVerifier({ verify: () => Promise.resolve({ ok: true, allowedAction: [EVERY_ACTION] }) }));
		const held = [readAction(Access.unrestricted)];
		const holds = async () => {
			const context = await stepper.steps.holdingCapability.context({ cap: CAP_JSON, target: "urn:res:1", what: undefined } as never, undefined as never);
			if (typeof context !== "function") throw new Error(JSON.stringify(context));
			return await context(() => Promise.resolve(inCall()?.held));
		};
		const caller = callerAt({ held, principal: SUBKEY_DID });
		expect(await runInCall(caller, holds), "the caller's own statement").toEqual([EVERY_ACTION]);
		expect(await runInCall(attributedCall(caller, "a-model"), holds), "a model's").toEqual(held);
		expect(await runInCall(caller, () => runAnothersText(held, holds)), "a saved line's").toEqual(held);
	});

	it("fails the step and doesn't write a record when the registered verifier rejects the signed capability", async () => {
		verifierDecides(false, "invalid proof");
		const world = getDefaultWorld({ HAIBUN_LOG_LEVEL: "none" });
		world.runtime.keys = { ...world.runtime.keys, principal: resolveSitePrincipal({}) };

		const feature = {
			path: "/features/authority-signed-capability-fail.feature",
			content: `
given cap as ${CAP_JSON}
holding capability cap over "urn:res:1", note on "${TEST_NODE_LABEL}" "node-1" with "should never be written"
`,
		};

		const result = await testWithWorld(world, [feature], STEPPERS);
		expect(result.ok).toBe(false);

		const store = world.shared.getStore();
		const notes = await readUpTo(store, { accessLevel: AccessQuery.all, label: NOTE_LABEL }, MAX_PAGE_ROWS);
		expect(notes.length).toBe(0);
	});
});
