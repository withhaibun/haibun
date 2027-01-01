/**
 * A declaration that `save` saves. Actuality states its waypoint's rule at once, and its wayfare runs the saved statements. Saving is
 * refused where a line doesn't resolve to a step, the last line isn't the one waypoint line, or the outcome is already registered with
 * other lines, and a refused save doesn't write its record. A later actuality over the same store states each saved declaration again
 * from its statements, a waypoint's rule and a type that `declare type … by …` declared.
 */
import { itemAt } from "../lib/domains/item-at.js";
import { AccessQuery } from "../lib/domains/resources.js";
import { describe, it, expect, vi } from "vitest";
import { failWithDefaults, passWithDefaults } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import { AStepper, declareSteps } from "../lib/steps/domains/stepper.js";
import { actionNotOK, actionOK } from "../lib/domains/util.js";
import { stepOfStatement } from "../lib/actuality/pipelines/resolver.js";
import { StepValidationSchema, VALIDATE_STEP_METHOD } from "../lib/steps/domains/step-discovery.js";
import Haibun from "./haibun-stepper.js";
import { StepCalls } from "../lib/steps/pipelines/call-step.js";
import { STANDING_QUERY_LABEL } from "../lib/records/domains/invalidation.js";
import { runEngineCopy, STEPS_WRITE_ISSUE } from "../lib/records/domains/engine-writes.js";
import { proveStatements, stepperContext } from "../lib/actuality/pipelines/step-dispatch.js";
import WayfareStepper, { savedUnappliedWarning } from "./wayfare-stepper.js";
import { EventLogger } from "../lib/steps/pipelines/event-logger.js";
import { SAVED_DECLARATION_LABEL, SavedDeclarationSchema } from "../lib/domains/saved-declaration.js";
import { recordFieldsOf } from "../lib/steps/domains/quad-types.js";
import AuthorityStepper from "./authority-stepper.js";
import { WAYFARE_ACTIONS } from "./domains/wayfare-actions.js";
import { VARIABLES_ACTIONS } from "./domains/variables-actions.js";
import { WAYFARE_STEPPER } from "../lib/steps/domains/waypoint-call.js";
import { EVERY_ACTION, readAction, requiredAction } from "../lib/domains/actions.js";
import { inCall, isOwnWork } from "../lib/domains/capability-context.js";
import { READ_FILES_ACTION } from "../lib/domains/storage-port.js";
import { requireHeld } from "../lib/steps/pipelines/gate.js";
import { Access } from "../lib/domains/resources.js";
import VariablesStepper from "./variables-stepper.js";
import { readUpTo } from "../lib/records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "../lib/domains/hypermedia.js";
import { QuadStore, newStoreChain } from "../lib/steps/pipelines/quad-store.js";
import { readDeclarationsOf } from "../lib/records/derivations/read-records.js";
import { TEST_STEP } from "../lib/test/test-step.js";
import { wayfareHeading } from "../lib/domains/feature-headings.js";
import { typeCollectionRemedy } from "../lib/domains/references.js";
import { REFUSAL_CAUSE } from "../lib/domains/refusal.js";
import { boundAgainRefusal } from "../lib/steps/derivations/block-names.js";
import { TEST_BASE } from "../lib/test/resolver-features.js";
import { DOMAIN_TEXT } from "../lib/domains/domains.js";
import { REGISTERED_DOMAIN, DECLARE_FIELD } from "../lib/actuality/pipelines/declared-types.js";
import type { TWorld } from "../lib/actuality/domains/world.js";
import type { TStepResult } from "../lib/domains/protocol.js";

const OUTCOME = "Knock twice";
const KNOCK_LINE = 'given knocks as "2"';
const saving = (lines: string[]) => `save declaration ${JSON.stringify(lines)}`;
const SAVE = saving([KNOCK_LINE, `waypoint ${OUTCOME}`]);
const RECIPE = "declare type Recipe by id, with name, stored at confidential";
const RUN = WAYFARE_ACTIONS.runSavedWaypoint;
const BINDS = requiredAction(VariablesStepper.name, "given", {});
const READS_PUBLIC = readAction(Access.unrestricted);

