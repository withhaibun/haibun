/** An event's secret values, obscured wherever the event states them. */
import { describe, expect, it } from "vitest";
import { EVENT_KIND, EVENT_TYPE, HttpTraceArtifact, LIFECYCLE_STAGE, type THaibunEvent } from "../../domains/protocol.js";
import { OBSCURED_VALUE, textsOfSecret } from "../domains/secrets.js";
import { obscuredEvent, obscuredNode, obscuredText } from "./obscured.js";
import { onOneLine, quotedTerm } from "../domains/quoted-term.js";
import { persistedDomainOf, registerDomains } from "../../domains/domains.js";
import { getDefaultWorld } from "../../test/lib.js";
import { Access, FACT_LABEL, SEQ_PATH_LABEL } from "../../domains/resources.js";
import { SEQ_PATH_FIELD } from "../../actuality/domains/seq-path.js";
import { FACT_FIELD } from "../../records/domains/facts.js";
import { STORE_READ_FIELD } from "../../actuality/domains/trace-records.js";
import { STORE_READ_LABEL } from "../../domains/record-labels.js";
import { earlDomainDefinitions, EARL_ASSERTION_EDGE, EARL_LABEL, EARL_OUTCOME, EARL_RESULT_EDGE } from "../../domains/earl.js";

const SECRET = "s3cret-value";

describe("an obscured text", () => {
	it("stays readable where a secret's JSON holds an empty text, a null and a text of one character, and holds none of its longer texts", () => {
		const json = JSON.stringify({ empty: "", none: null, flag: "e", digit: 1, key: SECRET });
		const secrets = textsOfSecret(json);
		expect(obscuredText("the feature reads page 1 of the notes", secrets)).toBe("the feature reads page 1 of the notes");
		expect(obscuredText(`signs in with ${SECRET}`, secrets)).toBe(`signs in with ${OBSCURED_VALUE}`);
		expect(obscuredText(`given my password as ${json}`, secrets)).toBe(`given my password as ${OBSCURED_VALUE}`);
	});
});

describe("an obscured event", () => {
	const NAMED = { id: "0.1.1.1", timestamp: 0, source: "haibun", level: "info" };
	const STEP = { ...NAMED, kind: EVENT_KIND.lifecycle, type: EVENT_TYPE.step, stage: LIFECYCLE_STAGE.end, stepperName: "VariablesStepper", actionName: "set" };
	const FEATURE = { ...NAMED, kind: EVENT_KIND.lifecycle, type: EVENT_TYPE.feature, stage: LIFECYCLE_STAGE.end };
	/** What each field of an event states of a step's value, by what states it: the event without the field, and the field. */
	const STATES_A_VALUE: Record<string, [Record<string, unknown>, Record<string, unknown>]> = {
		"a step's line": [STEP, { in: `given token as "${SECRET}"` }],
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
		const traced = { ...FEATURE, trace: { generated: { [`Note/${SECRET}`]: "content" } } };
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

	it("replaces a secret as a line quotes it, which holds quotes and backslashes", () => {
		const secret = 'a\\d "word"\nand \\';
		expect(obscuredText(`given token as ${quotedTerm(onOneLine(secret))}`, [secret])).toBe(`given token as "${OBSCURED_VALUE}"`);
	});
});

describe("an obscured record of actuality", () => {
	const world = getDefaultWorld();
	registerDomains(world, [earlDomainDefinitions]);
	const obscured = (node: Record<string, unknown> & { "@type": string }) =>
		obscuredNode({ accessLevel: Access.confidential, ...node }, (label) => persistedDomainOf(world.domains, label)?.topology, [SECRET, "proved"]);

	it("states a step's line and why it failed without the secret, and keeps its id and a status that a secret equals", () => {
		const step = { "@type": SEQ_PATH_LABEL, [SEQ_PATH_FIELD.id]: `${SECRET}/1`, [SEQ_PATH_FIELD.verdict]: "proved" };
		const stated = obscured({ ...step, [SEQ_PATH_FIELD.stepText]: `log "${SECRET}"`, [SEQ_PATH_FIELD.error]: `refused ${SECRET}` });
		expect(stated).toMatchObject({ ...step, [SEQ_PATH_FIELD.stepText]: `log "${OBSCURED_VALUE}"`, [SEQ_PATH_FIELD.error]: `refused ${OBSCURED_VALUE}` });
	});

	it("states a fact's value without the secret, at any depth of it", () => {
		expect(obscured({ "@type": FACT_LABEL, [FACT_FIELD.value]: { rows: [{ token: SECRET }] } })).toMatchObject({ [FACT_FIELD.value]: { rows: [{ token: OBSCURED_VALUE }] } });
	});

	it("states the results and the pointers an assertion owns without the secret, and keeps their outcome", () => {
		const pointing = (expression: string) => ({ [EARL_RESULT_EDGE.pointer]: [{ "@type": EARL_LABEL.pointer, expression }] });
		const result = { outcome: EARL_OUTCOME.passed, info: `holds ${SECRET}`, ...pointing(SECRET) };
		expect(obscured({ "@type": EARL_LABEL.assertion, [EARL_ASSERTION_EDGE.result]: result })).toMatchObject({
			[EARL_ASSERTION_EDGE.result]: { outcome: EARL_OUTCOME.passed, info: `holds ${OBSCURED_VALUE}`, ...pointing(OBSCURED_VALUE) },
		});
	});

	it("keeps the store key a feature's trace states, which a later run compares", () => {
		expect(obscured({ "@type": STORE_READ_LABEL, [STORE_READ_FIELD.key]: `Note/${SECRET}` })).toMatchObject({ [STORE_READ_FIELD.key]: `Note/${SECRET}` });
	});
});
