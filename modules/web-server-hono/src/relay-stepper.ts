/**
 * Recording relays, which a feature's config places before the ports its instances serve, so the feature reads what crossed between
 * them from outside the instances. A relay is the origin an instance serves, as the instance's config states it, and forwards each
 * request to the instance's port unchanged. The config states the relays in `RELAYS`, each starts as a feature starts and closes as
 * it ends, and the exchanges every relay holds are the members of `relayed exchanges`, which a quantifier ranges over, so a statement
 * that a value didn't cross reads every exchange that crossed.
 */
import { AStepper, type IHasCycles, type IHasOptions, type IStepperCycles } from "@haibun/core/lib/astepper.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { constructorName, getStepperOption } from "@haibun/core/lib/domains/util.js";
import { statedPort, WEB_SERVER_STEPPER } from "./domains/web-server.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { parsedRelays, RELAYED_EXCHANGES, RelayedExchangeSchema, RELAYS_FORMAT, resolveRelays, type TRelayed, type TRelayedExchange } from "./domains/relay.js";
import { relayInFrontOf, type TRecordingRelay } from "./root.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";

/** The option that states the relays. */
const RELAYS = "RELAYS";

export default class RecordingRelayStepper extends AStepper implements IHasCycles, IHasOptions {
	description = "Recording relays before the ports a feature's instances serve, whose exchanges a feature reads from outside the instances";

	options = { [RELAYS]: { desc: `The relays a feature starts, as ${RELAYS_FORMAT}`, parse: parsedRelays } };

	/** The relays the config states. */
	private stated: TRelayed[] = [];
	/** The relays this feature started. */
	private relays: TRecordingRelay[] = [];

	async setWorld(world: TWorld, steppers: AStepper[]): Promise<void> {
		await super.setWorld(world, steppers);
		const text = getStepperOption(this, RELAYS, world.moduleOptions);
		if (typeof text !== "string") throw new Error(`${this.constructor.name} relays the ports ${RELAYS} states, which the config omits. State it as ${RELAYS_FORMAT}`);
		const parsed = parsedRelays(text);
		if ("parseError" in parsed) throw new Error(`${this.constructor.name}: ${parsed.parseError}`);
		// A relay's `self` port is the web server's own, so it resolves only where the web server's stepper is loaded.
		const selfPort = steppers.some((stepper) => constructorName(stepper) === WEB_SERVER_STEPPER) ? statedPort(world.moduleOptions) : undefined;
		this.stated = resolveRelays(parsed.result, selfPort);
	}

	/** The exchanges every relay held, in the order the relays held them. */
	private exchanges(): TRelayedExchange[] {
		return this.relays.flatMap((relay) => relay.exchanges).sort((a, b) => a.at - b.at);
	}

	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({
					selectors: [RELAYED_EXCHANGES],
					schema: RelayedExchangeSchema,
					description: "The exchanges the recording relays held, each a request and its response with every header and body as text",
					members: { read: (_world, endedBy) => Promise.resolve(this.exchanges().filter(({ at }) => at <= endedBy)) },
				}),
			],
		}),
		startFeature: async () => {
			this.relays = await Promise.all(this.stated.map(({ port, target }) => relayInFrontOf(port, target)));
		},
		endFeature: async () => {
			const started = this.relays;
			this.relays = [];
			await Promise.all(started.map((relay) => relay.close()));
		},
	};

	/** A relay starts from the config, and its exchanges are read as the members of `relayed exchanges`, so the stepper's steps are empty. */
	steps = declareSteps({});
}