/** Holds whether a line resolved after the save applied the saved waypoint, and whether its proof passed. */
const seen = { applied: false, ran: false };
/** What entering a line in the step form came to: its validation, the result of the call the form makes, and the standing queries held after it. */
const entered: { valid?: boolean; error?: string; ok?: boolean; queries: string[] } = { queries: [] };

/** The call that each `note the call` ran in: whether it was the instance's own work, and the actions it held. */
let noted: { own: boolean; held: readonly string[] }[] = [];
const NOTE = "note the call";
const NOTED = "Note the call twice";

/** Resolves the saved waypoint's outcome as a line and proves it, as a statement resolved after the save is. */
class SavedWaypointProbe extends AStepper {
	description = "Resolves a saved waypoint's outcome as a line and proves it.";
	steps = declareSteps({
		noteTheCall: {
			description: TEST_STEP,
			gwta: NOTE,
			action: () => {
				const call = inCall();
				noted.push({ own: isOwnWork(call), held: [call?.held ?? []].flat() });
				return actionOK();
			},
		},
		readTheFile: {
			description: TEST_STEP,
			gwta: "read a file that an argument names",
			action: () => {
				requireHeld(this.getWorld(), READ_FILES_ACTION);
				return actionOK();
			},
		},
		signAsTheInstance: { description: TEST_STEP, gwta: "act with every action", capability: EVERY_ACTION, action: () => actionOK() },
		readTheWaypoints: {
			description: TEST_STEP,
			gwta: "read the verdict of each waypoint",
			action: async (_, featureStep) => {
				for (const stepper of this.getWorld().runtime.steppers as AStepper[]) if (stepper instanceof WayfareStepper) await stepper.waypointEntries(featureStep);
				return actionOK();
			},
		},
		applyTheSavedWaypoint: {
			description: TEST_STEP,
			gwta: "apply the saved waypoint",
			action: async (_, featureStep) => {
				const world = this.getWorld();
				const steppers = world.runtime.steppers as AStepper[];
				const statement = [stepOfStatement(OUTCOME, steppers, world, undefined, [0])];
				seen.applied = statement.every((step) => step.action.actionName === "apply");
				seen.ran = (await proveStatements(stepperContext(world, steppers), featureStep, statement)).ok;
				return actionOK();
			},
		},
		enterInStepForm: {
			description: TEST_STEP,
			gwta: `enter {line: ${DOMAIN_TEXT}} in the step form`,
			action: async ({ line }) => {
				const world = this.getWorld();
				const calls = StepCalls.of(world, world.runtime.steppers as AStepper[]);
				// The form reads which step the line states, and calls that method with the values it is given.
				const { result: asked } = await calls.stated(VALIDATE_STEP_METHOD, { text: String(line) });
				const validation = StepValidationSchema.parse(asked.ok ? asked.products : undefined);
				if (!validation.valid) {
					Object.assign(entered, { valid: false, error: validation.error });
					return actionOK();
				}
				const { result } = await calls.stated(validation.method, validation.values);
				const queries = await readUpTo(world.shared.getStore(), { accessLevel: AccessQuery.all, label: STANDING_QUERY_LABEL }, MAX_PAGE_ROWS);
				Object.assign(entered, { valid: true, ok: result.ok, queries: queries.map((query) => String(query.name)) });
				return actionOK();
			},
		},
		whileRefusing: {
			description: TEST_STEP,
			gwta: `while the store refuses a write, {line: ${DOMAIN_TEXT}}`,
			action: async ({ line }, featureStep) => {
				const world = this.getWorld();
				const steppers = world.runtime.steppers as AStepper[];
				const refusing = vi.spyOn(world.shared.getStore(), "merge").mockRejectedValue(new Error("the store refuses the record"));
				const saved = await proveStatements(stepperContext(world, steppers), featureStep, [stepOfStatement(String(line), steppers, world, undefined, [0])]);
				refusing.mockRestore();
				if (saved.ok) return actionNotOK("the declaration was saved without its record");
				const applied = steppers.some((stepper) => stepper instanceof WayfareStepper && stepper.waypointRules().some(({ outcome }) => outcome === OUTCOME && line === SAVE));
				return applied || (line === RECIPE && world.domains.recipe !== undefined) ? actionNotOK("the declaration applies without its record") : actionOK();
			},
		},
		proveLater: {
			description: TEST_STEP,
			gwta: `prove later {line: ${DOMAIN_TEXT}}`,
			action: ({ line }, featureStep) => {
				const world = this.getWorld();
				const steppers = world.runtime.steppers as AStepper[];
				return proveStatements(stepperContext(world, steppers), featureStep, [stepOfStatement(String(line), steppers, world, undefined, [0])]);
			},
		},
	});
}
const STEPPERS = [WayfareStepper, VariablesStepper, AuthorityStepper, SavedWaypointProbe, LogicStepper];
/** The steppers of a form: the Haibun stepper states which step a line resolves to, as the step form reads it, and links declared sources. */
const FORM_STEPPERS = [Haibun, ...STEPPERS];

