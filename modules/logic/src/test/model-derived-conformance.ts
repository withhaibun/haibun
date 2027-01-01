/** The specification of a claim that a model took part in a record, which the reasoner evaluates over each store that links a record to its influences. */
import { describe, expect, it } from "vitest";
import { callerAt, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { EVERY_ACTION, readAction } from "@haibun/core/lib/domains/actions.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { Access, INFLUENCE_LABEL, LinkRelations, UNSERVED_RECORDS, type TRegisteredDomain, type Visibility } from "@haibun/core/lib/domains/resources.js";
import { ClaimProductsSchema } from "@haibun/core/lib/records/domains/claim.js";
import { INFLUENCE_FIELD } from "@haibun/core/lib/records/domains/influence.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import { inTestStep } from "@haibun/core/lib/test/declared-types.js";
import { TURN_MODEL } from "@haibun/core/lib/test/lib.js";
import { DRAFT, WRITTEN } from "@haibun/core/lib/test/store-edits-conformance.js";
import { instanceChecked } from "../pipelines/claims.js";
import { reasoner } from "../root.js";

/** The class expression of the records that a model took part in, whose influence names the model. */
export const MODEL_DERIVED = `${LinkRelations.QUALIFIED_INFLUENCE.rel} some (${INFLUENCE_LABEL} and (${INFLUENCE_FIELD.agent} some xsd:string))`;

/** Runs the specification against one store. `make` returns an empty store over the declarations of the edits' specification, with those declarations. */
export function describeModelDerivedClaims(name: string, make: () => Promise<{ store: IQuadStore; domains: Record<string, TRegisteredDomain> }>, done?: () => Promise<void>): void {
	describe(`a claim that a model took part in a record (${name})`, () => {
		it("is proved where a model's turn wrote one of its versions, and unknown to a caller that may not read the influence", { timeout: 60_000 }, async () => {
			const { store, domains } = await make();
			const version = (id: string, title: number) => store.merge({ "@type": DRAFT, id, title: String(title), accessLevel: Access.unrestricted, generatedAtTime: WRITTEN });
			const person = (id: string, title: number) => inTestStep("1", () => version(id, title));
			const turnAt = (ceiling: Visibility) => (id: string, title: number) =>
				runInCall(callerAt({ held: [EVERY_ACTION], principal: undefined, turn: { ceiling, agents: [TURN_MODEL] } }), () => inTestStep("2", () => version(id, title)));
			const [model, privately] = [turnAt(Access.unrestricted), turnAt(Access.confidential)];
			const versions = { person: [person], model: [model], between: [person, model, person], "private-turn": [privately] };
			for (const [id, writers] of Object.entries(versions)) for (const [n, write] of writers.entries()) await write(id, n);
			const verdictsAt = async (level: Visibility) => {
				const verdicts: Record<string, string> = {};
				for (const id of Object.keys(versions)) {
					const checked = await runInCall(callerAt({ held: [readAction(level)], principal: undefined }), () =>
						instanceChecked({ reasoner: reasoner(), store, domains, records: UNSERVED_RECORDS }, { persistedAs: DRAFT, id }, MODEL_DERIVED),
					);
					verdicts[id] = ClaimProductsSchema.parse(checked.products).claim.verdict;
				}
				return verdicts;
			};
			const { proved, unknown } = VERDICT;
			expect(await verdictsAt(Access.confidential)).toEqual({ person: unknown, model: proved, between: proved, "private-turn": proved });
			expect(await verdictsAt(Access.unrestricted)).toEqual({ person: unknown, model: proved, between: proved, "private-turn": unknown });
			await done?.();
		});
	});
}
