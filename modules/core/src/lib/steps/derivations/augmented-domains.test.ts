import { describe, expect, it } from "vitest";
import * as z from "zod";
import { Access, LinkRelations, isPersisted, type TDomainDefinition, type TIncomingTally } from "../../domains/resources.js";
import { actorResolversOf, assertActorResolvers, augmentedDomains } from "./augmented-domains.js";

const POST = "Post";
/** A Post another package declares, with a link and an index of its own. */
const POSTS: TDomainDefinition = {
	selectors: ["post"],
	description: "d",
	schema: z.object({ id: z.string() }),
	topology: {
		persistedAs: POST,
		accessLevel: Access.private,
		id: "id",
		properties: { id: LinkRelations.IDENTIFIER.rel },
		links: { reply: { method: "Posts-reply", param: "post", summary: "Reply", changedBy: [] } },
		index: { bodyPreviewChars: 200 },
	},
};
const LIKE = { method: "Likes-like", param: "post", summary: "Like", changedBy: [] };
const LIKES: TIncomingTally = {
	id: "likes",
	fromLabel: "Like",
	edgeRel: LinkRelations.TARGET.rel,
	label: "Likes",
	actorEdgeRel: LinkRelations.ATTRIBUTED_TO.rel,
	actorBy: "actorOfCaller",
};
const topologyOf = (definitions: TDomainDefinition[]) => {
	const topology = definitions[0]?.topology;
	if (!isPersisted(topology)) throw new Error("the case declares a Post");
	return topology;
};

describe("what a stepper adds to a type another package declares", () => {
	it("merges its links, tallies and index into the type, and leaves the declaration it adds to as it was", () => {
		const topology = topologyOf(
			augmentedDomains([POSTS], [{ stepperName: "Likes", augment: { [POST]: { links: { like: LIKE }, incomingTallies: [LIKES], index: { defaultLayout: "thread" } } } }]),
		);
		expect(Object.keys(topology.links ?? {})).toEqual(["reply", "like"]);
		expect(topology.incomingTallies).toEqual([LIKES]);
		expect(topology.index).toEqual({ bodyPreviewChars: 200, defaultLayout: "thread" });
		expect(topologyOf([POSTS]).incomingTallies, "the declaration it adds to").toBeUndefined();
	});

	it("refuses a type actuality doesn't declare, a link or a tally the type holds, and an index field the type states as another value", () => {
		expect(() => augmentedDomains([POSTS], [{ stepperName: "Likes", augment: { Boost: { links: { like: LIKE } } } }])).toThrow("Likes adds to the type Boost");
		expect(() => augmentedDomains([POSTS], [{ stepperName: "Likes", augment: { [POST]: { links: { reply: LIKE } } } }])).toThrow("claims the link reply");
		const twice = { stepperName: "Likes", augment: { [POST]: { incomingTallies: [LIKES] } } };
		expect(() => augmentedDomains([POSTS], [twice, { ...twice, stepperName: "Boosts" }])).toThrow("Boosts's addition to Post claims the tally likes");
		expect(() => augmentedDomains([POSTS], [{ stepperName: "Likes", augment: { [POST]: { index: { bodyPreviewChars: 300 } } } }])).toThrow("states the index bodyPreviewChars");
	});

	it("refuses a tally whose actor resolver the loaded steppers don't register", () => {
		const liked = augmentedDomains([POSTS], [{ stepperName: "Likes", augment: { [POST]: { incomingTallies: [LIKES] } } }]);
		expect(() => assertActorResolvers(liked, [])).toThrow("resolves its actor by actorOfCaller, which the loaded steppers don't register");
		expect(() => assertActorResolvers(liked, ["actorOfCaller"])).not.toThrow();
	});

	it("registers each actor resolver once, apart from the caller's own key", () => {
		const resolver = () => "https://site.test/actor";
		expect(Object.keys(actorResolversOf([{ stepperName: "Federation", resolvers: { instanceActor: resolver } }]))).toEqual(["instanceActor"]);
		const twice = { stepperName: "Federation", resolvers: { instanceActor: resolver } };
		expect(() => actorResolversOf([twice, { ...twice, stepperName: "Groups" }])).toThrow("Groups registers the actor resolver instanceActor");
		expect(() => actorResolversOf([{ stepperName: "Groups", resolvers: { caller: resolver } }])).toThrow("registers the actor resolver caller");
	});
});
