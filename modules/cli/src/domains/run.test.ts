import { describe, expect, it } from "vitest";
import { INSTANCE_PORT_ENV, resolvedSiteKey, RunStatementsSchema, sitePortUnsetRefusal } from "./run.js";

describe("a site key", () => {
	it("resolves a port it states relative to the web server's against the web server's stated port", () => {
		expect(resolvedSiteKey("did:web:127.0.0.1%3Aself+10", { [INSTANCE_PORT_ENV]: "8401" })).toBe("did:web:127.0.0.1%3A8411");
		expect(resolvedSiteKey("did:web:127.0.0.1%3A8411", {}), "a key that names its port").toBe("did:web:127.0.0.1%3A8411");
		expect(() => resolvedSiteKey("did:web:127.0.0.1%3Aself", {}), "a relative port without the server's").toThrow(sitePortUnsetRefusal("did:web:127.0.0.1%3Aself"));
	});
});

describe("the statements of a run", () => {
	const read = (statements: string[]) => RunStatementsSchema.safeParse(JSON.stringify(statements));

	it("are one or more, each one line, so a caller states as many statements as its child executes", () => {
		expect(read(['given a as "1"', 'variable a is "1"']).data).toEqual(['given a as "1"', 'variable a is "1"']);
		expect(read([`given a as "1"\nvariable a is "2"`]).success, "one entry of two lines").toBe(false);
		expect(read([]).success).toBe(false);
		expect(read([" "]).success).toBe(false);
	});
});
