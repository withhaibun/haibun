/**
 * Tests the signed-capability step of AuthorityStepper: `holding capability {cap} at {target}, {what}`. A signed
 * capability proves the principal, and a registered IAuthorityVerifier verifies the capability. The verifier in these
 * tests is a test double. haibun-core doesn't implement cryptography, and the consumer implements the ZCAP-LD verifier.
 * The stub verifier doesn't return a principal, so the statement runs as the capability's controller, and authored writes
 * name the controller as author.
 */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { getDefaultWorld, testWithWorld } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import { resolveSitePrincipal } from "../lib/domains/host-id.js";
import { AStepper, type IHasCycles, type IStepperCycles, declareSteps } from "../lib/steps/domains/stepper.js";
import { Access, NOTE_LABEL, LinkRelations, AccessQuery } from "../lib/domains/resources.js";
import { getAuthority } from "../lib/domains/session-authority.js";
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

const TEST_NODE_LABEL = "TestNode";
const testNodeDomain = declareDomain({
	selectors: ["test-node"],
	schema: z.object({ id: z.string() }),
	description: "Minimal persisted type for signed-capability attribution tests",
	topology: { persistedAs: TEST_NODE_LABEL, accessLevel: Access.private, id: "id", properties: { id: LinkRelations.IDENTIFIER.rel } },
});

class TestNodeStepper extends AStepper implements IHasCycles {
	description = "Declares a minimal persisted type for attribution tests.";
	cycles: IStepperCycles = { getConcerns: () => ({ domains: [testNodeDomain] }) };
	steps = declareSteps({});
}

/** Holds the evidence the registered verifier last received, and the result it returns. StubVerifierStepper registers
 *  the verifier after AuthorityStepper installs the authority. */
const verifierState: { lastEvidence?: TAuthorityEvidence; ok: boolean; error?: string } = { ok: true };
/** Sets the result the verifier returns next, and clears the evidence it last received. */
const verifierDecides = (ok: boolean, error?: string) => {
	Object.assign(verifierState, { ok, error, lastEvidence: undefined });
};

class StubVerifierStepper extends AStepper implements IHasCycles {
	description = "Registers a verifier that returns the result a test sets. The verifier writes the evidence it receives to verifierState.";
	cycles: IStepperCycles = {
		startFeature: () => {
			const verifier = stubVerifier({
				verify: (evidence) => {
					verifierState.lastEvidence = evidence;
					return Promise.resolve(verifierState.ok ? { ok: true, allowedAction: [EVERY_ACTION] } : { ok: false, error: verifierState.error ?? "bad signature" });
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
	allowedAction: ["ResourcesStepper:note", readAction(Access.public)],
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
set cap as json to ${CAP_JSON}
holding capability cap at "urn:res:1", note on "${TEST_NODE_LABEL}" "node-1" with "hi from the capability holder"
`,
		};

		const result = await testWithWorld(world, [feature], STEPPERS);
		if (!result.ok) {
			const steps = result.featureResults?.flatMap((fr) => fr.stepResults.map((sr) => `${sr.in}: ${sr.ok}${sr.ok ? "" : `, ${sr.errorMessage}`}`)) ?? [];
			throw new Error(`failure: ${result.failure?.error?.message ?? "none"}\n${steps.join("\n")}`);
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
set cap as json to ${CAP_JSON}
holding capability cap at "urn:res:2", note on "${TEST_NODE_LABEL}" "node-1" with "should never be written"
`,
		};
		const result = await testWithWorld(world, [feature], STEPPERS);
		expect(result.ok).toBe(false);
		const refusals = result.featureResults?.flatMap((fr) => fr.stepResults.flatMap((sr) => (sr.ok ? [] : [sr.errorMessage]))) ?? [];
		expect(refusals.join("\n")).toContain("the call exceeds the capability by target: it states urn:res:2");
		expect(await readUpTo(world.shared.getStore(), { accessLevel: AccessQuery.all, label: NOTE_LABEL }, MAX_PAGE_ROWS)).toHaveLength(0);
	});

	it("fails the step and doesn't write a record when the registered verifier rejects the signed capability", async () => {
		verifierDecides(false, "invalid proof");
		const world = getDefaultWorld({ HAIBUN_LOG_LEVEL: "none" });
		world.runtime.keys = { ...world.runtime.keys, principal: resolveSitePrincipal({}) };

		const feature = {
			path: "/features/authority-signed-capability-fail.feature",
			content: `
set cap as json to ${CAP_JSON}
holding capability cap at "urn:res:1", note on "${TEST_NODE_LABEL}" "node-1" with "should never be written"
`,
		};

		const result = await testWithWorld(world, [feature], STEPPERS);
		expect(result.ok).toBe(false);

		const store = world.shared.getStore();
		const notes = await readUpTo(store, { accessLevel: AccessQuery.all, label: NOTE_LABEL }, MAX_PAGE_ROWS);
		expect(notes.length).toBe(0);
	});
});
