/** An event's secret values, obscured wherever the event states them. */
import { describe, expect, it } from "vitest";
import { EVENT_KIND, EVENT_TYPE, HttpTraceArtifact, LIFECYCLE_STAGE, type THaibunEvent } from "../../domains/protocol.js";
import { OBSCURED_VALUE } from "../domains/secrets.js";
import { obscuredEvent, obscuredText } from "./obscured.js";

const SECRET = "s3cret-value";

describe("an obscured event", () => {
	it("obscures a secret in a step's line and its error, as a call's stated values are in its line", () => {
		const event = {
			id: "0.1.1.1",
			timestamp: 0,
			source: "haibun",
			level: "info",
			kind: EVENT_KIND.lifecycle,
			type: EVENT_TYPE.step,
			stage: LIFECYCLE_STAGE.end,
			in: `set token to "${SECRET}"`,
			error: `refused "${SECRET}"`,
		} as THaibunEvent;
		const obscured = JSON.stringify(obscuredEvent(event, [SECRET]));
		expect(obscured).not.toContain(SECRET);
		expect(obscured).toContain(OBSCURED_VALUE);
	});

	it("obscures a secret in what an artifact holds, in each form a page sends it, and keeps the artifact's address", () => {
		const secret = 'p@ss "word"&é';
		const form = new URLSearchParams({ password: secret }).toString();
		const trace = { requestingPage: `https://example.invalid/?p=${encodeURIComponent(secret)}`, headers: { "x-key": secret }, postData: `${form} ${JSON.stringify({ secret })}` };
		const event: THaibunEvent = HttpTraceArtifact.parse({ id: "http-trace-1", timestamp: 0, kind: EVENT_KIND.artifact, artifactType: "http-trace", httpEvent: "request", trace });
		expect(obscuredEvent(event, [secret])).toEqual({
			...event,
			trace: {
				requestingPage: `https://example.invalid/?p=${OBSCURED_VALUE}`,
				headers: { "x-key": OBSCURED_VALUE },
				postData: `password=${OBSCURED_VALUE} {"secret":"${OBSCURED_VALUE}"}`,
			},
		});
		const file = { ...event, artifactType: "file", mimetype: "text/plain", path: `/artifacts/${SECRET}.txt` } as THaibunEvent;
		expect(obscuredEvent(file, [SECRET])).toHaveProperty("path", `/artifacts/${SECRET}.txt`);
	});

	it("replaces a longer secret before a shorter one so a full address obscures once", () => {
		const host = "example.invalid";
		const origin = `https://${host}`;
		const address = `${origin}/apps/app_api`;
		expect(obscuredText(`get ${address} on ${host}`, [host, address, origin])).toBe(`get ${OBSCURED_VALUE} on ${OBSCURED_VALUE}`);
	});
});