/** The saved declarations a world's store holds. */
const savedIn = (world: TWorld) => readUpTo(world.shared.getStore(), { accessLevel: AccessQuery.all, label: SAVED_DECLARATION_LABEL }, MAX_PAGE_ROWS);
/** The result of the first step of the first feature whose line starts with `start`. */
const stepOf = (results: { featureResults?: { stepResults: TStepResult[] }[] }, start: string) =>
	results.featureResults?.[0]?.stepResults.find(({ in: line }) => line.startsWith(start));

describe("a declaration a step saves", () => {
	it("states its rule at once, so a line resolved after it applies the waypoint and runs its saved wayfare", async () => {
		expect(WayfareStepper.name, "the stepper is named as its actions name it").toBe(WAYFARE_STEPPER);
		await passWithDefaults(`${SAVE}\napply the saved waypoint\nvariable knocks is "2"\n`, STEPPERS);
		expect(seen.applied, "actuality applies the outcome without a restart").toBe(true);
		expect(seen.ran).toBe(true);
	});

	it("is kept as a record stating its outcome, each line's statement and its origin", async () => {
		const { world } = await passWithDefaults(SAVE, STEPPERS);
		const [record] = await savedIn(world);
		expect(record).toMatchObject({ id: OUTCOME, statements: [{ line: KNOCK_LINE }, { line: `waypoint ${OUTCOME}` }], origin: { in: "feature" } });
		expect(record?.statements, "each line's statement is held as data").toEqual([
			expect.objectContaining({ statement: expect.objectContaining({ functor: expect.any(String) }) }),
			expect.objectContaining({ statement: expect.objectContaining({ functor: expect.any(String) }) }),
		]);
	});

	it("states a waypoint's proof where its line states one, which an ensure proves before it runs the wayfare", async () => {
		const result = await passWithDefaults(
			`given knocks as "0"\n${saving([KNOCK_LINE, `waypoint ${OUTCOME} with variable knocks is "2"`])}\nprove later "ensure ${OUTCOME}"\nvariable knocks is "2"\n`,
			STEPPERS,
		);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
	});

	it("is applied by its outcome entered in the step form, which ensures the waypoint and registers its proof as a standing query", async () => {
		Object.assign(entered, { valid: undefined, ok: undefined, queries: [] });
		const lines = [KNOCK_LINE, `waypoint ${OUTCOME} with variable knocks is "2"`];
		const result = await passWithDefaults(`${saving(lines)}\nenter "${OUTCOME}" in the step form\n`, FORM_STEPPERS);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
		expect(entered).toMatchObject({ valid: true, ok: true });
		expect(entered.queries, "the standing query of the saved waypoint").toEqual([OUTCOME]);
	});

	it("refuses an outcome no waypoint states, as a line that doesn't resolve", async () => {
		Object.assign(entered, { valid: undefined, ok: undefined, queries: [] });
		const result = await passWithDefaults(`${SAVE}\nenter "Knock three times" in the step form\n`, FORM_STEPPERS);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
		expect(entered.valid).toBe(false);
		expect(entered.error).toContain("Knock three times");
		expect(entered.queries).toEqual([]);
	});

	it("requires the action every saved waypoint requires, and each of its lines requires its own", async () => {
		const holding = (actions: string[]) => `holding only "${actions.join(",")}", run the saved waypoint "${OUTCOME}"`;
		expect((await passWithDefaults(`${SAVE}\n${holding([RUN, BINDS, READS_PUBLIC])}\nvariable knocks is "2"\n`, STEPPERS)).ok, "a caller holding both").toBe(true);
		const withoutRun = await failWithDefaults(`${SAVE}\n${holding([BINDS])}\n`, STEPPERS);
		expect(JSON.stringify(withoutRun.featureResults[0]?.stepResults), "a caller that doesn't hold the action that runs a saved waypoint").toContain(RUN);
		const withoutLine = await failWithDefaults(`${SAVE}\n${holding([RUN])}\n`, STEPPERS);
		expect(JSON.stringify(withoutLine.featureResults[0]?.stepResults), "a caller that doesn't hold a line's action").toContain(BINDS);
	});

	it("requires of its writer each action that its lines require, those of a waypoint that a line applies included, since they run with the actions of whoever states the outcome", async () => {
		const SAVES = WAYFARE_ACTIONS.saveDeclaration;
		const holding = (actions: string[], line: string) => `holding only "${actions.join(",")}", ${line}`;
		const applying = saving([OUTCOME, "waypoint Knock through another"]);
		for (const [held, feature, start] of [
			[[SAVES, READS_PUBLIC], "", SAVE],
			[[SAVES, READS_PUBLIC, WAYFARE_ACTIONS.applyWaypoint], `${SAVE}\n`, applying],
		] as const) {
			const refused = await failWithDefaults(`${feature}${holding([...held], start)}\n`, STEPPERS);
			expect(stepOf(refused, "holding only"), start).toMatchObject({
				ok: false,
				refused: { cause: REFUSAL_CAUSE.lacksAction, action: BINDS },
				remedy: { do: "request", action: BINDS },
			});
			expect(
				(await savedIn(refused.world)).map(({ id }) => id),
				"the refused save doesn't write its record",
			).toEqual(feature === "" ? [] : [OUTCOME]);
		}
		expect((await passWithDefaults(`${holding([SAVES, READS_PUBLIC, BINDS], SAVE)}\n`, STEPPERS)).ok, "a writer that holds the line's action").toBe(true);
	});

	it("holds a save to the actions a person confirms, since a saved line runs apart from the statement that saved it", async () => {
		const run = `run the saved waypoint "${OUTCOME}"`;
		for (const [feature, start] of [
			["", SAVE],
			[`${SAVE}\n`, saving([OUTCOME, "waypoint Knock through another"])],
		] as const) {
			const refused = await failWithDefaults(`${feature}confirming "${BINDS}", ${start}\n${run}\nvariable knocks is "2"\n`, STEPPERS);
			expect(stepOf(refused, "confirming"), start).toMatchObject({ ok: false, refused: { field: "confirming", issue: "apart" }, remedy: { do: "edit" } });
			expect(
				(await savedIn(refused.world)).map(({ id }) => id),
				"the refused save doesn't write its record",
			).toEqual(feature === "" ? [] : [OUTCOME]);
		}
		expect((await passWithDefaults(`confirming "${RUN}", ${SAVE}\n${run}\n`, STEPPERS)).ok, "a declaration whose lines reach no action a person confirms").toBe(true);
	});

	it("requires the action that saves a declaration, and a type's declaration requires its own, each refused as lacking it with a request remedy (D1)", async () => {
		/** The refusal of a line whose caller lacks `action`: that action as its cause, and the remedy that requests it. */
		const lacking = (action: string) => ({ ok: false, refused: { cause: REFUSAL_CAUSE.lacksAction, action }, remedy: { do: "request", action } });
		const withoutSave = await failWithDefaults(`holding only "${BINDS}", ${SAVE}\n`, STEPPERS);
		expect(stepOf(withoutSave, "holding only")).toMatchObject(lacking(WAYFARE_ACTIONS.saveDeclaration));
		const withoutType = await failWithDefaults(`holding only "${READS_PUBLIC}", ${RECIPE}\n`, STEPPERS);
		expect(stepOf(withoutType, "holding only")).toMatchObject(lacking(VARIABLES_ACTIONS.declareType));
		const withoutSet = await failWithDefaults(`holding only "${READS_PUBLIC}", declare set meal as "breakfast"\n`, STEPPERS);
		expect(stepOf(withoutSet, "holding only")).toMatchObject(lacking(VARIABLES_ACTIONS.declareSet));
	});

	it("isn't run where the outcome isn't a waypoint saved here, which is refused as unheld", async () => {
		const unsaved = await failWithDefaults(`run the saved waypoint "${OUTCOME}"\n`, STEPPERS);
		const run = stepOf(unsaved, "run the saved waypoint");
		expect(run?.ok === false && run.refused).toEqual({ cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: SAVED_DECLARATION_LABEL, id: OUTCOME } });
		expect(run?.ok === false && run.remedy).toEqual(typeCollectionRemedy(SAVED_DECLARATION_LABEL));
	});

	it("is kept where it is saved again with the same lines", async () => {
		seen.ran = false;
		await passWithDefaults(`${SAVE}\n${SAVE}\napply the saved waypoint\n`, STEPPERS);
		expect(seen.ran).toBe(true);
	});

	it("is refused as invalid statements where a line doesn't resolve, the last line isn't its one waypoint line, or the outcome is registered with other lines", async () => {
		const refusedAt = async (feature: string, start: string) => {
			const step = stepOf(await failWithDefaults(feature, STEPPERS), start);
			return step?.ok === false ? step.refused : undefined;
		};
		const invalid = { cause: REFUSAL_CAUSE.invalid, field: "statements" };
		expect(await refusedAt(`${saving(["knock on nothing at all", "waypoint Knock never"])}\n`, "save")).toMatchObject(invalid);
		expect(await refusedAt(`${saving([KNOCK_LINE])}\n`, "save")).toMatchObject(invalid);
		expect(await refusedAt(`${saving([`waypoint ${OUTCOME}`, KNOCK_LINE])}\n`, "save")).toMatchObject(invalid);
		expect(await refusedAt(`${saving([KNOCK_LINE, KNOCK_LINE, `waypoint ${OUTCOME}`])}\n`, "save"), "a line that binds a name another line of the declaration binds").toMatchObject(
			{ ...invalid, issue: expect.stringContaining(boundAgainRefusal("knocks", { in: KNOCK_LINE, source: { path: `${TEST_BASE}/features/test` } })) as string },
		);
		const twice = await failWithDefaults(`${SAVE}\n${saving(['given knocks as "3"', `waypoint ${OUTCOME}`])}\n`, STEPPERS);
		expect(twice.featureResults[0]?.stepResults.at(-1)).toMatchObject({ ok: false, refused: { ...invalid, issue: `the outcome "${OUTCOME}" is already registered` } });
		expect(await savedIn(twice.world), "the refused save doesn't write its lines").toMatchObject([{ id: OUTCOME, statements: [{ line: KNOCK_LINE }, {}] }]);
	});

	it("doesn't apply where the store refuses its record, for a waypoint and for a type, and applies once saved again", async () => {
		const { world } = await passWithDefaults(
			`while the store refuses a write, ${JSON.stringify(SAVE)}\n${SAVE}\napply the saved waypoint\nwhile the store refuses a write, ${JSON.stringify(RECIPE)}\n${RECIPE}\n`,
			STEPPERS,
		);
		expect((await savedIn(world)).map(({ id }) => id).sort()).toEqual([OUTCOME, "recipe"].sort());
	});

	it("is applied by a rule's line that loaded before it was saved, once it is saved", async () => {
		const door = "The door is open";
		const feature = [wayfareHeading("Open the door"), OUTCOME, `waypoint ${door} with variable knocks is "2"`, SAVE, `ensure ${door}`].join("\n");
		const result = await passWithDefaults(feature, STEPPERS);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
		expect(await result.world.shared.get("knocks")).toBe("2");
	});

	it("is refused where its wayfare applies a waypoint whose proof applies it again, with a remedy that opens the saved declarations", async () => {
		const door = "The door is open";
		const feature = [wayfareHeading("Open the door"), `waypoint ${door} with ${OUTCOME}`, saving([door, `waypoint ${OUTCOME}`])].join("\n");
		const refused = await failWithDefaults(feature, STEPPERS);
		const saved = stepOf(refused, "save");
		expect(saved?.ok).toBe(false);
		expect(JSON.stringify(saved)).toContain(`applies \\"${door}\\"`);
		expect(saved?.ok === false && saved.remedy, "the test's feature isn't a file a package holds").toEqual(typeCollectionRemedy(SAVED_DECLARATION_LABEL));
		expect(await savedIn(refused.world), "the refused save doesn't write its record").toEqual([]);
	});
});

