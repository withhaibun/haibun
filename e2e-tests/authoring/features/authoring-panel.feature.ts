import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { configuredServiceHost } from "@haibun/web-server-hono/domains/web-server.js";
import { views } from "@haibun/shu/waypoints/backgrounds/views.feature.ts";
import { domains } from "@haibun/shu/waypoints/backgrounds/domains.feature.ts";
import { callKey, holdsText, namedTarget, stateIs, stepCall, stepInput, stepRun } from "@haibun/shu/test/step-ui.js";
import { SHU_TARGETS as T } from "@haibun/shu/domains/concern-targets.js";
import { AUTHORING_CALL, CALL_OUTCOME, RPC_METHOD, SHU_ATTR, SHU_TAG } from "@haibun/shu/domains/elements.js";
import { hashWithColumns } from "@haibun/shu/page/derivations/address.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { VARIABLES_STEPPER } from "@haibun/core/steps/domains/variables-actions.js";
import { WAYFARE_STEPPER } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { SAVED_DECLARATION_LABEL } from "@haibun/core/lib/domains/saved-declaration.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { causeSaid } from "@haibun/core/lib/domains/refusal.js";
import { UNDECLARED_DISJOINT } from "@haibun/core/lib/actuality/pipelines/declared-types.js";
import { readAction, writeAction } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { everyCallerMay } from "@haibun/web-server-hono/test/every-caller-stepper.js";

const { feature, scenario } = withAction(new Haibun());

/** The form of the step `method` on the authoring view: its own target, an input of it, its run control and its preview of an input. */
const formOf = (method: string) => ({
	form: stepCall(method, AUTHORING_CALL),
	input: (param: string) => stepInput(method, AUTHORING_CALL, param),
	preview: (param: string) => T["step-preview"](`${callKey(method, AUTHORING_CALL)}-${param}`),
	run: stepRun(method, AUTHORING_CALL),
});
const PREVIEW = formOf(RPC_METHOD.INDIVIDUALS_OF);
const TYPE = formOf(stepMethodName(VARIABLES_STEPPER, "declareType"));
const RULE = formOf(stepMethodName(WAYFARE_STEPPER, "saveDeclaration"));

/** Enters `text` in the input at `input`. */
const enter = (text: string, input: string): string => `enter ${JSON.stringify(text)} into ${input}`;
/** Runs the form a feature names `named`, and waits until it states the outcome `outcome`. */
const runs = (named: string, { form, run }: ReturnType<typeof formOf>, outcome: string) => [
	namedTarget(named, form),
	`click ${run}`,
	stateIs(named, SHU_ATTR.CALL_OUTCOME, outcome),
];

/** The type and the waypoint a person authors. */
const TYPE_NAME = "Season";
const CHOSEN = "Season is chosen";

export const features: TKirejiExport = {
	"Authoring in one view": [
		feature({ feature: "A person declares a type, previews an expression and saves a rule from one view" }),
		"The Authoring view holds the forms of the steps that declare, beside the declarations saved. Each form is the step's own, so its call passes the capability gate and returns the refusals the step returns anywhere else.",

		scenario({ scenario: "Serve Shu and open the Authoring view" }),
		'serve shu app at "/haibun"',
		everyCallerMay(`${readAction(Access.confidential)},${writeAction(Access.unrestricted)},VariablesStepper:declareType,VariablesStepper:given,WayfareStepper:saveDeclaration`),
		'webserver is listening for "authoring-panel"',
		`go to the "${configuredServiceHost()}/haibun${hashWithColumns([SHU_TAG.AUTHORING], { active: SHU_TAG.AUTHORING })}" webpage`,
		`wait for ${TYPE.run}`,

		scenario({ scenario: "A class expression shows its members before anything is saved" }),
		"The form reads the expression as the person types it and shows the first records it entails, so the person sees what a rule over the expression covers. Nothing is saved by the preview.",
		enter(SEQ_PATH_LABEL, PREVIEW.input("expression")),
		holdsText(PREVIEW.preview("expression"), SEQ_PATH_LABEL),

		scenario({ scenario: "A type is declared, and the view lists its declaration" }),
		enter(TYPE_NAME, TYPE.input("domain")),
		enter("id, with name, stored at confidential", TYPE.input("spec")),
		...runs("type form", TYPE, CALL_OUTCOME.result),
		domains.hold(JSON.stringify(TYPE_NAME.toLowerCase())),
		`wait for ${T["authoring-saved-row"](TYPE_NAME.toLowerCase())}`,

		scenario({ scenario: "A declaration that names an undeclared type is refused in its form" }),
		"The refusal states its cause and the field to correct, and the view lists no declaration for it.",
		enter("Weather", TYPE.input("domain")),
		enter("id, with name, disjoint with Nonesuch, stored at confidential", TYPE.input("spec")),
		...runs("type form", TYPE, CALL_OUTCOME.error),
		holdsText(T["refusal-cause"], causeSaid(UNDECLARED_DISJOINT), TYPE.form),
		`wait until ${T["authoring-saved-row"]("weather")} is gone`,

		scenario({ scenario: "A waypoint's rule is saved, and the feature runs it" }),
		"The rule applies as soon as it is saved. The view lists it beside the type, and its row opens the saved declaration.",
		'given season as "autumn"',
		enter(`waypoint ${CHOSEN} with variable season exists`, RULE.input("statements")),
		...runs("rule form", RULE, CALL_OUTCOME.result),
		`run the saved waypoint "${CHOSEN}"`,
		`click ${T["authoring-saved-row"](CHOSEN)}`,
		views.columnIsActive(`":${SAVED_DECLARATION_LABEL}:"`),
	],
};
