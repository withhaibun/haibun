/**
 * An event with each secret value it states replaced by the obscured value. The events hub obscures an event once, so
 * every subscriber and every sink receives it obscured.
 */
import { EVENT_KIND, type THaibunEvent } from "../../domains/protocol.js";
import { OBSCURED_VALUE } from "../domains/secrets.js";

/** The texts a secret value is written as: itself, as a form's body and an address encode it, and as JSON escapes it. */
function writtenForms(secret: string): string[] {
	// A lone surrogate has no encoding, so it is encoded as the replacement character, as a form's body encodes it.
	const encoded = encodeURIComponent(secret.toWellFormed());
	return [secret, encoded, new URLSearchParams([["", secret]]).toString().slice(1), JSON.stringify(secret).slice(1, -1)];
}

/** A text with each secret value it holds replaced by the obscured value, in every form a secret is written as, longest first so a full
 *  address obscures before its host. An empty value doesn't name a secret. */
export const obscuredText = (text: string, secrets: readonly string[]): string =>
	[...new Set(secrets.filter((secret) => secret !== "").flatMap(writtenForms))]
		.sort((left, right) => right.length - left.length)
		.reduce((obscured, secret) => obscured.replaceAll(secret, OBSCURED_VALUE), text);

/** A value with every text it holds obscured, at any depth of its lists and objects. */
function obscuredValue(value: unknown, secrets: readonly string[]): unknown {
	if (typeof value === "string") return obscuredText(value, secrets);
	if (Array.isArray(value)) return value.map((item) => obscuredValue(item, secrets));
	if (typeof value === "object" && value !== null) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, obscuredValue(item, secrets)]));
	return value;
}

/** The fields of an artifact event that identify the artifact and address its file. Every other field states what the artifact holds. */
// C-DECISION: an artifact's address isn't obscured, since a link to an obscured address doesn't open its file. A field added to an artifact is
// obscured unless it is named here.
const ARTIFACT_ADDRESS: readonly string[] = ["id", "level", "accessLevel", "kind", "artifactType", "mimetype", "path", "featureRelativePath"];

/** An event with each secret value obscured in a log's message and its attributes, in a lifecycle event's line and error, since a step's
 *  line holds the values a call stated, and in what an artifact holds, such as the body of a request a page sent. An event of another kind
 *  is returned unchanged, as is every event while actuality doesn't hold a secret. */
export function obscuredEvent(event: THaibunEvent, secrets: readonly string[]): THaibunEvent {
	if (secrets.length === 0) return event;
	if (event.kind === EVENT_KIND.lifecycle) {
		const { error } = event;
		return {
			...event,
			...("in" in event && typeof event.in === "string" ? { in: obscuredText(event.in, secrets) } : {}),
			...(error === undefined ? {} : { error: obscuredText(error, secrets) }),
		} as THaibunEvent;
	}
	if (event.kind === EVENT_KIND.artifact)
		return Object.fromEntries(Object.entries(event).map(([field, value]) => [field, ARTIFACT_ADDRESS.includes(field) ? value : obscuredValue(value, secrets)])) as THaibunEvent;
	if (event.kind !== EVENT_KIND.log) return event;
	const { attributes } = event;
	return { ...event, message: obscuredText(event.message, secrets), ...(attributes === undefined ? {} : { attributes: obscuredValue(attributes, secrets) as typeof attributes }) };
}
