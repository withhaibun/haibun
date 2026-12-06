/** The refusals a test reads from a call: its cause and its remedy, as `carriedRefusal` reads them from what the call throws. */
import { carriedRefusal } from "../transport/domains/rpc-wire.js";

/** The refusal a call throws, as its cause and its remedy. A call that returns fails the test. */
export function refusalOf(call: () => unknown): ReturnType<typeof carriedRefusal> {
	try {
		call();
	} catch (err) {
		return carriedRefusal(err);
	}
	throw new Error("the call returned where it is refused");
}

/** The refusal a call's promise rejects with, as its cause and its remedy. A promise that resolves fails the test. */
export async function rejectionOf(call: () => Promise<unknown>): Promise<ReturnType<typeof carriedRefusal>> {
	try {
		await call();
	} catch (err) {
		return carriedRefusal(err);
	}
	throw new Error("the call resolved where it is refused");
}
