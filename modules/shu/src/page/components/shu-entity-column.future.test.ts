// @vitest-environment jsdom
/** A record whose valid time is after the time cursor renders dimmed in the entity column, and moving the cursor past it
 *  renders it plain (CA4D11). */
import { declareCatalog } from "../../test/catalog-fixture.js";
import { describe, it, expect, beforeEach } from "vitest";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { TIME_SYNC_CLASS, SHU_TAG } from "../../domains/elements.js";
import { persistedTypeDefinition } from "../../test/setup.js";
import { timeCursor } from "../root.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";

const MADE_AT = "2026-03-01T12:00:00.000Z";
const BEFORE = Date.parse(MADE_AT) - 60_000;
const AFTER = Date.parse(MADE_AT) + 60_000;

/** Whether the column renders its record dimmed. */
const dimmed = (el: ShuEntityColumn): boolean => el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-details"]))?.classList.contains(TIME_SYNC_CLASS.FUTURE) === true;

describe("an entity column's record after the time cursor", () => {
	beforeEach(() => {
		timeCursor.set(null);
		declareCatalog(buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition("Widget", { properties: { name: LinkRelations.NAME.rel } })], resolveOrigin), []));
		if (!customElements.get(SHU_TAG.SPINNER)) customElements.define(SHU_TAG.SPINNER, class extends HTMLElement {});
	});

	it("renders dimmed while the cursor is before the record's valid time, and plain once the cursor passes it", async () => {
		const el = document.body.appendChild(new ShuEntityColumn());
		el.openProducts({ _type: "Widget", id: "w1", name: "a widget", generatedAtTime: MADE_AT });
		await el.updateComplete;
		expect(dimmed(el), "at the live edge a record isn't after the cursor").toBe(false);
		timeCursor.set(BEFORE);
		await el.updateComplete;
		expect(dimmed(el), "a record made after the cursor is dimmed").toBe(true);
		timeCursor.set(AFTER);
		await el.updateComplete;
		expect(dimmed(el), "a record made before the cursor is plain").toBe(false);
	});
});
