/**
 * The `/rpc` family an extension attaches a browser through: `relay.attach` is a streamed call held open for the length
 * of the attachment, which carries each command for the extension as a message of its stream, and `relay.send` carries
 * the extension's results and its tabs' events back. Both require the action a delegation names to attach a browser, and
 * only the key that attached the browser sends for it.
 */
import { streamContext } from "@haibun/core/lib/step-stream-context.js";
import { inCall } from "@haibun/core/lib/domains/capability-context.js";
import type { TRpcMethod } from "@haibun/core/lib/transport/ports.js";
import type { TAction } from "@haibun/core/lib/domains/actions.js";
import type { BrowserRelay } from "./cdp-relay.js";
import { RELAY_ATTACHED, RelayBatchSchema, type TRelayCall, type TRelayMessage } from "./relay-wire.js";

export function relayMethods(relay: BrowserRelay, attachAction: TAction): Record<TRelayCall, TRpcMethod> {
	return {
		attach: {
			action: attachAction,
			handle: async () => {
				const stream = streamContext.getStore();
				if (!stream) throw new Error("relay.attach must be called as a streamed call, because the relay sends its commands to the extension over the open stream");
				await relay.attach(
					(message: TRelayMessage) => stream.emit({ message }),
					stream.signal,
					() => stream.emit({ message: { method: RELAY_ATTACHED } }),
					inCall()?.principal,
				);
				return { detached: true };
			},
		},
		send: {
			action: attachAction,
			handle: (params) => {
				const { messages } = RelayBatchSchema.parse(params);
				relay.receive(messages, inCall()?.principal);
				return Promise.resolve({ received: messages.length });
			},
		},
	};
}
