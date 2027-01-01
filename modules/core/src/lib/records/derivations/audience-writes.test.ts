import { describe, expect, it } from "vitest";
import { Access, LinkRelations } from "../../domains/resources.js";
import { EDGE_TARGET } from "./edge-declarations.js";
import { audienceWrites, writeOnlyToAudience } from "./audience-writes.js";
import type { TPart, TUnitEdge } from "./unit-parts.js";

const AUD_A = "urn:group:a";
const AUD_B = "urn:group:b";
const OWNED_REL = "ownsBody";
const LINK_REL = "citesNote";

const edge = (rel: string, label: string, id: string): TUnitEdge => ({ rel, label, id, target: EDGE_TARGET.held, replaces: false });
const partOf = (id: string, edges: readonly TUnitEdge[], label = "Note"): TPart => ({ label, id, fields: { accessLevel: Access.confidential }, edges });
const owns = (_label: string, rel: string): boolean => rel === OWNED_REL;

describe("audienceWrites", () => {
	const PART_SPECS: ReadonlyArray<{ name: string; label: string; edges: readonly TUnitEdge[]; validFor: ReadonlySet<string> }> = [
		{ name: "no-edges", label: "Note", edges: [], validFor: new Set([AUD_A, AUD_B]) },
		{ name: "aud-a", label: "Note", edges: [edge(LinkRelations.AUDIENCE.rel, "Group", AUD_A)], validFor: new Set([AUD_A]) },
		{ name: "aud-b", label: "Note", edges: [edge(LinkRelations.AUDIENCE.rel, "Group", AUD_B)], validFor: new Set([AUD_B]) },
		{ name: "owned", label: "Email", edges: [edge(OWNED_REL, "Body", "body-1")], validFor: new Set([AUD_A, AUD_B]) },
		{ name: "non-owned", label: "Note", edges: [edge(LINK_REL, "Note", "note-ref")], validFor: new Set([AUD_A, AUD_B]) },
		{ name: "aud-a-and-owned", label: "Email", edges: [edge(LinkRelations.AUDIENCE.rel, "Group", AUD_A), edge(OWNED_REL, "Body", "body-2")], validFor: new Set([AUD_A]) },
		{ name: "aud-a-and-non-owned", label: "Note", edges: [edge(LinkRelations.AUDIENCE.rel, "Group", AUD_A), edge(LINK_REL, "Note", "note-ref-2")], validFor: new Set([AUD_A]) },
	];

	it("returns empty writes for an empty part list", () => {
		for (const audience of [AUD_A, AUD_B]) expect(audienceWrites([], audience, owns)).toEqual([]);
	});

	it("checks every single-part specification across audiences and owning edges", () => {
		for (const audience of [AUD_A, AUD_B]) {
			for (const spec of PART_SPECS) {
				const part = partOf(`p-${spec.name}`, spec.edges, spec.label);
				if (!spec.validFor.has(audience)) {
					expect(() => audienceWrites([part], audience, owns), `${audience} / ${spec.name}`).toThrow(writeOnlyToAudience(audience));
					continue;
				}
				const expectedOwned = spec.edges.filter((e) => e.rel === OWNED_REL).map((e) => ({ label: e.label, id: e.id }));
				expect(audienceWrites([part], audience, owns), `${audience} / ${spec.name}`).toEqual([{ label: part.label, id: part.id }, ...expectedOwned]);
			}
		}
	});

	it("checks every two-part batch combination across audiences and rejects any mismatching audience edge", () => {
		for (const audience of [AUD_A, AUD_B]) {
			for (const first of PART_SPECS) {
				for (const second of PART_SPECS) {
					const parts = [partOf(`p1-${first.name}`, first.edges, first.label), partOf(`p2-${second.name}`, second.edges, second.label)];
					if (!first.validFor.has(audience) || !second.validFor.has(audience)) {
						expect(() => audienceWrites(parts, audience, owns), `${audience} / ${first.name}+${second.name}`).toThrow(writeOnlyToAudience(audience));
						continue;
					}
					const expected = [
						...parts.map(({ label, id }) => ({ label, id })),
						...parts.flatMap((part) => part.edges.filter((e) => e.rel === OWNED_REL).map((e) => ({ label: e.label, id: e.id }))),
					];
					expect(audienceWrites(parts, audience, owns), `${audience} / ${first.name}+${second.name}`).toEqual(expected);
				}
			}
		}
	});

	it("applies owns per record label as well as relation name", () => {
		const emailPart = partOf("e-1", [edge(OWNED_REL, "Body", "b-1")], "Email");
		const notePart = partOf("n-1", [edge(OWNED_REL, "Body", "b-2")], "Note");
		const onlyEmailOwns = (label: string, rel: string) => label === "Email" && rel === OWNED_REL;
		expect(audienceWrites([emailPart, notePart], AUD_A, onlyEmailOwns)).toEqual([
			{ label: "Email", id: "e-1" },
			{ label: "Note", id: "n-1" },
			{ label: "Body", id: "b-1" },
		]);
	});
});
