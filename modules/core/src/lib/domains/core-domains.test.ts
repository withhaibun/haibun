import { describe, expect, it } from "vitest";
import ResourcesStepper from "../../steps/resources-stepper.js";
import { earlDomainDefinitions } from "./earl.js";
import { seqPathDomainDefinition } from "../actuality/domains/seq-path.js";
import { TRACE_RECORD_DOMAINS } from "../actuality/domains/trace-records.js";
import { CORE_PERSISTED_DOMAINS, RANGES_PERSISTED_BY_OTHER_MODULES } from "./core-domains.js";
import { edgeRanges, isOpenRange, isPersisted, topologyEdges } from "./domain-topology.js";

describe("core's persisted record types", () => {
	it("hold every persisted type the resources stepper registers", () => {
		const registered = (new ResourcesStepper().cycles.getConcerns?.().domains ?? []).filter(({ topology }) => isPersisted(topology));
		const listed = new Set(CORE_PERSISTED_DOMAINS);
		expect(registered.filter((domain) => !listed.has(domain)).map(({ topology }) => topology?.persistedAs)).toEqual([]);
	});

	it("declare each edge's range as a persisted type or Resource", () => {
		const domains = [...(new ResourcesStepper().cycles.getConcerns?.().domains ?? []), ...earlDomainDefinitions, seqPathDomainDefinition, ...TRACE_RECORD_DOMAINS];
		const declared = domains.flatMap(({ topology }) => (isPersisted(topology) ? [topology] : []));
		const persisted = new Set([...declared.map(({ persistedAs }) => persistedAs), ...RANGES_PERSISTED_BY_OTHER_MODULES]);
		const unresolved = declared.flatMap((topology) =>
			Object.entries(topologyEdges(topology)).flatMap(([edge, def]) =>
				edgeRanges(def)
					.filter((range) => !persisted.has(range) && !isOpenRange(range))
					.map((range) => `${topology.persistedAs}.${edge} reaches ${range}`),
			),
		);
		expect(unresolved).toEqual([]);
	});
});
