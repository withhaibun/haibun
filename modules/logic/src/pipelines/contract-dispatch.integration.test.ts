/**
 * Dispatch checks a call against its step's contract: its `requires` before the action runs, over the records its arguments name
 * and the records a derivation of its arguments names, which the check reads from the store, and its `states` over the products.
 * A statement that isn't proved refuses the call: the action doesn't run where `requires` refuses it, the products aren't kept
 * where `states` refuses them, since the step fails, the step's record holds the facts each check read, from which a why requests
 * EYE's proof, and the refusal names the statement, its verdict and
 * the triple that determined it. Dispatch writes the products of a call whose contract holds, and doesn't write the products of a refused call. A products write
 * that `create` names is refused where the store holds the record, whatever fields it states.
 */
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { recordTime } from "@haibun/core/lib/actuality/domains/record-time.js";
import { AStepper, type IHasCycles, type IStepperCycles, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { CHECK_NAMESPACE, CONTRACT_CHECK, derived, doesntHold, field, holds, parameter, PRODUCTS } from "@haibun/core/lib/steps/domains/contract.js";
import { refDomainKey } from "@haibun/core/lib/domains/domains.js";
import { DEF_PROTO_OPTIONS, failWithDefaults } from "@haibun/core/lib/test/lib.js";
import { actionOKWithProducts } from "@haibun/core/lib/domains/util.js";
import { CONTINUE_AFTER_ERROR, RECORDED_STATUS, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { Access, LinkRelations, recordsAt, SEQ_PATH_LABEL, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { WRITE_VERB } from "@haibun/core/lib/records/domains/unit.js";
import { CONTRACT_STATE, SEQ_PATH_FIELD, stepLine } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { ALLOWS_ACTION, GRANT, GrantSchema, REVOKED_GRANT } from "@haibun/core/lib/test/contract-grants.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import LogicStepper from "../logic-stepper.js";
import { reasoner } from "../root.js";
import { derivationOfRecord } from "./registry-reads.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";

/** The grants a line names, by name. */
const GRANTS: Record<string, Record<string, string>> = {
	held: { id: "urn:grant:held", accessLevel: Access.confidential, generatedAtTime: "2026-10-01T00:00:00Z", allowedAction: "read" },
	revoked: { id: "urn:grant:revoked", accessLevel: Access.confidential, generatedAtTime: "2026-10-01T00:00:00Z", allowedAction: "read", revoked: "2026-11-01T00:00:00Z" },
};
const GRANT_DOMAIN = "contract-grant";
const HELD_GRANT_DOMAIN = "contract-held-grant";
const DELEGATION_DOMAIN = "contract-delegation";
/** A delegation's fields: when it was made, and the action it allows. */
const DelegationSchema = GrantSchema.pick({ id: true, accessLevel: true, generatedAtTime: true, allowedAction: true });
/** The stored type of a delegation, which dispatch writes. */
const DELEGATION_LABEL = "ContractDelegation";
const ACTIONS = ["read", "write"];
const ACTION_DOMAIN = "contract-action";
const GRANT_NAME_DOMAIN = "contract-grant-name";
declare module "@haibun/core/lib/domains/domains.js" {
	interface DomainTypes {
		[GRANT_DOMAIN]: z.output<typeof GrantSchema>;
		[ACTION_DOMAIN]: string;
		[GRANT_NAME_DOMAIN]: string;
	}
}
/** The id of the grant a line names by its name. */
const grantNamed = (name: string): string => `urn:grant:${name}`;

/** Delegates a grant: a delegation from a grant that isn't revoked, which allows the action the line names. */
class Delegating extends AStepper implements IHasCycles {
	description = "Delegates from a grant under a contract that requires the grant isn't revoked and states the delegation allows the action.";
	ran: string[] = [];
	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({
					selectors: [GRANT_DOMAIN],
					schema: GrantSchema,
					description: "A grant a line names",
					written: true,
					coerce: (proto) => GrantSchema.parse(GRANTS[String(proto.value)]),
				}),
				declareDomain({ selectors: [HELD_GRANT_DOMAIN], ...GRANT, description: "A grant the store holds" }),
				declareDomain({
					selectors: [DELEGATION_DOMAIN],
					schema: DelegationSchema,
					description: "A delegation from a grant",
					topology: {
						persistedAs: DELEGATION_LABEL,
						identity: MADE_HERE,
						writtenByEngine: ["Delegating-delegate"],
						accessLevel: Access.confidential,
						id: "id",
						properties: { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel, allowedAction: LinkRelations.ALLOWED_ACTION.rel },
					},
				}),
				declareDomain({ selectors: [ACTION_DOMAIN], schema: z.enum(ACTIONS), values: ACTIONS, description: "An action a delegation allows" }),
				declareDomain({ selectors: [GRANT_NAME_DOMAIN], schema: z.enum(Object.keys(GRANTS)), values: Object.keys(GRANTS), description: "The name of a grant" }),
			],
			relations: [REVOKED_GRANT, ALLOWS_ACTION],
		}),
	};
	steps = declareSteps({
		hold: {
			description: TEST_STEP,
			gwta: `hold grant {grant: ${GRANT_DOMAIN}}`,
			contract: { products: HELD_GRANT_DOMAIN, written: WRITE_VERB.create },
			action: ({ grant }) => Promise.resolve(actionOKWithProducts(grant)),
		},
		delegate: {
			description: TEST_STEP,
			gwta: `delegate {action: ${ACTION_DOMAIN}} from {grant: ${refDomainKey(HELD_GRANT_DOMAIN)}}`,
			contract: {
				products: DELEGATION_DOMAIN,
				written: WRITE_VERB.create,
				requires: [doesntHold(REVOKED_GRANT, parameter("grant"))],
				states: [holds(ALLOWS_ACTION, PRODUCTS, parameter("action"))],
				complete: [field(GRANT, "revoked")],
			},
			action: ({ action }) => {
				this.ran.push(action);
				return Promise.resolve(
					actionOKWithProducts({ id: `urn:delegation:${action}`, accessLevel: Access.confidential, allowedAction: "read", generatedAtTime: recordTime(this.getWorld()) }),
				);
			},
		},
		delegateFromNamed: {
			description: TEST_STEP,
			gwta: `delegate {action: ${ACTION_DOMAIN}} under the grant named {name: ${GRANT_NAME_DOMAIN}}`,
			contract: {
				products: DELEGATION_DOMAIN,
				written: WRITE_VERB.create,
				requires: [doesntHold(REVOKED_GRANT, derived(GRANT, grantNamed, parameter("name")))],
				complete: [field(GRANT, "revoked")],
			},
			action: ({ action }) => {
				this.ran.push(action);
				return Promise.resolve(
					actionOKWithProducts({ id: `urn:delegation:named:${action}`, accessLevel: Access.confidential, allowedAction: "read", generatedAtTime: recordTime(this.getWorld()) }),
				);
			},
		},
	});
}

