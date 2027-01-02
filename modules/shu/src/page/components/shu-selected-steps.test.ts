// @vitest-environment jsdom
/** Several selected records offer the calls that each of them offers, and one value a reader fills makes the call for every record in turn. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CALL_INVOKE } from "@haibun/core/lib/domains/index-view.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { WAYPOINT_ENSURE_METHOD, WAYPOINT_OUTCOME_PARAM, WaypointCallSchema, waypointParams } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { catalogOf, declareRegistry } from "../../test/catalog-fixture.js";
import { callFormIn, mounted, refusalsIn, setupShuTest, stateInline, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { SHU_EVENT } from "../../domains/elements.js";
import { selectAllSaid, selectedSaid, ShuSelectedSteps } from "./shu-selected-steps.js";

const MAIL = "Mail";
const TAG = "tag {label} {id} as {concept}";
/** The link by which the record `id` offers the waypoint `waypoint`, whose input `input` a reader fills. */
const offering = (id: string, waypoint: string, input: string) => ({
	method: WAYPOINT_ENSURE_METHOD,
	params: waypointParams(waypoint, { label: MAIL, id }),
	summary: waypoint,
	invoke: CALL_INVOKE.inline,
	waypointFills: { input },
});
const mail = (id: string, links: Record<string, unknown> = {}) => ({ "@id": recordIri(MAIL, id), "@type": MAIL, id, _links: { tag: offering(id, TAG, "concept"), ...links } });

describe("<shu-selected-steps>", () => {
	let page: TShuTestHandle;
	/** The record each call named, in order. */
	const called: string[] = [];
	/** The record whose call the site refuses once. */
	let refused: string | undefined;
	beforeEach(() => {
		called.length = 0;
		refused = undefined;
		page = setupShuTest({
			dispatch: (_method, params) => {
				const call = WaypointCallSchema.parse((params as Record<string, unknown>)[WAYPOINT_OUTCOME_PARAM]);
				const { id, concept } = call.params;
				if (id === refused) {
					refused = undefined;
					throw new Error(`${id} isn't tagged`);
				}
				called.push(`${id} as ${concept}`);
				return {};
			},
		});
		const concerns = catalogOf({ types: [MAIL] });
		const { steps, domains } = stepsShown(
			[
				{
					method: WAYPOINT_ENSURE_METHOD,
					stepperName: "WayfareStepper",
					stepName: "ensure",
					pattern: "ensure {outcome}",
					description: "Ensures a waypoint.",
					paramDomains: { outcome: "statement" },
				},
			],
			{},
			concerns,
		);
		declareRegistry({ steps, domains, concerns, predicates: [] });
	});
	afterEach(() => page.teardown());

	const selecting = async (records: Array<ReturnType<typeof mail>>, listed = records.length) => {
		const el = new ShuSelectedSteps();
		Object.assign(el, { records, listed });
		await mounted(el);
		return {
			el,
			line: () => el.shadowRoot?.querySelector(".calls"),
			calls: () => [...(el.shadowRoot?.querySelectorAll<HTMLElement>(concernSelector({ concern: SHU_CONCERNS["selected-step"] })) ?? [])],
		};
	};

	it("states how many records are selected, offers the calls that each offers, and offers to select every listed one", async () => {
		const move = { move: offering("m1", "move {label} {id} to {into}", "into") };
		const { el, line, calls } = await selecting([mail("m1", move), mail("m2")], 5);
		expect(
			calls().map((call) => call.dataset.concernKey),
			"a call that one of them doesn't offer isn't offered",
		).toEqual(["tag"]);
		expect(line()?.textContent).toContain(selectedSaid(2));
		const all = vi.fn();
		el.addEventListener(SHU_EVENT.SELECT_ALL, all);
		const control = el.shadowRoot?.querySelector<HTMLElement>(concernSelector({ concern: SHU_CONCERNS["select-all"] }));
		expect(control?.textContent).toBe(selectAllSaid(5));
		control?.click();
		expect(all).toHaveBeenCalledOnce();
		expect((await selecting([mail("m1")])).calls(), "one record's calls show on its own card").toEqual([]);
	});

	it("makes the call for each record in turn, and after a refusal makes only the calls that weren't made, for the records then selected", async () => {
		refused = "m2";
		const { el, calls } = await selecting([mail("m1"), mail("m2"), mail("m3")]);
		calls()[0]?.click();
		await el.updateComplete;
		await stateInline(el, "trip");
		await vi.waitFor(() => expect(refusalsIn(callFormIn(el) as HTMLElement)).toMatchObject([{ error: "m2 isn't tagged" }]));
		expect(called).toEqual(["m1 as trip"]);
		el.records = [mail("m1"), mail("m2"), mail("m4")];
		await el.updateComplete;
		await stateInline(el, "trip");
		await vi.waitFor(() => expect(called).toEqual(["m1 as trip", "m2 as trip", "m4 as trip"]));
	});
});
