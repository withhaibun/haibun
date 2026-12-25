/**
 * A step's line as the one renderer states it. Every step core and web-playwright register renders, from a literal term
 * for each parameter, a line the resolver parses back to that step with those terms, so the record of a call a transport
 * carries is a line that runs.
 */
import { beforeAll, describe, it, expect } from "vitest";
import { Resolver } from "@haibun/core/phases/Resolver.js";
import { createSteppers } from "@haibun/core/lib/domains/util.js";
import { literalTerm, namedInterpolation, renderStepLine } from "@haibun/core/lib/namedVars.js";
import { DOMAIN_JSON, DOMAIN_NUMBER, DOMAIN_STATEMENT, domainParts, takesOneStatement } from "@haibun/core/lib/domains/domains.js";
import { LIST_CONNECTIVES } from "@haibun/core/lib/steps/domains/connectives.js";
import { declaredDomains, type AStepper } from "@haibun/core/lib/astepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { DOMAIN_DOMAIN_GOAL } from "@haibun/logic/domains/logic.js";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import BlipsStepper from "@haibun/core/steps/blips-stepper.js";
import UrakataStepper from "@haibun/core/steps/urakata-stepper.js";
import WebPlaywright from "./web-playwright-stepper.js";

const steppers = createSteppers([Haibun, VariablesStepper, LogicStepper, ResourcesStepper, AuthorityStepper, WayfareStepper, BlipsStepper, UrakataStepper, WebPlaywright]);
const resolver = new Resolver(steppers, []);

/** A step's parameters, by name, with the domain each takes. */
const paramsOf = (gwta: string): Array<[string, string | undefined]> =>
	Object.entries(namedInterpolation(gwta.replace(/\([^)]*\)\?/g, "")).stepValuesMap ?? {}).map(([name, value]) => [name, value.domain]);

/** The line of a step that doesn't take a parameter, which a statement parameter is given. */
const STATEMENT = "page has settled";

/** The first value of each domain that lists its values and refuses a term outside them, so a line that writes text there falls to another step. */
const firstValues = new Map(
	(steppers as AStepper[]).flatMap((stepper) =>
		declaredDomains(stepper).flatMap(({ selectors, values, refuses }) =>
			refuses === undefined || values?.[0] === undefined ? [] : selectors.map((selector) => [selector, values[0]] as const),
		),
	),
);

/** A literal term for a parameter of `domain`: a number or a composite where the domain takes one, a statement line, a
 *  registered domain's key for a domain goal, the first value of a domain that refuses others, else text. */
const termFor = (name: string, domain: string | undefined): string => {
	if (domain && domainParts(domain).includes(DOMAIN_NUMBER)) return literalTerm(7, domain);
	if (domain === DOMAIN_JSON) return literalTerm({ [name]: 7 }, domain);
	if (domain !== undefined && takesOneStatement(domain)) return literalTerm(STATEMENT, domain);
	const connective = domain === undefined ? undefined : LIST_CONNECTIVES.get(domain);
	if (connective !== undefined) return literalTerm([STATEMENT, STATEMENT].join(connective.words), domain);
	if (domain === DOMAIN_DOMAIN_GOAL) return literalTerm(DOMAIN_STATEMENT, domain);
	const value = domain === undefined ? undefined : firstValues.get(domain);
	if (value !== undefined) return literalTerm(value, domain);
	return literalTerm(`a ${name}`, domain);
};

const rendered = (steppers as AStepper[]).flatMap((stepper) =>
	Object.entries(stepper.steps)
		.filter(([, step]) => typeof step.gwta === "string")
		.map(([stepName, step]) => {
			const terms = Object.fromEntries(paramsOf(step.gwta as string).map(([name, domain]) => [name, termFor(name, domain)]));
			return { stepperName: stepper.constructor.name, stepName, terms, line: renderStepLine(step.gwta as string, terms, []) };
		}),
);

describe("a step's line, as the one renderer states it", () => {
	// The logic stepper's domain goal reads the registered domains of its world, and its start checks the declarations.
	beforeAll(async () => {
		const logic = (steppers as AStepper[]).find((stepper) => stepper instanceof LogicStepper);
		await logic?.setWorld(getDefaultWorld({ HAIBUN_LOG_LEVEL: "none" }), steppers as AStepper[]);
	}, 30_000);

	it("resolves a statement a statement parameter is given", () => {
		expect(resolver.findSingleStepAction(STATEMENT).actionName).toBe("pageHasSettled");
	});

	it.each(rendered)("$stepperName.$stepName resolves back from $line", ({ stepperName, stepName, terms, line }) => {
		const action = resolver.parsedStepAction(line);
		expect(`${action.stepperName}.${action.actionName}`).toBe(`${stepperName}.${stepName}`);
		const captured = Object.fromEntries(Object.entries(action.stepValuesMap ?? {}).map(([name, value]) => [name, value.term]));
		expect(captured).toEqual(Object.fromEntries(Object.entries(terms).map(([name, term]) => [name, term.replace(/^"(.*)"$/s, "$1")])));
	});
});
