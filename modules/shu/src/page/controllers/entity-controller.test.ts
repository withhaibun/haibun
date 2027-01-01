import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { annotationListOf, Access } from "@haibun/core/lib/domains/resources.js";
// @vitest-environment jsdom
/** The per-view handle to one individual: it relays the store's view to its host on open, on a live change, and on a
 *  re-resolve, and stops relaying for an individual it has released or a host that has disconnected. */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { LitElement } from "lit";
import { EntityController } from "./entity-controller.js";
import type { TEntityView } from "../domains/entity.js";
import { setupShuTest, makeEntityDispatch, type TShuTestHandle } from "../../test/setup.js";
import type { TEvent } from "../ports.js";
import { endPage } from "../adapters/page-held.js";
import { LOAD_STATUS } from "../domains/load.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";

const quadEvent = (subject: string, predicate: string, object: unknown): TEvent =>
	quadObservation(`${subject}.q`, 1, [{ accessLevel: Access.confidential, subject, predicate, object, namedGraph: "Email", timestamp: 1 }]) as unknown as TEvent;

class TestHost extends LitElement {
	views: TEntityView[] = [];
	entity = new EntityController(this, (v) => this.views.push(v));
}
if (!customElements.get("test-entity-host")) customElements.define("test-entity-host", TestHost);

describe("EntityController", () => {
	let handle: TShuTestHandle;
	let annotationCalls: number;
	beforeEach(() => {
		endPage();
		annotationCalls = 0;
		handle = setupShuTest({
			dispatch: makeEntityDispatch({
				entity: () => ({
					vertex: { "@id": "e1", subject: "Hi" },
					edges: [],
					incomingCount: { total: 0, saturated: false },
					stale: { invalidation: null },
					corrected: { correction: null },
					modelDerived: { verdict: VERDICT.refuted },
					taskStates: { tasks: [] },
				}),
				annotations: () => {
					annotationCalls++;
					return annotationListOf([]);
				},
			}),
		});
	});
	afterEach(() => handle.teardown());

	const mount = (): TestHost => {
		const el = document.createElement("test-entity-host") as TestHost;
		document.body.appendChild(el);
		return el;
	};

	/** Emits a change of the individual, and resolves once a host that holds the individual was relayed it. */
	const relayedToAnother = async (): Promise<void> => {
		const holding = mount();
		await holding.entity.open("Email", "e1");
		handle.emit(quadEvent("e1", "subject", "Updated"));
		await vi.waitFor(() => expect(holding.views.at(-1)?.entity?.vertex.subject).toBe("Updated"));
	};

	it("relays the resolved view to its host once the individual has settled", async () => {
		const el = mount();
		await el.entity.open("Email", "e1");
		const last = el.views.at(-1);
		expect(last?.status).toBe(LOAD_STATUS.COMPLETED);
		expect(last?.entity?.vertex.subject).toBe("Hi");
	});

	it("relays a live change to the individual it holds", async () => {
		const el = mount();
		await el.entity.open("Email", "e1");
		const before = el.views.length;
		handle.emit(quadEvent("e1", "subject", "Updated"));
		await vi.waitFor(() => expect(el.views.length).toBeGreaterThan(before));
		expect(el.views.at(-1)?.entity?.vertex.subject).toBe("Updated");
	});

	it("does not re-render on a live change to an individual it does not hold", async () => {
		const el = mount();
		await el.entity.open("Email", "e1");
		const before = el.views.length;
		handle.emit(quadEvent("e2", "subject", "Other"));
		handle.emit(quadEvent("e1", "subject", "Updated"));
		await vi.waitFor(() => expect(el.views.at(-1)?.entity?.vertex.subject).toBe("Updated"));
		expect(el.views.length, "one relay, of the individual it holds").toBe(before + 1);
	});

	it("re-resolves the held individual's annotations on request", async () => {
		const el = mount();
		await el.entity.open("Email", "e1");
		const before = annotationCalls;
		el.entity.refreshAnnotations();
		await vi.waitFor(() => expect(annotationCalls).toBe(before + 1));
	});

	it("doesn't take further updates for an individual it has released", async () => {
		const el = mount();
		await el.entity.open("Email", "e1");
		el.entity.release();
		const before = el.views.length;
		await relayedToAnother();
		expect(el.views.length).toBe(before);
	});

	it("stops relaying once its host disconnects", async () => {
		const el = mount();
		await el.entity.open("Email", "e1");
		el.remove();
		const before = el.views.length;
		await relayedToAnother();
		expect(el.views.length).toBe(before);
	});
});
