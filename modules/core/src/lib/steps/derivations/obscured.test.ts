/** An event's secret values, obscured wherever the event states them. */
import { describe, expect, it } from "vitest";
import { EVENT_KIND, EVENT_TYPE, HttpTraceArtifact, LIFECYCLE_STAGE, type THaibunEvent } from "../../domains/protocol.js";
import { OBSCURED_VALUE } from "../domains/secrets.js";
import { obscuredEvent, obscuredText } from "./obscured.js";

const SECRET = "s3cret-value";

describe("an obscured event", () => {
	const NAMED = { id: "0.1.1.1", timestamp: 0, source: "haibun", level: "info" };
	const STEP = { ...NAMED, kind: EVENT_KIND.lifecycle, type: EVENT_TYPE.step, stage: LIFECYCLE_STAGE.end, stepperName: "VariablesStepper", actionName: "set" };
	const FEATURE = { ...NAMED, kind: EVENT_KIND.lifecycle, type: EVENT_TYPE.feature, stage: LIFECYCLE_STAGE.end };
	/** What each field of an event states of a step's value, by what states it: the event without the field, and the field. */
	const STATES_A_VALUE: Record<string, [Record<string, unknown>, Record<string, unknown>]> = {
		"a step's line": [STEP, { in: `set token to "${SECRET}"` }],
		"the values a step's line states": [STEP, { stepValuesMap: { value: { term: SECRET, domain: "string", origin: "quoted" } } }],
		"a step's products": [STEP, { products: { rows: [{ token: SECRET, at: new URL(`https://example.invalid/?p=${SECRET}`) }] } }],
		"a step's error": [STEP, { error: `refused "${SECRET}"` }],
		"the line a feature stopped at": [FEATURE, { untested: { line: `ask with "${SECRET}"`, why: `no response for ${SECRET}` } }],
		"a log's message and attributes": [
			{ ...NAMED, kind: EVENT_KIND.log },
			{ message: `connects with ${SECRET}`, attributes: { with: SECRET } },
		],
		"a blip's attributes": [{ ...NAMED, kind: "blip", name: "haibun.http.request" }, { attributes: { url: `https://example.invalid/?p=${SECRET}` } }],
		"a control's arguments": [{ ...NAMED, kind: "control", signal: "retry" }, { args: { value: SECRET } }],
		"a field a later kind of artifact adds": [{ ...NAMED, kind: EVENT_KIND.artifact, artifactType: "file", mimetype: "text/plain", path: "/a.txt" }, { added: SECRET }],
		"a field added to a step": [STEP, { added: [SECRET] }],
	};

	it.each(Object.entries(STATES_A_VALUE))("obscures a secret in %s, and keeps every other field", (_, [event, stated]) => {
		const obscured = obscuredEvent({ ...event, ...stated } as unknown as THaibunEvent, [SECRET]);
		expect(JSON.parse(JSON.stringify(obscured))).toEqual({ ...event, ...JSON.parse(JSON.stringify(stated).replaceAll(SECRET, OBSCURED_VALUE)) });
	});

	it("keeps what names an event, what ran it, and the store keys a feature's trace states, which a program compares", () => {
		const named = { ...STEP, id: SECRET, stepperName: SECRET, actionName: SECRET, featurePath: `/features/${SECRET}.feature.ts` };
		const traced = { ...FEATURE, trace: { generated: [`Note/${SECRET}`] } };
		for (const event of [named, traced]) expect(obscuredEvent(event as unknown as THaibunEvent, [SECRET])).toEqual(event);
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
