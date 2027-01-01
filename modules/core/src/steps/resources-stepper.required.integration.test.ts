/**
 * A planned feature (a run given --once) whose prose requires a task that isn't completed stops untested at that line, with each such task
 * as its cause, the field a service that doesn't respond states as well. A feature a person runs directly runs on demand.
 */
import { MADE_HERE } from "../lib/domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { getTestWorldWithOptions, testWithWorld } from "../lib/test/lib.js";
import { FEATURE_HEADING } from "../lib/domains/feature-headings.js";
import { STATUS } from "../lib/domains/protocol.js";
import { Access, LinkRelations, PersistedVertexSchema } from "../lib/domains/resources.js";
import { declareDomain } from "../lib/domains/declared-at.js";
import { AStepper, declareSteps, type IHasCycles } from "../lib/steps/domains/stepper.js";
import { CAUSE } from "../lib/actuality/domains/feature-trace.js";
import Haibun from "./haibun-stepper.js";
import ResourcesStepper from "./resources-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import { ACTION_STATUS } from "../lib/domains/action-status.js";

const TASK = "Task";
const PATH = "/features/bake.feature";

class Tasks extends AStepper implements IHasCycles {
	description = "Declares a task type";
	steps = declareSteps({});
	cycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({
					selectors: ["task"],
					schema: PersistedVertexSchema.extend({ id: z.string(), name: z.string(), actionStatus: z.string(), generatedAtTime: z.string() }),
					description: "A task.",
					topology: {
						persistedAs: TASK,
						identity: MADE_HERE,
						id: "id",
						accessLevel: [Access.confidential, Access.unrestricted],
						properties: {
							id: LinkRelations.IDENTIFIER.rel,
							name: LinkRelations.NAME.rel,
							actionStatus: LinkRelations.ACTION_STATUS.rel,
							generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
						},
						edges: { [LinkRelations.REQUIRES.rel]: { rel: LinkRelations.REQUIRES.rel, range: TASK, reference: true } },
					},
				}),
			],
		}),
	};
}

const REQUIRES_OVEN = `It bakes once [the oven:${LinkRelations.REQUIRES.rel}](#${TASK}:oven) is hot.`;
const lines = (...prose: string[]) => [{ path: PATH, content: [`${FEATURE_HEADING.feature}: Bake`, ...prose, 'given baked as "yes"'].join("\n") }];

/** Runs the feature's lines, planned where `planned` holds, as a run given --once plans a feature whose source changed. */
async function run(planned: boolean, ...prose: string[]) {
	const world = getTestWorldWithOptions();
	if (planned) world.runtime.featureCauses = { [PATH]: { kind: CAUSE.untraced, age: 0 } };
	return await testWithWorld(world, lines(...prose), [Haibun, VariablesStepper, ResourcesStepper, Tasks]);
}

describe("a planned feature whose prose requires a task", () => {
	it("stops untested at the line that requires a task the store doesn't hold, before its later lines", async () => {
		const { featureResults, actuality } = await run(true, REQUIRES_OVEN);
		expect(featureResults.map(({ untested }) => untested)).toEqual([{ line: REQUIRES_OVEN, why: `it requires ${TASK}:oven, which the store doesn't hold as a task` }]);
		expect(actuality.features.map(({ status }) => status)).toEqual([STATUS.untested]);
	});

	it("stops untested where the task isn't completed, and runs where it is", async () => {
		const open = await run(true, `- [ ] <a id="${TASK}:oven"></a> **Heat the oven**`, REQUIRES_OVEN);
		expect(open.featureResults.map(({ untested }) => untested?.why)).toEqual([`it requires ${TASK}:oven, whose actionStatus is ${ACTION_STATUS.potential}`]);
		const done = await run(true, `- [x] <a id="${TASK}:oven"></a> **Heat the oven**`, REQUIRES_OVEN);
		expect(done.featureResults.map(({ ok, untested }) => ({ ok, untested }))).toEqual([{ ok: true, untested: undefined }]);
	});

	it("runs on demand where a person runs it directly", async () => {
		const { featureResults } = await run(false, REQUIRES_OVEN);
		expect(featureResults.map(({ ok, untested }) => ({ ok, untested }))).toEqual([{ ok: true, untested: undefined }]);
	});
});
