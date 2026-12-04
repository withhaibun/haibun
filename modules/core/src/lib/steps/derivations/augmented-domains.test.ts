import { describe, expect, it } from "vitest";
import * as z from "zod";
import { ANNOTATABLE, Access, LinkRelations, isPersisted, type TDomainDefinition, type TIncomingTally } from "../../domains/resources.js";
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
	it("adds an augmentation keyed ANNOTATABLE to each type whose topology states annotatable, and leaves the others", () => {
		const plumbing: TDomainDefinition = { ...POSTS, selectors: ["plumbing"], topology: { ...topologyOf([POSTS]), persistedAs: "Plumbing", links: undefined } };
		const content: TDomainDefinition = { ...POSTS, topology: { ...topologyOf([POSTS]), annotatable: true } };
		const [post, other] = augmentedDomains([content, plumbing], [{ stepperName: "Likes", augment: { [ANNOTATABLE]: { incomingTallies: [LIKES] } } }]);
		expect(topologyOf(post === undefined ? [] : [post]).incomingTallies, "an annotatable type").toEqual([LIKES]);
		expect(topologyOf(other === undefined ? [] : [other]).incomingTallies, "a type that isn't annotatable").toBeUndefined();
	});

	it("reaches a type two steppers both declare once", () => {
		const content: TDomainDefinition = { ...POSTS, topology: { ...topologyOf([POSTS]), annotatable: true } };
		const [post] = augmentedDomains([content, content], [{ stepperName: "Likes", augment: { [ANNOTATABLE]: { incomingTallies: [LIKES] } } }]);
		expect(topologyOf(post === undefined ? [] : [post]).incomingTallies).toEqual([LIKES]);
	});

	it("holds an addition keyed by a type's label over an addition keyed ANNOTATABLE of the same link or tally, whichever stepper loads first", () => {
		const content: TDomainDefinition = { ...POSTS, topology: { ...topologyOf([POSTS]), annotatable: true } };
		const BOOKMARK = { method: "Marks-bookmark", param: "post", summary: "Bookmark", changedBy: [] };
		const trait = { stepperName: "Annotations", augment: { [ANNOTATABLE]: { links: { like: LIKE, bookmark: BOOKMARK }, incomingTallies: [LIKES] } } };
		const named = {
			stepperName: "Federation",
			augment: { [POST]: { links: { like: { ...LIKE, summary: "Like as the instance" } }, incomingTallies: [{ ...LIKES, label: "Boosts" }] } },
		};
		for (const order of [
			[trait, named],
			[named, trait],
		]) {
			const topology = topologyOf(augmentedDomains([content], order));
			expect(topology.links?.like?.summary).toBe("Like as the instance");
			expect(Object.keys(topology.links ?? {})).toEqual(["reply", "like", "bookmark"]);
			expect(topology.incomingTallies?.map(({ label }) => label)).toEqual(["Boosts"]);
		}
		expect(() => augmentedDomains([content], [{ stepperName: "Annotations", augment: { [ANNOTATABLE]: { links: { reply: LIKE } } } }])).toThrow("claims the link reply");
	});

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