describe("the bound of a saved waypoint's lines", () => {
	const NOTES = requiredAction(SavedWaypointProbe.name, "noteTheCall", {});
	const savesNote = saving([NOTE, `waypoint ${NOTED}`]);
	/** The line `line`, which is resolved once the lines before it have run, so it states an outcome that one of them saved. */
	const later = (line: string) => `prove later ${JSON.stringify(line)}`;
	const notedBy = async (feature: Parameters<typeof passWithDefaults>[0], steppers: (new () => AStepper)[] = STEPPERS) => {
		noted = [];
		const result = await passWithDefaults(feature, steppers);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
		return noted;
	};
	const saved = (world: TWorld) => savedIn(world).then((records) => records.map((record) => SavedDeclarationSchema.parse(record)));

	it("is the actions that its save recorded, however its lines are reached", async () => {
		const reached: [string, string][] = [
			["by its outcome", NOTED],
			["by the step that runs one", `run the saved waypoint "${NOTED}"`],
			["within a statement", `reading at ${Access.confidential}, ${NOTED}`],
			["within another saved waypoint", "Note through another"],
		];
		for (const [how, line] of reached) {
			const calls = await notedBy([
				{ path: "/features/save", content: savesNote },
				{ path: "/features/reach", content: `${saving([NOTED, "waypoint Note through another"])}\n${later(line)}\n` },
			]);
			expect(calls.length, how).toBe(1);
			expect(calls[0], how).toMatchObject({ own: false, held: expect.arrayContaining([NOTES]) as string[] });
			expect(calls[0]?.held, how).not.toContain(EVERY_ACTION);
		}
		const proving = saving([`waypoint ${NOTED} with ${NOTE}`]);
		for (const line of [NOTED, `ensure ${NOTED}`, "read the verdict of each waypoint"]) {
			const calls = await notedBy(`${proving}\n${later(line)}\n`);
			expect(calls.length, line).toBeGreaterThan(0);
			for (const call of calls) expect(call, line).toMatchObject({ own: false });
		}
	});

	it("is what the caller holds of them too", async () => {
		const [call] = await notedBy(`${savesNote}\nholding only "${[NOTES, RUN, READS_PUBLIC, BINDS].join(",")}", run the saved waypoint "${NOTED}"\n`);
		expect([...(call?.held ?? [])].sort()).toEqual([NOTES, READS_PUBLIC].sort());
	});

	it("reaches an action that an argument of a line determines where its writer may take it at the save, and its record lists it", async () => {
		const line = "read a file that an argument names";
		const save = saving([line, `waypoint ${NOTED}`]);
		const kept = await passWithDefaults(`${save}\n${later(NOTED)}\n`, STEPPERS);
		expect((await savedIn(kept.world))[0]?.allowedAction).toEqual(expect.arrayContaining([READ_FILES_ACTION]));
		for (const bound of [
			`holding only "${[WAYFARE_ACTIONS.saveDeclaration, requiredAction(SavedWaypointProbe.name, "readTheFile", {}), READS_PUBLIC].join(",")}"`,
			`confirming "${READ_FILES_ACTION}"`,
		]) {
			const refused = await failWithDefaults(`${bound}, ${save}\n${later(NOTED)}\n`, STEPPERS);
			expect((await savedIn(refused.world))[0]?.allowedAction, bound).not.toContain(READ_FILES_ACTION);
			expect(refused.featureResults[0]?.stepResults.at(-1), bound).toMatchObject({ ok: false, refused: { cause: REFUSAL_CAUSE.lacksAction, action: READ_FILES_ACTION } });
		}
	});

	it("isn't every action: a line that requires every action is refused as it is saved", async () => {
		const refused = await failWithDefaults(`${saving(["act with every action", `waypoint ${NOTED}`])}\n`, STEPPERS);
		expect(refused.featureResults[0]?.stepResults.at(-1)).toMatchObject({ ok: false, refused: { cause: REFUSAL_CAUSE.invalid, field: "statements" } });
	});

	it("reads no more widely than the call that saved the lines", async () => {
		const [call] = await notedBy(`reading at ${Access.unrestricted}, ${savesNote}\n${later(NOTED)}\n`);
		expect([...(call?.held ?? [])].filter((action) => action.startsWith("Read:"))).toEqual([READS_PUBLIC]);
	});

	it("is written by the steps that save a declaration alone", async () => {
		const { world } = await passWithDefaults(savesNote, STEPPERS);
		const record = itemAt(await saved(world), 0);
		expect(record.allowedAction).toEqual(expect.arrayContaining([NOTES]));
		await expect(
			world.shared.getStore().merge({ ...recordFieldsOf(record), accessLevel: Access.confidential, "@type": SAVED_DECLARATION_LABEL, allowedAction: ["Other:action"] }),
		).rejects.toMatchObject({ refused: { cause: REFUSAL_CAUSE.invalid, field: "allowedAction", issue: STEPS_WRITE_ISSUE } });
	});

	it("ends where the declaration is removed, whose outcome no longer runs and may be saved with other lines", async () => {
		const removed = await failWithDefaults(`${savesNote}\nremove the saved declaration "${NOTED}"\nrun the saved waypoint "${NOTED}"\n`, STEPPERS);
		expect(removed.featureResults[0]?.stepResults.at(-1)).toMatchObject({ ok: false, refused: { cause: REFUSAL_CAUSE.unheld } });
		expect(await savedIn(removed.world)).toEqual([]);
		const other = saving([KNOCK_LINE, `waypoint ${NOTED}`]);
		expect((await passWithDefaults(`${savesNote}\nremove the saved declaration "${NOTED}"\n${other}\n`, STEPPERS)).ok).toBe(true);
	});

	it("refuses the save of a proof that reads above its writer's reads, so none is registered as a standing query that reads there", async () => {
		const refused = await failWithDefaults(`reading at ${Access.unrestricted}, ${saving([`waypoint ${OUTCOME} with variable knocks is "2"`])}\n`, STEPPERS);
		expect(stepOf(refused, `reading at ${Access.unrestricted}`)).toMatchObject({
			ok: false,
			refused: { cause: REFUSAL_CAUSE.lacksAction, action: readAction(Access.confidential) },
		});
		expect(await savedIn(refused.world)).toEqual([]);
	});

	it("is none where the store holds no list for the lines, until a save of the same lines records it", async () => {
		const first = await passWithDefaults(savesNote, STEPPERS);
		const [record] = await savedIn(first.world);
		const { allowedAction: _allowed, linesDigest: _digest, ...unlisted } = { ...record } as Record<string, unknown>;
		const other = (await savedIn((await passWithDefaults(saving([NOTE, "variable knocks is set", `waypoint ${NOTED}`]), STEPPERS)).world))[0];
		for (const [held, why] of [
			[unlisted, "a record without a list"],
			[{ ...record, statements: other?.statements }, "a list saved for other lines"],
		] as const) {
			const steppers = [...STEPPERS, holdingSaved([held])];
			noted = [];
			const refused = await failWithDefaults(`${later(NOTED)}\n`, steppers);
			expect(refused.featureResults[0]?.stepResults.at(-1), why).toMatchObject({ ok: false, remedy: { do: "call", step: "WayfareStepper-saveDeclaration" } });
			expect(noted, why).toEqual([]);
		}
		expect(await notedBy(`${savesNote}\n${later(NOTED)}\n`, [...STEPPERS, holdingSaved([unlisted])])).toMatchObject([{ own: false }]);
	});
});

