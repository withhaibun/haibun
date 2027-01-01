/**
 * The `signing as` qualifier on AuthorityStepper: it chooses a key stated by the registered invoker's `signers()`, refuses a key
 * the instance doesn't hold with `unheld` and the edit remedy naming `key`, and refuses any key to a caller outside this instance
 * that the key's party delegated nothing to.
 */
import { describe, expect, it } from "vitest";
import type { TWorld } from "../lib/actuality/domains/world.js";
import { AUTHORITY_CAPABILITIES } from "../lib/domains/actions.js";
import { SIGNER_FIELD, unheldSignerRefusal } from "../lib/domains/authority-types.js";
import { enclosedBy, laterCall, requestInCall, runAsInstance, runInCall, verifiedCallerAt } from "../lib/domains/capability-context.js";
import { REFUSAL_CAUSE } from "../lib/domains/refusal.js";
import { REMEDY } from "../lib/domains/refusal-terms.js";
import { PRINCIPAL_LABEL } from "../lib/domains/resources.js";
import { heldAuthority } from "../lib/domains/session-authority.js";
import { inTestStep } from "../lib/test/declared-types.js";
import { FakeInvoker } from "../lib/test/fake-authority.js";
import { refusalCarried, requestRemedy } from "../lib/transport/domains/rpc-wire.js";
import type { TStepContext } from "../lib/steps/domains/stepper.js";
import AuthorityStepper from "./authority-stepper.js";

const HELD = "did:key:held.test";
const UNHELD = "did:key:unheld.test";

async function steppedWithInvoker(holder?: string) {
	const world = { runtime: { keys: {} }, moduleOptions: {} } as unknown as TWorld;
	const stepper = new AuthorityStepper();
	await stepper.setWorld(world, []);
	if (holder !== undefined) heldAuthority(world.runtime, "signing test requests").registerInvoker(new FakeInvoker(holder));
	return stepper;
}

/** Runs `within` as a statement of the instance's own feature. */
const itself = <T>(within: () => T): T => runAsInstance(() => inTestStep("1", within));
/** Opens `signing as key`. */
const opened = (stepper: AuthorityStepper, key: string) => stepper.steps.signingAs.context({ key: { id: key }, statement: undefined } as never, undefined as never);

describe("AuthorityStepper signingAs", () => {
	it("chooses a held signer stated by the registered invoker's signers()", async () => {
		const stepper = await steppedWithInvoker(HELD);
		const within = (await itself(() => opened(stepper, HELD))) as (run: () => unknown) => unknown;
		expect(requestInCall(), "no key is named outside the step").toEqual({ signer: undefined });
		expect(await itself(() => within(() => requestInCall()))).toEqual({ signer: HELD });
	});

	it("signs each later proof of a statement with the key that its first proof signs with", async () => {
		const stepper = await steppedWithInvoker(HELD);
		const later = await itself(async () => {
			const within = (await opened(stepper, HELD)) as TStepContext;
			return await enclosedBy(async () => (await opened(stepper, HELD)) as TStepContext, within)(async () => laterCall(["Widget:read"]));
		});
		expect(await runAsInstance(() => inTestStep("2", () => later(async () => requestInCall())))).toEqual({ signer: HELD });
	});

	it("refuses a key signers() doesn't state, with unheld and an edit remedy naming key", async () => {
		for (const holder of [HELD, undefined]) {
			const stepper = await steppedWithInvoker(holder);
			const refused = itself(() => opened(stepper, UNHELD)).catch(refusalCarried);
			expect(await refused).toMatchObject({
				refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: PRINCIPAL_LABEL, id: UNHELD } },
				remedy: { do: REMEDY.edit, field: SIGNER_FIELD },
			});
		}
	});

	it("doesn't tell a caller that acts as a party whose key isn't held which keys are", async () => {
		const stepper = await steppedWithInvoker(HELD);
		const refused = Promise.resolve(runInCall(verifiedCallerAt({ held: ["*"], principal: UNHELD }), () => opened(stepper, UNHELD))).catch(refusalCarried);
		expect(await refused).toEqual(unheldSignerRefusal(UNHELD));
		expect(JSON.stringify(unheldSignerRefusal(UNHELD))).not.toContain(HELD);
	});

	it("refuses a caller outside this instance the key of a party that delegated nothing to it, in the same words whether or not the key is held", async () => {
		const stepper = await steppedWithInvoker(HELD);
		const caller = "did:key:remote-caller";
		for (const named of [HELD, UNHELD]) {
			const asked = runInCall(verifiedCallerAt({ held: ["*"], principal: caller }), () => opened(stepper, named));
			await expect(asked).rejects.toMatchObject({
				refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: PRINCIPAL_LABEL, id: named }, holder: caller },
				remedy: requestRemedy(AUTHORITY_CAPABILITIES.signRequest),
			});
		}
	});
});