/** Runs `lines` as features, each after the last fails, and returns their step records and the delegations the store holds. */
async function ran(lines: readonly string[]) {
	const options = { ...DEF_PROTO_OPTIONS, options: { ...DEF_PROTO_OPTIONS.options, [CONTINUE_AFTER_ERROR]: true } };
	const { world } = await failWithDefaults(
		lines.map((content, n) => ({ path: `/features/f${n}`, content })),
		[Haibun, Delegating, LogicStepper],
		options,
	);
	const steps = await readUpTo(world.shared.getStore(), { accessLevel: AccessQuery.all, label: SEQ_PATH_LABEL }, MAX_PAGE_ROWS);
	const written = await readUpTo(world.shared.getStore(), { accessLevel: AccessQuery.all, label: DELEGATION_LABEL }, MAX_PAGE_ROWS);
	return { world, steps, written, record: (line: string) => steps.filter((step) => step[SEQ_PATH_FIELD.stepText] === line) };
}

describe("dispatch's check of a call against its step's contract", () => {
	it("runs a call whose contract holds and writes its products, refuses one whose `requires` doesn't before its action and one whose `states` doesn't over its products, and doesn't write the products of either", {
		timeout: 120_000,
	}, async () => {
		const [fromHeld, fromRevoked, writeFromHeld, fromNamedRevoked] = [
			`delegate read from "${GRANTS.held?.id}"`,
			`delegate read from "${GRANTS.revoked?.id}"`,
			`delegate write from "${GRANTS.held?.id}"`,
			"delegate read under the grant named revoked",
		];
		const { world, written, record: records } = await ran([`hold grant held\nhold grant revoked\n${fromHeld}`, fromRevoked, writeFromHeld, fromNamedRevoked]);
		const record = (line: string) => records(line)[0];
		expect(record(fromHeld)?.[SEQ_PATH_FIELD.error]).toBeUndefined();
		expect(record(fromHeld)?.[SEQ_PATH_FIELD.actionStatus]).toBe(RECORDED_STATUS.completed);
		const held = record(fromHeld);
		expect(held === undefined ? undefined : stepLine(held).contract, "the record of a call whose contract holds states it").toBe(CONTRACT_STATE.holds);
		const why = async (step: Record<string, unknown> | undefined) =>
			(await derivationOfRecord(world, world.runtime.steppers ?? [], reasoner(), { persistedAs: SEQ_PATH_LABEL, id: String(step?.[SEQ_PATH_FIELD.id]) })).frames.map(
				({ dl }) => dl,
			);
		expect(await why(held), "the why requests the proof of each check, and concludes the statement its contract states").toContain("allows_action(urn:delegation:read, read)");
		const required = record(fromRevoked);
		expect(required?.[SEQ_PATH_FIELD.error], "the check reads the held grant the line names").toContain(
			"The call is refused before its action runs: its contract requires that not that grant is revoked, which is refuted",
		);
		expect(required?.[SEQ_PATH_FIELD.verdict], "the call didn't run, so its own statement is unknown, whatever its contract's check found").toBe(VERDICT.unknown);
		const refutedBy = await why(required);
		expect(refutedBy, "EYE's proof of the refused check concludes the revocation").toContain("revoked_grant(urn:grant:revoked)");
		expect(refutedBy.join("\n"), "and lists the held grant's revocation among its assumptions").toContain("2026-11-01T00:00:00Z");
		world.runtime.records = recordsAt("https://moved.example");
		expect(await why(required), "a why reads the check's records under the namespace the check states, whatever origin the instance has since").toEqual(refutedBy);
		expect(record(fromNamedRevoked)?.[SEQ_PATH_FIELD.error], "the check reads the held grant a derivation of the line's name names").toContain(
			"its contract requires that not that TestGrant:grantNamed(name) is revoked, which is refuted",
		);
		const stated = record(writeFromHeld);
		expect(stated?.[SEQ_PATH_FIELD.error]).toContain("The call's products are refused and aren't kept: its contract states that products allows action, which is unknown");
		expect(stated?.[SEQ_PATH_FIELD.actionStatus], "the step whose products are refused fails").toBe(RECORDED_STATUS.failed);
		expect(stated?.[SEQ_PATH_FIELD.contract], "the refused record holds the facts of both checks").toContain(`<${CHECK_NAMESPACE}${CONTRACT_CHECK.states}>`);
		const delegating = world.runtime.steppers?.find((stepper) => stepper instanceof Delegating);
		expect((delegating as Delegating).ran, "the refused call's action doesn't run").toEqual(["read", "write"]);
		expect(
			written.map(({ id }) => id),
			"dispatch writes the delegation whose contract holds, and not the one whose products are refused",
		).toEqual(["urn:delegation:read"]);
	});

	it("refuses a create of products whose record the store holds, though the products state the same fields", { timeout: 120_000 }, async () => {
		const line = `delegate read from "${GRANTS.held?.id}"`;
		const { written, record } = await ran([`hold grant held\n${line}`, line]);
		const refused = record(line).filter((step) => step[SEQ_PATH_FIELD.actionStatus] === RECORDED_STATUS.failed);
		expect(
			record(line)
				.map((step) => step[SEQ_PATH_FIELD.actionStatus])
				.sort(),
			"the second create of the held record fails",
		).toEqual([RECORDED_STATUS.completed, RECORDED_STATUS.failed].sort());
		expect(refused[0]?.[SEQ_PATH_FIELD.error]).toContain("urn:delegation:read");
		expect(written.map(({ id }) => id)).toEqual(["urn:delegation:read"]);
	});
});
