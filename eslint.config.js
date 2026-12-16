/** typescript-eslint's type-aware checks, which read types through the TypeScript checker: a template literal's expression that isn't text,
 *  a number, a boolean or absent, such as a function, whose source the literal would hold; and a promise that isn't awaited, returned or
 *  handled. Biome reads everything else, with no type-aware rule, so its editor server doesn't hold the project's types. */
import tseslint from "typescript-eslint";

export default tseslint.config(
	{ ignores: ["**/node_modules/**", "**/build/**", "**/capture/**", "**/*.d.ts", "**/*.js", "**/*.mjs", "**/*.cjs"] },
	{
		files: ["**/*.ts"],
		languageOptions: { parser: tseslint.parser, parserOptions: { projectService: true } },
		plugins: { "@typescript-eslint": tseslint.plugin },
		linterOptions: { reportUnusedDisableDirectives: "error" },
		rules: {
			"@typescript-eslint/no-floating-promises": "error",
			"@typescript-eslint/no-unnecessary-condition": ["error", { allowConstantLoopConditions: true }],
			"@typescript-eslint/restrict-template-expressions": [
				"error",
				{ allowNumber: true, allowBoolean: true, allowNullish: true, allowAny: false, allowRegExp: false, allowNever: false, allowArray: false },
			],
		},
	},
);