/** Returns a stepper that keeps saved declarations in a store that outlasts each feature's, holding `records` as an actuality starts, as the
 *  store a later process opens holds them. */
const holdingSaved = (records: readonly Record<string, unknown>[]) =>
	class HoldsTheRecords extends AStepper {
		description = "Keeps saved declarations in a store that outlasts each feature's, and holds an earlier actuality's records in it.";
		steps = declareSteps({});
		cycles = {
			startActuality: async () => {
				const store = this.getWorld().shared.getStore();
				if (!(store instanceof QuadStore)) throw new Error("the world's store isn't a QuadStore, which routes a graph to a backing store");
				const { domains } = this.getWorld();
				await store.registerStore(new QuadStore(newStoreChain(), undefined, () => readDeclarationsOf(domains)), [SAVED_DECLARATION_LABEL]);
				for (const record of records) await runEngineCopy(() => store.merge({ accessLevel: Access.confidential, "@type": SAVED_DECLARATION_LABEL, ...recordFieldsOf(record) }));
			},
		};
	};

describe("a saved declaration after a restart", () => {
	it("is stated again from its statements by a new actuality over the same store: the waypoint's rule and the declared type", async () => {
		const first = await passWithDefaults(`${SAVE}\n${RECIPE}\n`, STEPPERS);
		expect(first.ok, JSON.stringify(first.failure)).toBe(true);
		const held = await savedIn(first.world);
		expect(held.map(({ id }) => id).sort(), "the type and the waypoint are each saved").toEqual([OUTCOME, "recipe"].sort());
		const steppers = [...STEPPERS, holdingSaved(held)];
		seen.applied = false;
		const applying = { path: "/features/apply", content: "apply the saved waypoint" };
		const restarted = await passWithDefaults([applying, { ...applying, path: "/features/apply-again" }], steppers);
		expect(seen.applied, "the second feature applies the waypoint the first feature's start stated again").toBe(true);
		expect(restarted.world.domains.recipe?.topology, "the declared type is registered again").toMatchObject({ persistedAs: "Recipe" });
		const again = await passWithDefaults([{ path: "/features/declares", content: `${RECIPE}\n${SAVE}\n` }], steppers);
		expect(stepOf(again, "declare type Recipe"), "a feature that declares the same type at another origin after a restart is refused").toMatchObject({
			ok: false,
			refused: { cause: REFUSAL_CAUSE.invalid, field: DECLARE_FIELD.domain, issue: REGISTERED_DOMAIN },
			remedy: typeCollectionRemedy("Recipe"),
		});
	});

	it("that a later release conflicts with is reported and not applied, and the instance starts with the others and keeps its record", async () => {
		const other = "Ring once";
		const first = await passWithDefaults(`${SAVE}\n${saving(['given rings as "1"', `waypoint ${other}`])}\n${RECIPE}\n`, STEPPERS);
		expect(first.ok, JSON.stringify(first.failure)).toBe(true);
		// The type is as an earlier release let a person save it, with a field whose relation now needs its form stated.
		const held = (await savedIn(first.world)).map((record) => (record.id === "recipe" ? JSON.parse(JSON.stringify(record).replaceAll("with name", "with author")) : record));
		const warned = vi.spyOn(EventLogger.prototype, "warn");
		const states = [wayfareHeading("Knock"), 'given knocks as "3"', `waypoint ${OUTCOME}`, `prove later "${other}"`].join("\n");
		const restarted = await passWithDefaults(states, [...STEPPERS, holdingSaved(held)]);
		expect(restarted.ok, JSON.stringify(restarted.failure)).toBe(true);
		expect(await restarted.world.shared.get("rings"), "the saved waypoint without a conflict applies").toBe("1");
		expect(restarted.world.domains.recipe).toBeUndefined();
		const reports = warned.mock.calls.map(([message]) => message);
		for (const { id, origin } of held.filter(({ id }) => id !== other).map((record) => SavedDeclarationSchema.parse(record)))
			expect(
				reports.some((report) => report.startsWith(savedUnappliedWarning({ id, origin }, "").split(": ")[0] ?? "")),
				id,
			).toBe(true);
		expect((await savedIn(restarted.world)).map(({ id }) => id).sort()).toEqual([OUTCOME, "recipe", other].sort());
		warned.mockRestore();
	});
});
