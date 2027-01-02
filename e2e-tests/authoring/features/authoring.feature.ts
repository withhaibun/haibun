import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { typedTerm } from "@haibun/core/lib/steps/domains/binding.js";
import { configuredServiceHost } from "@haibun/web-server-hono/domains/web-server.js";
import { views } from "@haibun/shu/waypoints/backgrounds/views.feature.ts";
import { domains } from "@haibun/shu/waypoints/backgrounds/domains.feature.ts";
import { concernLocator, holdsText } from "@haibun/shu/test/step-ui.js";
import { SHU_CONCERNS, SHU_TARGETS as T } from "@haibun/shu/domains/concern-targets.js";
import { SHU_TAG } from "@haibun/shu/domains/elements.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { DOMAIN_PAGE_LOCATOR, TARGET_ORDINAL } from "@haibun/web-playwright/domains.js";
import { causeSaid } from "@haibun/core/lib/domains/refusal.js";
import { UNDECLARED_DISJOINT } from "@haibun/core/lib/actuality/pipelines/declared-types.js";
import { readAction, writeAction } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { everyCallerMay } from "@haibun/web-server-hono/test/every-caller-stepper.js";

/** X-DECISION: the page proves no key, and a step's validation names the action a step lacks only for a caller that proved a key, so this
 *  feature proves the person's side of the declaring steps' gate through the configuration's allowance.
 *  The waypoint the page saves, and its lines: its wayfare's line, then its waypoint line. */
const CHOSEN = "Colour is chosen";
const SAVED_LINES = ["given colour as chosen shade", `waypoint ${CHOSEN}`];
/** The newest step form of the actions bar, and the preview of a class expression in it, by the page targets that name them. */
const LAST_FORM = "last step form";
const PREVIEW = "class expression preview";
const { feature, scenario } = withAction(new Haibun());
const named = (what: string, locator: string): string => `given ${what} as ${typedTerm(DOMAIN_PAGE_LOCATOR, locator)}`;

export const features: TKirejiExport = {
	"Authoring in Shu": [
		feature({ feature: "Authoring types and rules in Shu" }),
		"A person declares a type and a waypoint's rule from Shu's step input, without editing TypeScript. The page calls the steps a feature states: `declare type … by …` declares a type and saves it, and `save declaration` saves a waypoint's wayfare lines and its waypoint line as one declaration. Each call passes the capability gate a feature's line and a model's turn pass: this deployment allows the page's calls of the two declaring steps without a delegation, and of `given`, since a save requires each action that its lines require.",

		scenario({ scenario: "Serve Shu and open the step input" }),
		'serve shu app at "/haibun"',
		everyCallerMay(`${readAction(Access.confidential)},${writeAction(Access.unrestricted)},VariablesStepper:declareType,VariablesStepper:given,WayfareStepper:saveDeclaration`),
		'webserver is listening for "authoring"',
		`go to the "${configuredServiceHost()}/haibun" webpage`,
		views.openStepInput(),
		named(LAST_FORM, `${TARGET_ORDINAL.last}${SHU_TAG.STEP_CALLER}`),
		named(PREVIEW, concernLocator(SHU_CONCERNS["step-preview"], { text: "some-of-", op: "^=" })),

		scenario({ scenario: "A type declared through its form" }),
		"The statement entered in the step input opens the form of `declare type … by …` with the type's name and its declaration in its inputs. Running the form declares the type, which the domains then hold.",
		views.enterInStepInput('"declare type Colour by id, with name, stored at confidential"'),
		views.runLastStepForm(),
		domains.hold('"colour"'),

		scenario({ scenario: "A declaration that names a type that isn't declared is refused, with the field to correct" }),
		"The refusal states its cause and its remedy, an edit of the declaration's field that names the undeclared type.",
		views.enterInStepInput('"declare type Hue by id, with name, disjoint with Nonesuch, stored at confidential"'),
		views.lastStepFormRefuses(JSON.stringify(causeSaid(UNDECLARED_DISJOINT))),
		holdsText(T["refusal-remedy"], "Correct @disjointWith", LAST_FORM),

		scenario({ scenario: "A waypoint's rule saved through its form applies in the feature" }),
		"The form of `save declaration` takes the declaration's lines one a line. Running it saves the declaration and states its rule at once, so this feature's line that runs the saved waypoint runs its wayfare, which sets the colour to the shade this feature chose.",
		'given chosen shade as "red"',
		views.enterInStepInput(JSON.stringify(`save declaration ${JSON.stringify(SAVED_LINES)}`)),
		views.runLastStepForm(),
		`run the saved waypoint "${CHOSEN}"`,
		'variable colour is "red"',

		scenario({ scenario: "A class expression's form shows a preview of its first members" }),
		"The class expression domain declares its preview, the members `individuals of` returns, so the form of a step that takes a class expression shows the first of them under the expression's input. Each step of actuality is a member of the class of steps.",
		views.enterInStepInput(`"some ${SEQ_PATH_LABEL}"`),
		holdsText(PREVIEW, SEQ_PATH_LABEL),
		views.runLastStepForm(),
	],
};
