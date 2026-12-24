import { Timer } from "./protocol.js";

/** The key of an actuality this process starts on its own. */
const STARTED_KEY = String(Timer.START_TIME);

export type TTag = {
	key: string;
	/**
	 * Stable non-negative integer identifying the haibun instance. Prepended
	 * to every feature-step seqPath so observations from different hosts
	 * cannot collide. Single-host deployments use DEFAULT_HOST_ID (0).
	 */
	hostId: number;
	featureNum: number;
	featureName?: string;
	params: unknown;
	trace: boolean;
};

/** The tag of actuality outside a feature, on the host `hostId`. Its `key` names what the actuality captures and records: the key the actuality's supervisor
 *  gave, or the time this process started. */
export const actualityTag = (hostId: number, key: string = STARTED_KEY): TTag => ({ key, hostId, featureNum: 0, params: {}, trace: false });
