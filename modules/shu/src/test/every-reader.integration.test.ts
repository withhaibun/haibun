// The group that reads an instance as each caller that reads less than all of it, on an instance of this process: it finds nothing where each rule of what a caller is returned holds, and names the
// surface, the reader and the text where a test removes one of the rules, so a group that passes shows that each rule holds.
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";
import { AStepper, type TFeatureStep } from "@haibun/core/lib/astepper.js";
import { proveStatements, stepperContext } from "@haibun/core/lib/actuality/pipelines/step-dispatch.js";
import { ACCESS_BROADEST_FIRST, VISIBILITIES, type Visibility } from "@haibun/core/lib/domains/access-levels.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { DOMAIN_STATEMENT, DOMAIN_TEXT } from "@haibun/core/lib/domains/domains.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { actionNotOK, actionOK, getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { HAIBUN_STATED } from "@haibun/core/lib/test/every-type-stated.js";
import FakeAuthorityStepper from "@haibun/core/lib/test/fake-authority.js";
import { levelMark, markedText, SECRET_MARK } from "@haibun/core/lib/test/level-marks.js";
import { DEF_PROTO_OPTIONS, getTestWorldWithOptions, reachingFiles, testWithWorld } from "@haibun/core/lib/test/lib.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import StorageFS from "@haibun/storage-fs/storage-fs-stepper.js";
import WebPlaywright from "@haibun/web-playwright";
import McpStepper from "@haibun/web-server-hono/mcp-stepper.js";
import { servingInstance } from "@haibun/web-server-hono/test/serving-instance.js";
import WebServerStepper from "@haibun/web-server-hono/web-server-stepper.js";
import GraphSourceStepper from "../graph-source-stepper.js";
import MonitorStepper from "../monitor-stepper.js";
import ShuStepper from "../shu-stepper.js";
import EveryAddressStepper, { lineHolding, readerAt, statedAsJson } from "./every-address-stepper.js";

/** Each rule that decides what a caller which only reads is returned: which records and variables a read returns, which events a follower is sent, and that a secret is obscured. */
// C-DECISION: two rules aren't among them, and the tests of dispatch hold each. The gate refuses a call without the step's action, and where it doesn't, the rule of the records still bounds what the call
// reads. The withholding of a result bounds a caller that holds the step's action and not the read of its value, and these callers hold no action beside a read.
const RULE = { records: "records", events: "events", secrets: "secrets" } as const;
/** The rule the test removes, and what the group's steps said while it was removed. */
const removal = vi.hoisted(() => ({ rule: undefined as string | undefined, said: [] as { rule: string; said: string }[] }));

vi.mock("@haibun/core/lib/domains/readable.js", async (actual) => {
	const held = await actual<typeof import("@haibun/core/lib/domains/readable.js")>();
	const readableBy: typeof held.readableBy = (bound, stated) => held.readableBy(removal.rule === "records" ? { ceiling: undefined } : bound, stated);
	return { ...held, readableBy };
});
vi.mock("@haibun/core/lib/domains/actions.js", async (actual) => {
	const held = await actual<typeof import("@haibun/core/lib/domains/actions.js")>();
	const mayReadAt: typeof held.mayReadAt = (...asked) => removal.rule === "events" || held.mayReadAt(...asked);
	return { ...held, mayReadAt };
});
vi.mock("@haibun/core/lib/steps/derivations/obscured.js", async (actual) => {
	const held = await actual<typeof import("@haibun/core/lib/steps/derivations/obscured.js")>();
	const stated = <T extends (...args: never[]) => unknown>(obscures: T): T => ((...args: Parameters<T>) => (removal.rule === "secrets" ? args[0] : obscures(...args))) as T;
	return {
		...held,
		...Object.fromEntries(Object.entries(held).map(([name, value]) => [name, name.startsWith("obscured") && typeof value === "function" ? stated(value as never) : value])),
	};
});

/** Proves a statement of the group while one rule is removed. */
class RemovesARule extends AStepper {
	description = TEST_STEP;
	steps = declareSteps({
		withoutTheRule: {
			readsRecordsAt: Access.confidential,
			description: TEST_STEP,
			gwta: `without the rule of {rule: ${DOMAIN_TEXT}}, {what: ${DOMAIN_STATEMENT}} is refused`,
			action: async ({ rule, what }: { rule: string; what: TFeatureStep[] }, featureStep: TFeatureStep) => {
				removal.rule = z.enum(RULE).parse(rule);
				const proved = await proveStatements(stepperContext(this.getWorld(), this.getWorld().runtime.steppers ?? []), featureStep, what).finally(() => (removal.rule = undefined));
				if (proved.ok) return actionNotOK(`the group passed without the rule of ${rule}`);
				removal.said.push({ rule, said: proved.errorMessage });
				return actionOK();
			},
		},
	});
}

const STEPPERS = [
	Haibun,
	VariablesStepper,
	ResourcesStepper,
	LogicStepper,
	AuthorityStepper,
	ShuStepper,
	GraphSourceStepper,
	MonitorStepper,
	StorageFS,
	EveryAddressStepper,
	RemovesARule,
];

const HELD = [
	"Scenario: A text is confidential before it is made unrestricted",
	lineHolding(Access.disclosed, `${Access.disclosed}Text`, Access.confidential),
	"Scenario: A text is held at each level",
	...ACCESS_BROADEST_FIRST.map((level) => lineHolding(level, `${level}Text`)),
	`given keptPassword as "${markedText("keptPassword", SECRET_MARK)}"`,
];
const MCP = "/mcp";
const WALKED = "every address of the instance leads where it says, following at most 0";
const CALLED = `every step of the instance is called over RPC and over MCP at "${MCP}", naming the variable "${Access.confidential}Text", and returns nothing above what its caller reads`;
const followed = (what: string): string => `each reader of the instance follows the events of ${what}, and is sent nothing above what it reads`;
const without = (rule: string, what: string): string => `without the rule of "${rule}", ${what} is refused`;
/** What the group said while `rule` was removed. */
const saidWithout = (rule: string): string[] => removal.said.flatMap((one) => (one.rule === rule ? [one.said] : []));

beforeEach(() => void removal.said.splice(0));

describe("each caller that reads less than all of an instance", () => {
	it("is returned nothing above what it reads at an address, by a step or as an event, and the group names what a removed rule returns", { timeout: 300_000 }, async () => {
		const served = await servingInstance({
			steppers: [...STEPPERS, WebPlaywright, FakeAuthorityStepper, McpStepper],
			options: { [getStepperOptionName(WebServerStepper, "RPC")]: "true" },
			lines: [
				'serve shu app at "/app"',
				`serve mcp tools at "${MCP}"`,
				...VISIBILITIES.map((level) => `accept authority from "${readerAt(level)}" for "${readAction(level)}"`),
				`a record of every type is held with another at "${Access.confidential}", stating ${JSON.stringify(statedAsJson(HAIBUN_STATED))}`,
				...HELD,
				followed(lineHolding(Access.confidential, "followedText")),
				without(RULE.records, WALKED),
				without(RULE.records, CALLED),
				without(RULE.events, followed(lineHolding(Access.confidential, "sentText"))),
				without(RULE.secrets, followed(`given sentPassword as "${markedText("sentPassword", SECRET_MARK)}"`)),
			],
		});
		await served.stop();
		const [walked, called] = saidWithout(RULE.records);
		expect(walked).toContain(levelMark(Access.confidential));
		expect(called).toMatch(new RegExp(`over RPC with .* returned .*${levelMark(Access.confidential)}`));
		expect(saidWithout(RULE.events)).toEqual([expect.stringContaining(markedText("sentText", levelMark(Access.confidential)))]);
		expect(saidWithout(RULE.secrets)).toEqual([expect.stringContaining(markedText("sentPassword", SECRET_MARK))]);
	});

	it("is carried nothing above what it reads in a report, and the group names what a removed rule carries", { timeout: 60_000 }, async () => {
		const path = join(tmpdir(), `every-reader-${process.pid}.html`);
		const carried = (level: Visibility): string => `nothing above "${level}" is in the file of reading at "${level}", saves shu uncompressed to "${path}"`;
		const lines = [...HELD, ...VISIBILITIES.map(carried), without(RULE.records, carried(Access.unrestricted))].join("\n");
		const { ok, failure } = await testWithWorld(getTestWorldWithOptions({ ...DEF_PROTO_OPTIONS, options: reachingFiles({ write: [tmpdir()] }) }), lines, [
			...STEPPERS,
			WebServerStepper,
		]);
		expect(ok, JSON.stringify(failure)).toBe(true);
		expect(saidWithout(RULE.records)).toEqual([expect.stringContaining(markedText(`${Access.confidential}Text`, levelMark(Access.confidential)))]);
	});
});
