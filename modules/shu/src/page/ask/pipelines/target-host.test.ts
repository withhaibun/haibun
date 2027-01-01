import { describe, expect, it } from "vitest";
import { Access, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { CONVERSATION_MODEL_CLASS } from "@haibun/core/lib/conversation/domains/conversation-names.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { ConcernCatalogModel } from "@haibun/core/lib/records/derivations/concern-type.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { EDGE_DIRECTION } from "@haibun/core/lib/quad-types.js";
import { persistedTypeDefinition } from "../../../test/setup.js";
import { CONVERSE_LINKS } from "../components/chat-pane.test-fake.js";
import type { rowsOnSite } from "../../controllers/read-controller.js";
import { targetHost } from "./target-host.js";

const [MODELS, PROVIDERS] = ["AskingModel", "ModelProvider"];
const PROVIDED = { provider: { range: PROVIDERS, rel: LinkRelations.CONTEXT.rel } };
const catalogOf = (edges: typeof PROVIDED | Record<string, never>) =>
	new ConcernCatalogModel(
		buildConcernCatalog(
			mapDefinitionsToDomains(
				[persistedTypeDefinition(MODELS, { edges, subClassOf: CONVERSATION_MODEL_CLASS, links: CONVERSE_LINKS }), persistedTypeDefinition(PROVIDERS)],
				resolveOrigin,
			),
			[],
		),
	);
const TARGET = { persistedAs: MODELS, id: "claude:a-model" };
/** A site that holds the model, which names the provider "claude", and the provider's record where `provider` states one. */
const siteOf = (provider?: Record<string, unknown>): typeof rowsOnSite =>
	((query: { label?: string }) =>
		Promise.resolve(
			query.label === MODELS
				? [{ _edges: [{ type: "provider", direction: EDGE_DIRECTION.out, target: { "@id": "claude", "@type": PROVIDERS } }] }]
				: provider === undefined
					? []
					: [{ id: "claude", answered: true, models: 1, ...provider }],
		)) as unknown as typeof rowsOnSite;

describe("the host a question is sent to", () => {
	it("is the one the model's provider states, by its record, with the records it is sent", async () => {
		expect(await targetHost(catalogOf(PROVIDED), siteOf({ host: "api.cloud.example", receives: Access.confidential }), TARGET)).toEqual({
			record: { persistedAs: PROVIDERS, id: "claude" },
			said: "api.cloud.example",
			receives: Access.confidential,
		});
	});

	it("is named by its provider where that states no host, as one whose models respond in the instance's own process", async () => {
		expect(await targetHost(catalogOf(PROVIDED), siteOf({ receives: Access.confidential }), TARGET)).toMatchObject({ said: "claude", receives: Access.confidential });
	});

	it("is sent unrestricted records alone where its provider doesn't state what it receives, isn't read, or isn't declared", async () => {
		expect((await targetHost(catalogOf(PROVIDED), siteOf({}), TARGET)).receives).toBe(Access.unrestricted);
		expect(await targetHost(catalogOf(PROVIDED), siteOf(), TARGET)).toEqual({ record: TARGET, said: TARGET.id, receives: Access.unrestricted });
		expect(await targetHost(catalogOf({}), siteOf(), TARGET)).toEqual({ record: TARGET, said: TARGET.id, receives: Access.unrestricted });
	});
});
