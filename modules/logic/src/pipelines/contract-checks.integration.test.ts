/**
 * A call's check against statements of its step's contract, over the one rule set the relations of every contract generate. A
 * statement holds where the call's facts derive its triple, a negated statement where they don't, and the check returns the facts
 * it read, over which EYE proves the check where a why requests its proof.
 */
import { describe, expect, it } from "vitest";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import {
	CHECK_NAMESPACE,
	CHECK_READ,
	checkN3,
	CONTRACT_CHECK,
	doesntHold,
	field,
	holds,
	parameter,
	PRINCIPAL,
	PRODUCTS,
	type TStatement,
} from "@haibun/core/lib/steps/domains/contract.js";
import { runWritingOf } from "@haibun/core/lib/records/domains/engine-writes.js";
import { CONTROLS_GRANT, GRANT, REVOKED_GRANT, SHARES_ACTION } from "@haibun/core/lib/test/contract-grants.js";
import { declaredFieldIri } from "@haibun/core/lib/domains/hypermedia.js";
import { registerDomains } from "@haibun/core/lib/domains/domains.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { runReadingAt } from "@haibun/core/lib/domains/capability-context.js";
import { NODE_KEY, referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { recordTermsOf } from "./record-terms.js";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { logicEngine, reasoner } from "../root.js";
import { DERIVE, checkFrames, checkRecordsRefusal, checksIn, contractChecks, contractProofs } from "./contract-checks.js";
import { STATEMENT_REFERS_TO_PRODUCTS } from "../derivations/contract-terms.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";

/** A grant as a call states it: the node of a stored grant. */
const grant = (fields: Record<string, unknown>) => ({ [NODE_KEY.type]: GRANT.topology.persistedAs, ...fields });
const PARENT = grant({ id: "urn:cap:parent", allowedAction: "read", controller: "did:key:zHolder" });
const call = (parent: Record<string, unknown>, products?: Record<string, unknown>) => ({
	parameters: { parent },
	principal: "did:key:zHolder",
	...(products === undefined ? {} : { products }),
});

/** The field a negation of REVOKED_GRANT reads, which a contract states complete. */
const REVOKED_FIELD = field(GRANT, "revoked");

describe("a call's check against its contract's statements", () => {
	const world = getDefaultWorld();
	registerDomains(world, [[declareDomain({ selectors: ["test-grant"], ...GRANT, description: "A grant a call states" })]]);
	/** The IRI of the grant `id`, as the check names it. */
	const iris = recordTermsOf(world.domains, world.runtime.records).then(
		(terms) =>
			(id: string): string =>
				`<${terms.individualAt(`${GRANT.topology.persistedAs}:${id}`).value}>`,
	);
	const checking = logicEngine().then((engine) => contractChecks([SHARES_ACTION, REVOKED_GRANT, CONTROLS_GRANT], reasoner(), engine));
	const checks = checking.then((check) => (statements: readonly TStatement[], call: Parameters<typeof check>[2]) => check(world, { statements, complete: [REVOKED_FIELD] }, call));

	it("proves a statement the call's facts derive and a negation they don't, and returns the facts it read", { timeout: 60_000 }, async () => {
		const [check, iri] = [await checks, await iris];
		const checked = await check(
			[holds(SHARES_ACTION, parameter("parent"), PRODUCTS), doesntHold(REVOKED_GRANT, parameter("parent")), holds(CONTROLS_GRANT, PRINCIPAL, parameter("parent"))],
			call(PARENT, grant({ id: "urn:cap:child", allowedAction: "read" })),
		);
		expect(checked.verdicts.map(({ verdict }) => verdict)).toEqual([VERDICT.proved, VERDICT.proved, VERDICT.proved]);
		expect(checked.verdicts[0]?.decidedBy).toBe(`${DERIVE} ( ${iri("urn:cap:parent")} ${iri("urn:cap:child")} ) <urn:haibun:relation:shares_action> true .`);
		expect(checked.facts, "the facts state a grant's field by the IRI its type declares").toContain(
			`${iri("urn:cap:parent")} <${declaredFieldIri(GRANT.topology, "allowedAction")}> "read"`,
		);
	});

	it("states a link parameter as an IRI, which a rule compares with a field whose values are IRIs, and other text as a literal", { timeout: 60_000 }, async () => {
		const holder = "http://127.0.0.1/federation/actors/holder";
		const controlled = { parameters: { parent: grant({ ...PARENT, controller: holder }), holder } };
		const statements = [holds(CONTROLS_GRANT, parameter("holder"), parameter("parent"))];
		expect((await (await checks)(statements, { ...controlled, links: ["holder"] })).verdicts.map(({ verdict }) => verdict)).toEqual([VERDICT.proved]);
		expect(
			(await (await checks)(statements, controlled)).verdicts.map(({ verdict }) => verdict),
			"text that isn't declared a link is a literal",
		).toEqual([VERDICT.unknown]);
	});

	it("refutes a negation the call's facts derive, and EYE's proof of the check lists the facts, then the derivation", { timeout: 60_000 }, async () => {
		const iri = await iris;
		const checked = await (await checks)([doesntHold(REVOKED_GRANT, parameter("parent"))], call(grant({ ...PARENT, revoked: "2026-11-01T00:00:00Z" })));
		expect(checked.verdicts.map(({ verdict, decidedBy }) => [verdict, decidedBy])).toEqual([
			[VERDICT.refuted, `the call's facts derive ( ${iri("urn:cap:parent")} ) <urn:haibun:relation:revoked_grant> true .`],
		]);
		const proofs = await contractProofs([SHARES_ACTION, REVOKED_GRANT, CONTROLS_GRANT], reasoner(), checkN3(CONTRACT_CHECK.requires, checked.facts, world.runtime.records));
		const frames = await checkFrames(world.domains, proofs, { persistedAs: "SeqPath", id: "the-step" });
		expect(frames.assumptions.map(({ dl }) => dl).join("\n"), "the revocation the check read is an assumption").toContain("2026-11-01T00:00:00Z");
		expect(
			frames.assumptions.map(({ fact }) => fact),
			"the assumption states the revocation as a fact of the grant, which a passage can quote",
		).toContainEqual({ of: { persistedAs: GRANT.topology.persistedAs, id: "urn:cap:parent" }, value: "2026-11-01T00:00:00Z" });
		const revoked = frames.derived.find(({ dl }) => dl === "revoked_grant(urn:cap:parent)");
		expect(revoked?.name.split(" ")[0], "the selected triple is in the conclusion").toBe("conclusion");
		expect(revoked?.nodes, "the conclusion names the record it states, which the graph view highlights").toEqual(["urn:cap:parent"]);
	});

	it("refuses a stored check that doesn't state the namespace its facts name records under", () => {
		const check = `${CHECK_NAMESPACE}${CONTRACT_CHECK.requires}`;
		expect(() => checksIn(`<${check}> <${CHECK_READ}> { <urn:a> <urn:b> <urn:c> } .`)).toThrow(checkRecordsRefusal(check));
	});

	it("reads a statement the call's facts don't derive as unknown, since the open world doesn't read it as false", { timeout: 60_000 }, async () => {
		const checked = await (await checks)([holds(SHARES_ACTION, parameter("parent"), PRODUCTS)], call(PARENT, grant({ id: "urn:cap:child", allowedAction: "write" })));
		expect(checked.verdicts.map(({ verdict }) => verdict)).toEqual([VERDICT.unknown]);
	});

	it("reads a negation over a field the contract doesn't state complete as unknown, since its scope is open", { timeout: 60_000 }, async () => {
		const iri = await iris;
		const checked = await (await checking)(world, { statements: [doesntHold(REVOKED_GRANT, parameter("parent"))], complete: [] }, call(PARENT));
		expect(checked.verdicts.map(({ verdict, decidedBy }) => [verdict, decidedBy])).toEqual([
			[
				VERDICT.unknown,
				`the call's facts don't derive ( ${iri("urn:cap:parent")} ) <urn:haibun:relation:revoked_grant> true ., and the contract doesn't state ${declaredFieldIri(GRANT.topology, "revoked")} complete`,
			],
		]);
	});

	it("reads a negation about a grant that isn't held as unknown, and one above the caller's level in the same words", { timeout: 60_000 }, async () => {
		const check = await checks;
		const generatedAtTime = "2026-11-01T00:00:00.000Z";
		const [kept, absent] = ["kept", "absent"];
		await runWritingOf(GRANT.topology.persistedAs, () =>
			world.shared.getStore().merge({ [NODE_KEY.type]: GRANT.topology.persistedAs, id: kept, generatedAtTime, allowedAction: "read", accessLevel: Access.confidential }),
		);
		const unrevoked = async (id: string) => (await check([doesntHold(REVOKED_GRANT, parameter("parent"))], call(referenceTo(GRANT.topology.persistedAs, id)))).verdicts[0];
		expect((await unrevoked(kept))?.verdict, "the caller reads the grant, which states no revocation").toBe(VERDICT.proved);
		expect(await unrevoked(absent)).toMatchObject({ verdict: VERDICT.unknown, unheld: { id: absent } });
		const [ofPrivate, ofAbsent] = await runReadingAt(Access.unrestricted, async () => [await unrevoked(kept), await unrevoked(absent)]);
		expect(JSON.parse(JSON.stringify(ofPrivate).replaceAll(kept, absent)), "an unrestricted caller can't tell the two apart").toEqual(ofAbsent);
	});

	it("refuses a statement that names a value the call doesn't state", { timeout: 60_000 }, async () => {
		await expect((await checks)([holds(SHARES_ACTION, parameter("parent"), PRODUCTS)], call(PARENT))).rejects.toThrow(STATEMENT_REFERS_TO_PRODUCTS);
	});
});
