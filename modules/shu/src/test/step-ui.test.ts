import { describe, expect, it } from "vitest";
import type { TKirejiStep } from "@haibun/core/kireji/derivations/withAction.js";
import WebPlaywright from "@haibun/web-playwright";
import { SHU_TARGETS } from "../domains/concern-targets.js";
import { createStepUI } from "./step-ui.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

const ISSUE_CREDENTIAL = stepMethodName("CredentialsStepper", "issueCredential");

/** The control that takes the call numbered `at` out of the bar's history. */
const dismissOf = (at: number): string => SHU_TARGETS["step-dismiss"](`issue-credential-${at}`);

/** The target or field each step of `steps` names, or the step's text. */
const named = (steps: readonly TKirejiStep[]): unknown[] =>
	steps.map((step) => {
		if (typeof step === "string") return step;
		const args: Record<string, unknown> = step().args;
		return args.target ?? args.field ?? args.key ?? args.text;
	});
const claimsInput = (input: string): string => SHU_TARGETS["step-input"](`issue-credential-0-credential-claims-${input}`);
const typeInput = SHU_TARGETS["step-input"]("issue-credential-0-credential-type");
const ADD_ROW = SHU_TARGETS["step-row"]("issue-credential-0-credential-claims");

describe("passesStepForm", () => {
	it("adds a list's rows with its add control, as a person does, before entering a later row's fields", () => {
		const { passesStepForm } = createStepUI(new WebPlaywright());
		const steps = named(passesStepForm(ISSUE_CREDENTIAL, { credential: { "claims-0-name": "a", "claims-0-value": "1", "claims-2-name": "c" } }));
		expect(steps.slice(steps.lastIndexOf(claimsInput("0-value")) + 1, steps.indexOf(claimsInput("2-name")))).toEqual([ADD_ROW, ADD_ROW]);
	});
	it("adds no row for a form whose entries are in the row it shows", () => {
		const { passesStepForm } = createStepUI(new WebPlaywright());
		expect(named(passesStepForm(ISSUE_CREDENTIAL, { credential: { "claims-0-name": "a" } }))).not.toContain(ADD_ROW);
	});
	it("adds a relation to a record's data and picks the record it reaches, by its type first where the relation reaches several", () => {
		const { passesStepForm } = createStepUI(new WebPlaywright());
		const steps = named(passesStepForm(ISSUE_CREDENTIAL, {}, { related: { credential: { used: { type: "Email", title: "The agenda" }, cites: { title: "The notes" } } } }));
		const offer = SHU_TARGETS["step-relation"]("issue-credential-0-credential");
		const input = (name: string): string => SHU_TARGETS["step-input"](`issue-credential-0-credential-${name}`);
		const entered = [offer, input("used-0-persistedAs"), input("used-0-id"), offer, input("cites-0")];
		expect(steps.filter((target, at) => entered.includes(String(target)) && steps[at - 1] !== target)).toEqual(entered);
	});
	it("enters a list of texts as the lines a person types, one item a line", () => {
		const { passesStepForm } = createStepUI(new WebPlaywright());
		const steps = named(passesStepForm(ISSUE_CREDENTIAL, { credential: { type: ["A", "B"] } }));
		expect(steps.slice(steps.lastIndexOf(typeInput), steps.lastIndexOf(typeInput) + 3)).toEqual([typeInput, '"Enter"', '"B"']);
	});
});

describe("dismissStepCall", () => {
	it("takes the newest call out of the history, whose number the next call takes", () => {
		const { passesStepForm, dismissStepCall } = createStepUI(new WebPlaywright());
		passesStepForm(ISSUE_CREDENTIAL);
		passesStepForm(ISSUE_CREDENTIAL);
		expect(named(dismissStepCall(ISSUE_CREDENTIAL))).toContain(dismissOf(1));
		expect(named(passesStepForm(ISSUE_CREDENTIAL))).toContain(SHU_TARGETS["step-run"]("issue-credential-1"));
	});
	it("refuses a step the feature hasn't called from a form", () => {
		expect(() => createStepUI(new WebPlaywright()).dismissStepCall(ISSUE_CREDENTIAL)).toThrow(ISSUE_CREDENTIAL);
	});
});
