import { describe, expect, it } from "vitest";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import type { TLinkVocabulary } from "@haibun/core/lib/mdld/domains/typed-links.js";
import { instanceLinkTargets } from "./link-targets.js";

const DRAFT = { from: 0, words: "oven", rel: LinkRelations.MENTIONS.rel };
const vocab = (): TLinkVocabulary => ({ relRange: () => undefined, isType: () => false, types: () => [], typeOf: () => undefined, locatedAt: () => undefined });
const signs = () => () => Promise.resolve({});
/** An address no instance serves: port 1 refuses each connection. */
const UNSERVED = "http://localhost:1";

describe("a running instance's store as link completion searches it", () => {
	it("reads nothing and states the remedy where no instance is named", async () => {
		expect(await instanceLinkTargets(undefined, "set INSTANCE", signs, vocab)(DRAFT)).toEqual({ unread: expect.stringContaining("no running instance is named: set INSTANCE") });
	});

	it("reads nothing where this process holds no signer", async () => {
		expect(await instanceLinkTargets(UNSERVED, "", () => undefined, vocab)(DRAFT)).toEqual({ unread: expect.stringContaining("holds no authority that signs a call") });
	});

	it("reads nothing where the named instance doesn't respond", async () => {
		expect(await instanceLinkTargets(UNSERVED, "", signs, vocab)(DRAFT)).toEqual({ unread: expect.stringContaining(`the instance at ${UNSERVED} doesn't respond`) });
	});
});
