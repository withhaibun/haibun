import { describe, expect, it } from "vitest";
import { namesSelfPort, selfPortOffset, withSelfPorts } from "./self-port.js";

describe("a port relative to the web server's", () => {
	it("is `self` or `self+<offset>`, and another word names another port", () => {
		expect([selfPortOffset("self"), selfPortOffset("self+10"), selfPortOffset("selfish"), selfPortOffset("8401")]).toEqual([0, 10, undefined, undefined]);
	});

	it("resolves after a colon or a DID's `%3A`, and leaves a stated port as it is", () => {
		expect(withSelfPorts("http://127.0.0.1:self+10,http://localhost:self", 8401)).toBe("http://127.0.0.1:8411,http://localhost:8401");
		expect(withSelfPorts("did:web:127.0.0.1%3Aself+10", 8401)).toBe("did:web:127.0.0.1%3A8411");
		expect(withSelfPorts("http://127.0.0.1:8411", 8401)).toBe("http://127.0.0.1:8411");
		expect([namesSelfPort("http://a:self"), namesSelfPort("http://a:8401"), namesSelfPort("http://a:selfish")]).toEqual([true, false, false]);
	});
});
