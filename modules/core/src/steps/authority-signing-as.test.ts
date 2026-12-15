/**
 * The `signing as` qualifier on AuthorityStepper: it chooses a key stated by the registered invoker's `signers()`, refuses a key
 * the instance doesn't hold with `unheld` and the edit remedy naming `key`, and refuses any key to a caller outside this instance
 * with the remedy of proving the caller's own key.
 */
import { describe, expect, it } from "vitest";
import type { TWorld } from "../lib/actuality/domains/world.js";
import { SIGNER_FIELD } from "../lib/domains/authority-types.js";
import { callSigner, runInCall, verifiedCallerAt } from "../lib/domains/capability-context.js";
import { REFUSAL_CAUSE } from "../lib/domains/refusal.js";
import { REMEDY } from "../lib/domains/refusal-terms.js";
import { PRINCIPAL_LABEL } from "../lib/domains/resources.js";
import { heldAuthority } from "../lib/domains/session-authority.js";
import { FakeInvoker } from "../lib/test/fake-authority.js";
import { PROVE_KEY, refusalCarried } from "../lib/transport/domains/rpc-wire.js";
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

describe("AuthorityStepper signingAs", () => {
	it("chooses a held signer stated by the registered invoker's signers()", async () => {
		const stepper = await steppedWithInvoker(HELD);
		const within = (await stepper.steps.signingAs.context?.({ key: { id: HELD }, statement: undefined } as never, undefined as never)) as (run: () => unknown) => unknown;
		expect(callSigner(), "no key is named outside the step").toBeUndefined();
		expect(within(() => callSigner())).toBe(HELD);
	});

	it("refuses a key signers() doesn't state, with unheld and an edit remedy naming key", async () => {
		for (const holder of [HELD, undefined]) {
			const stepper = await steppedWithInvoker(holder);
			const refused = (() => {
				try {
					void stepper.steps.signingAs.context?.({ key: { id: UNHELD }, statement: undefined } as never, undefined as never);
				} catch (err) {
					return refusalCarried(err);
				}
			})();
			expect(refused).toMatchObject({
				refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: PRINCIPAL_LABEL, id: UNHELD } },
				remedy: { do: REMEDY.edit, field: SIGNER_FIELD },
			});
		}
	});

	it("refuses a caller outside this instance before checking held signers, with PROVE_KEY", async () => {
		const stepper = await steppedWithInvoker(HELD);
		const caller = "did:key:remote-caller";
		const opened = await runInCall(verifiedCallerAt({ held: ["*"], principal: caller }), () =>
			stepper.steps.signingAs.context?.({ key: { id: HELD }, statement: undefined } as never, undefined as never),
		);
		expect(opened).toEqual({ refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: PRINCIPAL_LABEL, id: HELD }, holder: caller }, remedy: PROVE_KEY });
	});
});
