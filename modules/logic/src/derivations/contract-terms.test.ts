import { describe, expect, it } from "vitest";
import { DataFactory } from "n3";
import { ACTUALITY_PRINCIPAL, holds, PRINCIPAL, PRINCIPAL_RECORD, type TRelation } from "@haibun/core/lib/steps/domains/contract.js";
import { PRINCIPAL_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { statementTriple, type TDerive } from "./contract-terms.js";
import type { TN3List } from "./n3.js";

const { namedNode } = DataFactory;
const CONTROLLED: TRelation = { name: "controlled", phrase: "{principal} acts", rules: "" };
const KEY = "did:key:z6MkKey";
const unused: TDerive = () => {
	throw new Error("no derivation");
};
const individualOf = ({ label, id }: TRecordName) => namedNode(`urn:test:${label}/${encodeURIComponent(id)}`);
/** The term a statement of the principal holds in a call by `principal`. */
const principalTermOf = (argument: typeof PRINCIPAL, principal: string) =>
	(statementTriple({ parameters: {}, principal }, holds(CONTROLLED, argument), unused, individualOf).subject as TN3List).list[0];

describe("statementTriple", () => {
	it("states the principal by its IRI, which a field of IRIs holds", () => {
		expect(principalTermOf(PRINCIPAL, KEY)).toEqual(namedNode(KEY));
	});
	it("states PRINCIPAL_RECORD as the Principal record its DID names, which an edge to a Principal reaches", () => {
		expect(principalTermOf(PRINCIPAL_RECORD, KEY)).toEqual(individualOf({ label: PRINCIPAL_LABEL, id: KEY }));
	});
	it("states actuality acting as itself by its IRI under PRINCIPAL_RECORD", () => {
		expect(principalTermOf(PRINCIPAL_RECORD, ACTUALITY_PRINCIPAL)).toEqual(namedNode(ACTUALITY_PRINCIPAL));
	});
});
