import { describe, expect, it } from "vitest";
import * as ts from "../adapters/typescript-source.js";
import { Access, AccessLevelSchema } from "../domains/access-levels.js";
import { readAction, writeAction } from "../domains/actions.js";
import { LinkRelations } from "../domains/link-relations.js";
import { QUALIFIER } from "../domains/qualifiers.js";
import { EARLIER_LEVELS } from "../records/updates/access-level-names.js";
import { ACTS_AT_DISCLOSED, COMPARES_WITH_UNRESTRICTED, levelTextFindings, WRITES_A_LEVEL } from "./level-rules.js";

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
		expect(found(`if (record.${FIELD} === "${Access.confidential}") stop();`)).toEqual([refused(Access.confidential)]);
		expect(found(`const held = (id: string, level: AccessLevel) => id; held("a", "${Access.disclosed}");`)).toEqual([refused(Access.disclosed)]);
		expect(found(`function at(ceiling: string) {} at("${Access.unrestricted}");`)).toEqual([refused(Access.unrestricted)]);
	});

	it("refuses one within a longer text: the level of an action, the value of a qualifier, and the value of the level's field", () => {
		expect(found(`const held = "${readAction(Access.confidential)},${writeAction(Access.unrestricted)}";`)).toEqual([refused(Access.confidential), refused(Access.unrestricted)]);
		expect(found(`const line = \`${QUALIFIER.readingAt.phrase} ${Access.unrestricted}, show \${what}\`;`)).toEqual([refused(Access.unrestricted)]);
		expect(found(`const line = '${QUALIFIER.atAccess.phrase} ${Access.disclosed}, write it';`)).toEqual([refused(Access.disclosed)]);
		expect(found(`const body = '{"${FIELD}":"${Access.confidential}"}';`)).toEqual([refused(Access.confidential)]);
	});

	it("refuses one wherever it stands: an argument, a member of an enum, a literal type, a property's name, and a list that commas join", () => {
		expect(found(`send("${Access.unrestricted}"); expect(level).toBe("${Access.confidential}");`)).toEqual([refused(Access.unrestricted), refused(Access.confidential)]);
		expect(found(`const Levels = z.enum(["${Access.unrestricted}", "${Access.disclosed}"]);`)).toEqual([refused(Access.unrestricted), refused(Access.disclosed)]);
		expect(found(`type TRole = "reader" | "${Access.confidential}"; const key = { type: "${Access.confidential}" };`)).toEqual([
			refused(Access.confidential),
			refused(Access.confidential),
		]);
		expect(found(`const counts = { "${Access.disclosed}": 1 }; const EVENT = { OPENED: "${Access.disclosed}" };`)).toEqual([refused(Access.disclosed), refused(Access.disclosed)]);
		const list = `${Access.unrestricted},${Access.disclosed}`;
		expect(found(`const read = "${list}"; const spaced = "${Access.confidential}, ${Access.unrestricted}";`)).toEqual([
			refused(list),
			refused(`${Access.confidential}, ${Access.unrestricted}`),
		]);
	});

	it("refuses an earlier name of a level within an action, a qualifier and the level's field, and allows it alone, where it is a term of another vocabulary", () => {
		const earlier = Object.values(EARLIER_LEVELS);
		const read = readAction(Access.confidential).slice(0, -Access.confidential.length);
		for (const level of earlier) {
			expect(found(`const held = "${read}${level}"; const line = '${QUALIFIER.readingAt.phrase} ${level}, show it'; const body = '{"${FIELD}":"${level}"}';`)).toEqual([
				refused(level),
				refused(level),
				refused(level),
			]);
			expect(found(`const term = "${level}"; const text = "a ${level} key";`)).toEqual([]);
		}
	});

	it("refuses one that a style's selector states as a class or an attribute's value, and one that an attribute of markup states", () => {
		const styles = `const styles = css\`.mark.${Access.confidential} { color: red; } :host([data-state="${Access.disclosed}"]) { color: red; }\`;`;
		expect(found(styles)).toEqual([refused(Access.confidential), refused(Access.disclosed)]);
		expect(found("const styles = css`.mark.${unsafeCSS(Access.confidential)} { color: red; }`;")).toEqual([]);
		expect(found(`const opening = '<a level="${Access.unrestricted}">';`)).toEqual([refused(Access.unrestricted)]);
	});

	it("refuses a comparison of a level with unrestricted, which treats a disclosed record as one that not everyone reads, and allows one with confidential and one in a test", () => {
		const compared = `if (record.${FIELD} !== Access.${Access.unrestricted}) stop();`;
		expect(found(compared)).toEqual([COMPARES_WITH_UNRESTRICTED]);
		expect(found(`if (record.${FIELD} === Access.${Access.confidential}) stop();`)).toEqual([]);
		expect(found(compared, "src/a.test.ts")).toEqual([]);
	});

	it("allows the constants, the module that declares them, and a level's word within other words", () => {
		expect(found(`const record = { ${FIELD}: Access.confidential, held: readAction(Access.unrestricted) };`)).toEqual([]);
		expect(found(`const LEVELS = ["${Access.confidential}", "${Access.unrestricted}"] as const;`, "modules/core/src/lib/domains/access-levels.ts")).toEqual([]);
		expect(found(`const text = "a ${Access.confidential} text";`)).toEqual([]);
		expect(found(`export const EVENT = { OPENED: "${Access.disclosed}" } as const;`)).toEqual([refused(Access.disclosed)]);
	});

	it("refuses a read or a write action that a template states at disclosed, and allows one at confidential and at unrestricted, and a qualifier that writes at disclosed", () => {
		const [read, write] = [readAction, writeAction].map((action) => action(Access.unrestricted).slice(0, -Access.unrestricted.length));
		expect(found(`const held = [\`${read}\${Access.disclosed}\`, \`Pool:enter,${write}\${AccessQuery.disclosed},${read}\${Access.confidential}\`];`)).toEqual([
			ACTS_AT_DISCLOSED,
			ACTS_AT_DISCLOSED,
		]);
		expect(
			found(`const held = \`${read}\${Access.unrestricted},${write}\${Access.confidential}\`; const line = \`${QUALIFIER.atAccess.phrase} \${Access.disclosed}, write it\`;`),
		).toEqual([]);
	});
});
