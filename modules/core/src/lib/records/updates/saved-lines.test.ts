import { describe, expect, it } from "vitest";
import { ORIGIN_IN } from "../../domains/declared-at.js";
import { actionsOfSaved, linesAllowed, SAVED_DECLARATION_LABEL, SAVED_DECLARATION_LEVEL, SavedDeclarationSchema } from "../../domains/saved-declaration.js";
import { requiredAction } from "../../domains/actions.js";
import { itemAt } from "../../domains/item-at.js";
import { shapesBeforeLevelNames } from "../../test/update-rules.js";
import { updates } from "./saved-lines.js";

const STATEMENT = { functor: "VariablesStepper-given", args: [], options: [] };

describe("the update of the saved declarations to the actions that their lines run under", () => {
	const update = itemAt(updates, 0);

	it("leads from the shape a store held before, whatever the type declares later", () => {
		expect(shapesBeforeLevelNames([update.from])).toEqual({ [SAVED_DECLARATION_LABEL]: "nlvsuGtYWaRu0I9zCtqI64Q_Rlr7jeKh-k-8Qr5U-ko" });
	});

	it("keeps what a record states and lists no action", () => {
		const statements = [{ line: 'given knocks as "2"', statement: STATEMENT }];
		const held = {
			"@type": SAVED_DECLARATION_LABEL,
			id: "Knock",
			statements,
			origin: { in: ORIGIN_IN.call, seqPath: "2" },
			generatedAtTime: "2026-12-06T00:00:00.000Z",
			accessLevel: SAVED_DECLARATION_LEVEL,
		};
		const updated = update.next(
			held,
			[],
			() => false,
			() => undefined,
		);
		expect(updated).toEqual(held);
		expect(actionsOfSaved(SavedDeclarationSchema.parse(updated))).toEqual([]);
	});

	it("isn't the only way to list none: a list recorded for other statements is none", () => {
		const [one, other] = ["2", "3"].map((times) => [{ line: `given knocks as "${times}"`, statement: STATEMENT }]) as [never, never];
		const listed = linesAllowed(one, [requiredAction("VariablesStepper", "given", {})]);
		expect(actionsOfSaved({ statements: one, ...listed })).toEqual(listed.allowedAction);
		expect(actionsOfSaved({ statements: other, ...listed })).toEqual([]);
	});
});
