# Developing new modules

Start a new module with the [scaffold command](https://github.com/withhaibun/haibun/blob/main/modules/utils/README.md#scaffolding).
It adds Haibun to a new or existing project.

A Haibun module defines a stepper class that extends the `AStepper` abstract class that `@haibun/core/lib/astepper.js` exports.
The test project lists the module as a dependency in its `package.json`.
A test base loads each stepper that the `steppers` list of its `config.json` names.
The e2e-tests [package.json](../e2e-tests/package.json) and [tests/config.json](../e2e-tests/tests/config.json) show both.

The module's own `package.json` states its `name` and its [`repository`](https://docs.npmjs.com/cli/v11/configuring-npm/package-json#repository): the
`url`, and the package's `directory` where it isn't at the repository's top. An instance reads the source link of each of the module's steps from
them, and refuses to list a step whose package doesn't state them.

The following steps create a module that uses Haibun's abstract storage to check whether files exist.

`mkdir haibun-files-exist`

`npm init`

`npm i @haibun/core @haibun/domain-storage`

Configure the repository for TypeScript and tests.
The haibun-sarif repository shows one configuration.
Haibun's scaffolding creates one too.

Create a source file for the stepper in the project's source directory, such as `files-exist.ts`.

Extend the `AStepper` abstract class.
Add the stepper's description, options, steps and methods.

The source file looks like this:

```typescript
import { AStepper, StepperKinds, declareSteps, type IHasOptions } from '@haibun/core/lib/astepper.js';
import { OPTION_CATEGORY } from '@haibun/core/lib/domains/base-options.js';
import { OK } from '@haibun/core/lib/domains/protocol.js';
import { DOMAIN_FILE_PATH } from '@haibun/core/lib/domains.js';
import type { TWorld } from '@haibun/core/lib/world.js';
import { actionNotOK, findStepperFromOptionOrKind, getStepperOption, stringOrError } from '@haibun/core/lib/util/index.js';
import { AStorage } from '@haibun/domain-storage/AStorage.js';

export default class FilesExist extends AStepper implements IHasOptions {
	description = 'Checks whether files exist in a storage.';
	options = {
		FOLDER: { base: OPTION_CATEGORY.state, desc: 'The folder whose files the steps check', default: '.', parse: (input: string) => stringOrError(input) },
	};
	storage?: AStorage;
	folder = '.';
	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.storage = findStepperFromOptionOrKind(steppers, this, world, StepperKinds.STORAGE);
		this.folder = getStepperOption(this, 'FOLDER', world);
	}
	steps = declareSteps({
		fileExists: {
			gwta: `file {what: ${DOMAIN_FILE_PATH}} exists`,
			description: 'Checks that the file exists in the storage.',
			action: ({ what }) => (this.storage?.exists(`${this.folder}/${what}`) ? OK : actionNotOK(`${what} doesn't exist`)),
		},
		fileDoesNotExist: {
			gwta: `missing file {what: ${DOMAIN_FILE_PATH}}`,
			description: "Checks that the file doesn't exist in the storage.",
			action: ({ what }) => (this.storage?.exists(`${this.folder}/${what}`) ? actionNotOK(`${what} exists`) : OK),
		},
	});
}
```

An instance starts with the few base options alone, and a stepper's option is a finer statement that reads one. A base option is declared once in core's [base-options.ts](../modules/core/src/lib/domains/base-options.ts) with its category, and the categories (`OPTION_CATEGORY`: hosts, state, storage, endpoints, run) are a closed list. Every option of a stepper states its `base`, and an option without one doesn't compile:

- An option whose value a base option states reads it with `baseRead`, as a folder the module keeps does with `base: stateFolder("files")`, which reads the folder `files` under the root folder the base option `STATE_DIRECTORY` states. Where a deployment sets such an option to a folder elsewhere, the folder is made as actuality starts and its process may write in it, as in the root folder. The option's `keeps` returns that folder. `getStepperOption` is the one read of an option: it returns the set value, else the base option's, else the option's `default`.
- An option that no base option states a value for names its category alone, as `FOLDER` does above.
- What every stepper reads one statement of isn't a stepper's option. The module above declares no option for its storage: `findStepperFromOptionOrKind` returns the stepper the base option `STORAGE` names, else the one storage stepper that is loaded.
- An option whose value is the address of a service declares `runs: endpointHost`, which states that the operator runs the service's host, so no option of hosts repeats it.

A limit, a time limit or a value only a test changes is a constant of the code and not an option, and a test constructs the stepper with another value through `constructedWith`. An option a supervisor or a command line states is declared `internal: true`, and `--env-example` leaves it out. A repository rule counts the declared options against `scripts/options.baseline.json`, which only falls, and another refuses a read of an option by its name outside `getStepperOption`.

A stepper declares its steps through `declareSteps` from core's [stepper.ts](../modules/core/src/lib/steps/domains/stepper.ts). It reads each step's pattern as its literal type and types the arguments the step's action receives from the pattern's placeholders, so `what` above is a string. A placeholder inside an optional group, such as `( as {name})?`, is an optional argument, since a line may leave the group out. A step receives only the arguments its pattern declares, and a call that states another is refused. A repository rule refuses a `steps` property set from an object literal or checked with `satisfies TStepperSteps`.

Features can use the statements _file "README.md" exists_ and _missing file "missing.md"_ once the module compiles.
The module requires a storage implementation, such as `@haibun/storage-fs`.
The test project lists the implementation as a dependency in its `package.json`.
A test base names it in the `steppers` list of its `config.json`.
A base can load several storage implementations.
The `HAIBUN_STORAGE` environment variable then names the one every module uses, such as `StorageFS`.

## gwta statements

A step declares its statement with `exact`, `match` (a regular expression) or `gwta`.
Prefer `gwta`.
Only a `gwta` pattern declares placeholders.
A placeholder takes a quoted literal, a variable or an environment variable.
A number or JSON text doesn't need quotes.
The resolver matches a feature line as written to a `gwta` or `exact` pattern.

### Domain-driven placeholders

A placeholder has the form `{name[:domain]}`.

Examples:

- `{what}` → domain defaults to `string`.
- `{ms:number}` → domain is `number`. Its schema coerces and validates the value.
- `{target:${DOMAIN_PAGE_LOCATOR}}` → domain is `page-locator`.
- `{when:${DOMAIN_STATEMENT}}` → domain is `statement`. The value is a Haibun statement that must resolve to a step.

Each parsed placeholder holds a required `domain` field.
The parser assigns `string` to a placeholder that doesn't name a domain.

#### Built-in domains

Core registers these domains, among others:

- `string`: a string literal. It is the default domain.
- `text`: free text a person writes.
- `link`: a URI.
- `number`: a number. A value that isn't a finite number fails with `invalid number`.
- `date`: a `Date` read from an ISO timestamp, epoch milliseconds or a `Date`.
- `json`: a JSON value. The domain takes JSON text or a JSON value. Text that isn't JSON fails.
- `statement`: a nested step statement. It must resolve to a step.

`@haibun/web-playwright` registers `page-locator` for Playwright selectors such as `css=` or `text=`.

#### Domain registry

A stepper declares its domains in the `getConcerns` function of its `cycles`.
Each domain is a `TDomainDefinition` with its selectors, a Zod schema and a description.
The schema parses the domain's value in each form that a feature line, a variable or a call supplies.
It returns the value the step receives.
Parsing that value again returns the same value.
The schema's JSON Schema describes the form a call sends.
`fromJsonText` makes a composite domain's schema parse the domain's JSON text too:

```ts
cycles: IStepperCycles = {
	getConcerns: () => ({
		domains: [
			{ selectors: ["uuid"], schema: z.string().uuid(), description: "A UUID" },
			{ selectors: ["point"], schema: fromJsonText(PointSchema), description: "A point" },
		],
	}),
};
```

A domain declares `coerce` only when its value depends on the step that receives it.
The `statement` domain declares one.
Its `coerce` resolves the statement's text to feature steps.
A domain that doesn't declare `coerce` coerces a value with its schema's `parse`.

#### Validation & errors

- Registration refuses a step whose parameter names a domain that the loaded steppers don't register. The error names the step, the parameter and the domain.
- A value that its parameter's domain refuses fails the step. The failure names the step, the parameter, the term and the schema's reason.
- `fromJsonText` refuses text that isn't JSON before the schema checks anything else. The refusal states the parser's reason and the text's first 120 characters.
- A `string` parameter takes a variable of any domain unchanged.
- A variable of another domain fills a parameter only when the variable's domain is primitive or the parameter's domain references the variable's domain. Any other variable fails the step. The failure names both domains.
- The resolver refuses a `{x:${DOMAIN_STATEMENT}}` placeholder whose text doesn't resolve to a step. The error message is `statement '<text>' invalid: <reason>`.

#### Authoring guidelines

- Name a placeholder's domain where the value has a meaning or needs validation: `{ms:number}`, not `{ms}`.
- Write a multi-word domain name in kebab-case, such as `page-locator`.
- Keep each domain to one kind of value.
- Put behaviour in step actions, not in schemas.
- Add a domain for a new data shape, so that steps don't each parse it.

Each domain declares the TypeScript type of the value it coerces as an entry of the `DomainTypes` interface in core's [domains.ts](../modules/core/src/lib/domains/domains.ts), by module augmentation in the module that exports the domain's key. `declareSteps` types a parameter of that domain with the entry. A parameter of a domain without an entry receives `unknown`, and a parameter of a union of domains receives the resolved `TStepValue`, since the step selects its behaviour by the value's domain.

```ts
declare module "@haibun/core/lib/domains/domains.js" {
	interface DomainTypes {
		[PAGE_SELECTOR]: string;
	}
}
```

#### Example

```ts
steps = declareSteps({
	pauseSeconds: {
		gwta: `pause for {ms:${DOMAIN_NUMBER}}s`,
		action: async ({ ms }) => {
			await delay(ms * 1000);
			return OK;
		},
	},
	click: {
		gwta: `click {selector:${PAGE_SELECTOR}}`,
		action: async ({ selector }) => this.page.click(selector),
	},
	conditional: {
		gwta: `if {when:${DOMAIN_STATEMENT}}, {what:${DOMAIN_STATEMENT}}`,
		action: async ({ when, what }) => {
			/* each holds the feature steps its statement resolves to */
		},
	},
});
```

## Example modules and tests

[haibun sarif](https://github.com/withhaibun/haibun-sarif) is an example module outside the haibun repository.

This repository's [e2e-tests](../e2e-tests) folder contains example integration tests.
`npm run test:tests` runs the `tests` base from that folder.
`npx haibun-cli tests xss` runs the base's features whose paths match `xss`.
The e2e-tests [test server stepper](../e2e-tests/src/test-server.ts) adds routes to a running web server.
