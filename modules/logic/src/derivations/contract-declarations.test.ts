/**
 * The declarations check refuses a contract whose terms the registry doesn't list: a relation the steppers don't declare, a statement
 * whose arguments don't match its relation's arity, a parameter the pattern doesn't name, a field that the declared types don't hold, a
 * change of a relation that statements don't name, and a relation whose sentences don't parse back to their statements' terms.
 */
import { MAKER } from "@haibun/core/lib/domains/domain-topology.js";
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { AStepper, type IHasCycles, type IStepperCycles, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { doesntHold, field, holds, parameter, PRINCIPAL, recordChange, relationChange, type TRelation, type TStepContract } from "@haibun/core/lib/steps/domains/contract.js";
import { Access, EDGE, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { actionOK } from "@haibun/core/lib/domains/util.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { fromJsonText } from "@haibun/core/lib/domains/json-text.js";
import {
	ARITY,
	contractFindings,
	relationFindings,
	UNDECLARED_FIELD,
	UNDECLARED_RELATION,
	UNNAMED_PARAMETER,
	UNPARSED_SENTENCE,
	UNSTATED_RELATION,
	UNDECLARED_RECORD_CHANGE,
} from "./contract-declarations.js";
import { sentenceTerm, statementSentence, statementTerm } from "@haibun/core/lib/steps/derivations/predicate-registry.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { EXPR } from "@haibun/core/lib/steps/domains/statement-ast.js";

const GrantSchema = z.object({ id: z.string(), revoked: z.string() });
/** The edge field of a grant to the grant it is held under, which its schema doesn't hold. */
const HELD_BY = "heldBy";
const GRANT = declareDomain({
	selectors: ["grant"],
	schema: fromJsonText(GrantSchema),
	description: "A grant a holder acts under",
	topology: {
		persistedAs: "Grant",
		identity: MADE_HERE,
		id: "id",
		accessLevel: Access.confidential,
		properties: { id: LinkRelations.IDENTIFIER.rel },
		edges: { [HELD_BY]: { range: "Grant", rel: LinkRelations.FROM_ACTOR.rel, maker: MAKER.source } },
	},
});
const REVOKED: TRelation = { name: "revoked_grant", phrase: "{grant} is revoked", rules: "" };
const CONTROLS: TRelation = { name: "controls", phrase: "{principal} controls {grant}", rules: "" };
const UNDECLARED: TRelation = { name: "undeclared", phrase: "{grant} is undeclared", rules: "" };

/** A stepper that declares a grant type, the relation `revoked_grant`, and one step with `contract`. */
const declaring = (contract: TStepContract): AStepper =>
	new (class Declaring extends AStepper implements IHasCycles {
		description = "Declares a step with the contract a case states.";
		cycles: IStepperCycles = { getConcerns: () => ({ domains: [GRANT], relations: [REVOKED] }) };
		steps = declareSteps({ revoke: { description: TEST_STEP, gwta: "revoke {grant: grant}", contract, action: async () => actionOK() } });
	})();

describe("the declarations check of contracts", () => {
	it("holds a contract whose relations, parameters and fields the registry lists, a field of a schema that reads JSON text and a changed edge field among them", () => {
		const changes = [
			field({ schema: GrantSchema, topology: GRANT.topology }, "revoked"),
			{ persistedAs: GRANT.topology.persistedAs, key: HELD_BY },
			relationChange(EDGE.mentions),
			recordChange(GRANT.topology.persistedAs),
		];
		expect(contractFindings([declaring({ requires: [doesntHold(REVOKED, parameter("grant"))], changes })])).toEqual([]);
	});

	it("refuses each term the registry doesn't list", () => {
		const refused: [TStepContract, string][] = [
			[{ states: [holds(UNDECLARED, parameter("grant"))] }, UNDECLARED_RELATION],
			[{ requires: [holds(REVOKED, parameter("grant"), PRINCIPAL)] }, ARITY],
			[{ requires: [holds(REVOKED, parameter("door"))] }, UNNAMED_PARAMETER],
			[{ changes: [{ persistedAs: "Grant", key: "expired" }] }, UNDECLARED_FIELD],
			[{ requires: [holds(REVOKED, { persistedAs: "Grant", key: HELD_BY })] }, UNDECLARED_FIELD],
			[{ complete: [{ persistedAs: "Grant", key: "expired" }] }, UNDECLARED_FIELD],
			[{ changes: [relationChange("expired")] }, UNSTATED_RELATION],
			[{ changes: [recordChange("Lease")] }, UNDECLARED_RECORD_CHANGE],
		];
		for (const [contract, finding] of refused)
			expect(
				contractFindings([declaring(contract)]).map(({ finding: found }) => found.split(" (")[0]),
				finding,
			).toEqual([finding]);
	});

	it("holds a relation whose sentences parse back to their statements' terms, and refuses one whose phrases another's parse or that name other places", () => {
		expect(relationFindings([REVOKED, UNDECLARED]), "each sentence, held or not, parses to its own term").toEqual([]);
		const shadowed: TRelation = { ...UNDECLARED, name: "shadowed", phrase: REVOKED.phrase };
		const negating: TRelation = { ...UNDECLARED, name: "negating", phrase: "not that {grant} pass" };
		expect(relationFindings([REVOKED, shadowed, negating])).toEqual([
			{ method: "shadowed", finding: UNPARSED_SENTENCE },
			{ method: "negating", finding: UNPARSED_SENTENCE },
		]);
	});

	it("renders a negated statement inside the didn't combinator, and parses it back to its negated term", () => {
		const negated = doesntHold(REVOKED, parameter("grant"));
		expect(statementSentence(negated)).toBe("not that grant is revoked");
		expect(sentenceTerm([REVOKED], statementSentence(negated))).toEqual(statementTerm(negated));
	});

	it("reads each quoted place of a negated sentence that starts and ends with one", () => {
		const places = sentenceTerm([CONTROLS], 'not that "a key" controls "a grant"')?.args.map(({ name, expr }) => [name, expr]);
		expect(places).toEqual([
			["principal", { kind: EXPR.literal, text: "a key" }],
			["grant", { kind: EXPR.literal, text: "a grant" }],
		]);
	});
});
