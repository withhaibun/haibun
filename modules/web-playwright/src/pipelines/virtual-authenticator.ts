/**
 * A virtual authenticator (WebAuthn Level 3, section 11.2), added to the current page over the Chrome DevTools Protocol, which a test of a
 * relying party creates and asserts passkeys with: CTAP2 over the internal transport, with discoverable credentials and user verification,
 * and the person's presence simulated. The authenticator signs as a hardware one does, so the server verifies what it verifies for one.
 * A production page never reaches it: it is test infrastructure, added by a step that drives the browser.
 */
import type { CDPSession, Page } from "playwright";
import { USER_VERIFICATION_OUTCOME } from "../domains/web-playwright.js";
import type { BrowserSession } from "./browser-session.js";

/** The authenticator a page holds, with the DevTools session that keeps it: a session that ends removes it. */
export type TVirtualAuthenticator = { cdp: CDPSession; authenticatorId: string };
type TOutcome = (typeof USER_VERIFICATION_OUTCOME)[keyof typeof USER_VERIFICATION_OUTCOME];

/** Adds a virtual authenticator to the current page whose user verification has `outcome`, or sets the outcome of the one it holds, so a
 *  credential it made asserts again with the outcome changed. Returns the authenticator's id. */
export const virtualAuthenticator = (session: BrowserSession, held: WeakMap<Page, TVirtualAuthenticator>, outcome: TOutcome): Promise<string> =>
	session.withPage(async (page) => {
		const isUserVerified = outcome === USER_VERIFICATION_OUTCOME.passes;
		const existing = held.get(page);
		if (existing !== undefined) {
			await existing.cdp.send("WebAuthn.setUserVerified", { authenticatorId: existing.authenticatorId, isUserVerified });
			return existing.authenticatorId;
		}
		const cdp = await page.context().newCDPSession(page);
		await cdp.send("WebAuthn.enable", { enableUI: false });
		const options = { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified, automaticPresenceSimulation: true } as const;
		const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options });
		held.set(page, { cdp, authenticatorId });
		return authenticatorId;
	});
