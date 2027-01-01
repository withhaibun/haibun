import { describe, expect, it } from "vitest";
import { AStepper, declareSteps } from "../steps/domains/stepper.js";
import { OK } from "./protocol.js";
import { REFUSAL_CAUSE } from "./refusal-terms.js";
import { GRANT_MODIFIERS, MODIFIER, MODIFIER_USE, withModifiers } from "./modifiers.js";
import { REASON_MAX_LENGTH } from "./value-schemas.js";
import { failWithDefaults, passWithDefaults } from "../test/lib.js";
import Haibun from "../../steps/haibun-stepper.js";
import VariablesStepper from "../../steps/variables-stepper.js";
import { Access } from "./access-levels.js";

/** What the probe step received on each call, which a test reads after its lines ran. */
const received: { reason: string; instance?: string }[] = [];

/** What the grant step received on each call. */
const granted: { actions: readonly string[]; expires: string }[] = [];

/** A step that ends with a required reason and an instance address a line may leave out, and records what it was called with. */
class ProbeStepper extends AStepper {
	description = "A step that records the modifiers' values it received";
	steps = declareSteps({
		probe: {
			gwta: withModifiers("probe notes", { because: MODIFIER_USE.required, at: MODIFIER_USE.optional }),
			description: "Records the reason and the instance it was called with",
			action: ({ reason, instance }) => {
				received.push({ reason, instance });
				return OK;
			},
		},
		grant: {
			gwta: withModifiers("grant notes", GRANT_MODIFIERS),
			description: "Records that it was called",
			action: ({ actions, expires }) => {
				granted.push({ actions, expires });
				return OK;
			},
		},
	});
}

const STEPPERS = [Haibun, VariablesStepper, ProbeStepper];
const INVALID_REASON = { ok: false, refused: { cause: REFUSAL_CAUSE.invalid, field: MODIFIER.because.slot } };
const EXPIRES = "2027-01-01T00:00:00Z";
const OTHER_INSTANCE = "https://other.example";
/** A value that ends a quoted reason and states the next modifier, where a line's text is read with the value written into it. */
const CLOSING = `done" at "${OTHER_INSTANCE}`;
const lastStep = (ran: Awaited<ReturnType<typeof failWithDefaults>>) => ran.featureResults[0]?.stepResults.at(-1);

describe("a modifier's value that a variable states", () => {
	it("is the variable's value, where the modifier's domain admits it", async () => {
		received.length = 0;
		const ran = await passWithDefaults(`given why as "its key was revoked"\nprobe notes because \`why\``, STEPPERS);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
		expect(received).toEqual([{ reason: "its key was revoked", instance: undefined }]);
	});

	it.each([
		["a backticked variable", "probe notes because `why`"],
		["a bare variable", "probe notes because why"],
		["a variable written into a quoted value", 'probe notes because "{why}"'],
	])("is refused by the modifier's domain before the step acts, as %s whose value the domain refuses", async (_form, line) => {
		received.length = 0;
		const ran = await failWithDefaults(`given why as "${"a".repeat(REASON_MAX_LENGTH + 1)}"\n${line}`, STEPPERS);
		expect(lastStep(ran)).toMatchObject(INVALID_REASON);
		expect(received).toEqual([]);
	});

	it.each([
		["a backticked variable", "probe notes because `why`"],
		["a variable written into a quoted value", 'probe notes because "{why}"'],
		["a variable written beside the words of a quoted value", 'probe notes because "it is {why}"'],
	])("states no other modifier, as %s whose value ends a quoted value and names one", async (_form, line) => {
		received.length = 0;
		const ran = await failWithDefaults(`given why as ${JSON.stringify(CLOSING)}\n${line}`, STEPPERS);
		expect(lastStep(ran)).toMatchObject(INVALID_REASON);
		expect(received).toEqual([]);
	});

	it("is written beside the words of a quoted value", async () => {
		received.length = 0;
		const ran = await passWithDefaults(`given why as "late"\nprobe notes because "it is {why}"`, STEPPERS);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
		expect(received).toEqual([{ reason: "it is late", instance: undefined }]);
	});

	it.each([
		["the actions a grant allows", MODIFIER.allowing.slot, "[]", EXPIRES],
		["a grant's expiry", MODIFIER.until.slot, `Read:${Access.unrestricted}`, "2027-01-01"],
	])("is refused by the modifier's domain before the step acts, for %s", async (_modifier, field, actions, expires) => {
		granted.length = 0;
		const ran = await failWithDefaults(`given actions as ${JSON.stringify(actions)}\ngiven expires as "${expires}"\ngrant notes allowing \`actions\` until \`expires\``, STEPPERS);
		expect(lastStep(ran)).toMatchObject({ ok: false, refused: { cause: REFUSAL_CAUSE.invalid, field } });
		expect(granted).toEqual([]);
	});

	it("is each variable's value, for the actions a grant allows and its expiry", async () => {
		granted.length = 0;
		const ran = await passWithDefaults(
			`given actions as "Read:${Access.unrestricted}, Note:create"\ngiven expires as "${EXPIRES}"\ngrant notes allowing \`actions\` until \`expires\``,
			STEPPERS,
		);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
		expect(granted).toEqual([{ actions: [`Read:${Access.unrestricted}`, "Note:create"], expires: EXPIRES }]);
	});
});
