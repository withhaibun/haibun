import { describe, expect, it } from "vitest";
import * as ts from "../adapters/typescript-source.js";
import { Access, AccessLevelSchema } from "../domains/access-levels.js";
import { readAction, writeAction } from "../domains/actions.js";
import { LinkRelations } from "../domains/link-relations.js";
import { QUALIFIER } from "../domains/qualifiers.js";
import { ACTS_AT_OPENED, levelTextFindings, WRITES_A_LEVEL } from "./level-rules.js";

const FIELD = LinkRelations.ACCESS_LEVEL.rel;
const found = (text: string, file = "src/a.ts") => levelTextFindings(new Map([[file, ts.parseSource(file, text)]])).map(({ finding }) => finding);
const refused = (level: string) => `${WRITES_A_LEVEL}: ${level}`;

describe("an access level a source writes as a text", () => {
	it.each(AccessLevelSchema.options)("refuses %s as the value of the level's field, of a limit and of a name that a level ends", (level) => {
		expect(found(`const record = { ${FIELD}: "${level}" };`)).toEqual([refused(level)]);
		expect(found(`const bound = { ceiling: "${level}", levels: ["${level}"] };`)).toEqual([refused(level), refused(level)]);
		expect(found(`const turnLevel = wide ? "${level}" : undefined;`)).toEqual([refused(level)]);
	});

	it("refuses one compared with a level, and one given to a function of the source whose parameter is a level", () => {
		expect(found(`if (record.${FIELD} === "${Access.private}") stop();`)).toEqual([refused(Access.private)]);
		expect(found(`const held = (id: string, level: AccessLevel) => id; held("a", "${Access.opened}");`)).toEqual([refused(Access.opened)]);
		expect(found(`function at(ceiling: string) {} at("${Access.public}");`)).toEqual([refused(Access.public)]);
	});

	it("refuses one within a longer text: the level of an action, the value of a qualifier, and the value of the level's field", () => {
		expect(found(`const held = "${readAction(Access.private)},${writeAction(Access.public)}";`)).toEqual([refused(Access.private), refused(Access.public)]);
		expect(found(`const line = \`${QUALIFIER.readingAt.phrase} ${Access.public}, show \${what}\`;`)).toEqual([refused(Access.public)]);
		expect(found(`const line = '${QUALIFIER.atAccess.phrase} ${Access.opened}, write it';`)).toEqual([refused(Access.opened)]);
		expect(found(`const body = '{"${FIELD}":"${Access.private}"}';`)).toEqual([refused(Access.private)]);
	});

	it("allows the constants, the module that declares them, and a level's word where it states something else", () => {
		expect(found(`const record = { ${FIELD}: Access.private, held: readAction(Access.public) };`)).toEqual([]);
		expect(found(`const LEVELS = ["${Access.private}", "${Access.public}"] as const;`, "modules/core/src/lib/domains/access-levels.ts")).toEqual([]);
		expect(
			found(`const EVENT = { OPENED: "${Access.opened}" }; const key = { type: "${Access.private}" }; send("${Access.public}"); const text = "a ${Access.private} key";`),
		).toEqual([]);
		expect(found(`type TRole = "reader" | "${Access.private}";`)).toEqual([]);
	});

	it("refuses a read or a write action that a template states at opened, and allows one at private and at public, and a qualifier that writes at opened", () => {
		const [read, write] = [readAction, writeAction].map((action) => action(Access.public).slice(0, -Access.public.length));
		expect(found(`const held = [\`${read}\${Access.opened}\`, \`Pool:enter,${write}\${AccessQuery.opened},${read}\${Access.private}\`];`)).toEqual([
			ACTS_AT_OPENED,
			ACTS_AT_OPENED,
		]);
		expect(found(`const held = \`${read}\${Access.public},${write}\${Access.private}\`; const line = \`${QUALIFIER.atAccess.phrase} \${Access.opened}, write it\`;`)).toEqual([]);
	});
});
