/**
 * The claim each axiom line evaluates: an individual's membership in its classes, and a class's subsumption by those above it. A property's
 * frame, and that of a class the ontology entails under zero classes, carry a claim of their own only where a claim step checks it.
 */
import { describe, expect, it } from "vitest";
import { ONTOLOGY_FIELD } from "@haibun/core/lib/records/domains/ontology.js";
import { PROV_ENTITY } from "@haibun/core/lib/domains/vocabularies.js";
import { graphAxioms } from "../../../derivations/graph-axioms.js";
import { RPC_METHOD } from "../../../domains/elements.js";
import { frameClaim } from "./frame-claims.js";

const axioms = graphAxioms(
	{
		nodes: [
			{ id: "m1", type: "Email", properties: {} },
			{ id: "m2", type: "Email", properties: {} },
			{ id: "p1", type: "Person", properties: {} },
		],
		edges: [{ from: "m2", to: "m1", predicate: "inReplyTo", graph: "Email" }],
	},
	[{ subject: "Email", predicate: ONTOLOGY_FIELD.subClassOf, object: PROV_ENTITY }],
	(_type, edge) => edge,
);
const claimOf = (name: string) => {
	const frame = axioms.frames.find((one) => one.name === name);
	if (frame === undefined) throw new Error(`the axioms don't state ${name}`);
	return frameClaim(frame);
};

describe("frameClaim", () => {
	it("claims an individual is a member of the class its record asserts and of each class the ontology entails for it", () => {
		expect(claimOf("Individual m1")).toEqual({
			method: RPC_METHOD.INDIVIDUAL_IS_A,
			params: { address: { persistedAs: "Email", id: "m1" }, expression: `Email and ${PROV_ENTITY}` },
		});
		expect(claimOf("Individual p1")).toEqual({ method: RPC_METHOD.INDIVIDUAL_IS_A, params: { address: { persistedAs: "Person", id: "p1" }, expression: "Person" } });
	});
	it("claims every member of a class is a member of each class the ontology entails above it", () => {
		expect(claimOf("Class Email")).toEqual({ method: RPC_METHOD.EVERY_IS_A, params: { sub: "Email", sup: PROV_ENTITY } });
	});
	it("leaves a property's frame and a class the ontology entails under zero classes without a claim", () => {
		expect(claimOf("ObjectProperty inReplyTo")).toBeUndefined();
		expect(claimOf("Class Person")).toBeUndefined();
	});
});
