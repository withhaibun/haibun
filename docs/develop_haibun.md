# Developing Haibun

Haibun needs Node 26 with npm 11 (`engines` in `package.json`). From a clean clone, the sequence CI runs is:

```bash
npm ci
npx playwright install --with-deps
npm run build
npm run lint
npm test
npm run test:e2e
```

`npm install` in place of `npm ci` keeps a lock file's changes, which a working checkout makes.

The build is `tsc -b`, which builds each module after the modules its tsconfig references, the end-to-end tests' server and
the type checks of the features and the tests, then each module's `bundle` script. `npm run clean` removes what it built.

While modules change, `npm run build:watch` rebuilds them and shu's bundles.

`npm test` runs every module's unit tests and the repository's rule suite from the root, and `npm run test:integration` runs the
integration tests, each a file named `*.integration.test.ts` that uses a network, a browser, a child process, a database, a git
repository or a directory tree, or runs for more than about a second.
`npm run test:watch` runs the tests a saved file reaches. The root's `vite.config.ts` is the one Vitest configuration: it spreads
`@haibun/tooling/vitest-preset.js` and states the `unit` and `integration` projects, and a project for each part of the rule suite
(`rules-code`, `rules-steps`, `rules-prose` and `rules-groups`), which run `scripts/rules.test.ts` beside each other, each in its own worker. `--project "rules-*"` names them all.
Each other setting is Vitest's default: a file runs in a process of its own, a test may take five seconds, and a worker runs for each processor.
`scripts/rules.test.ts` lists each setting that a tool's config states with its reason (`toolSettings`), and refuses a setting without one. From the root, `npx vitest run modules/core`
runs one module's tests under it, and `npx vitest related --run <files>` the tests of every project that import the files changed. A module's own `test` script runs Vitest from the
module's directory, without the root's projects and environment, so a test that reads them runs from the root.

`npm run lint` runs Biome, `tsc -b` and oxlint, whose type-aware rules `.oxlintrc.json` states. `npm run build` type-checks with the same `tsc -b`, and after a build `tsc -b` reads each
project's build info and takes about a quarter of a second, as measured on 2026-11-30, so lint and build share one type-check. The root
`tsconfig.json` references `modules` (whose `tsconfig.json` references each module), `e2e-tests` and `tsconfig.tests.json`, so `tsc -b`
checks each of them in reference order.

`npm run test:e2e` is `haibun-cli e2e.json`, which runs the suite `e2e.json`: a JSON file whose `configs` lists the configs of
`e2e-tests`, shu's `tests*`, `mcp-server` and `config.agents.json`, which runs the examples of `AGENTS.md`. It runs each config in
the order the suite lists, from the config's directory with the `bases`, `filter` and `clears` the config states, and stops at the
first that fails. A word after the suite is the feature filter each config runs, `--list` prints the configs, and every other
option, such as `--once` or `--with-steppers=debugger-stepper`, reaches each run. The suite's process supervises each config's run
through `InstanceStepper`, as `start a haibun run` does: it prints each config's log marked with its name, reads its events into its own
store, and, given `--once`, reports a config whose features each hold without starting its process. `haibun-cli modules/shu/tests`
runs one config the same way, and `haibun-cli modules/shu/tests a-` runs its features whose path holds `a-`. Their browsers come from Playwright:
`npx playwright install chromium`.

`npm run depcruise` writes `dependency-graph.html`, a graph of the modules' imports, which needs Graphviz's `dot`.

## Running without git

An instance starts, and lists its steps and domains with their source links, on a host without git and in a folder that no git checkout holds.
Three things need a checkout and a git executable, since git lists the files they read. A source file's text is served from a checkout alone. A
run's pass is recorded for `--once` in a checkout, with git. A place to run is launched where git tracks it. Where git is there and fails, its failure is stated.

## Verifying a change

`npm run build`, `npm run lint`, `npm test` and `npm run test:e2e` check a change, as CI runs them. `npm run test:e2e -- --once` skips
a group whose last pass holds against its present dependencies. The evidence it reads is the repository's store of records
(`capture/records.sqlite`), which each run writes and git doesn't hold, so a clean checkout runs every feature. A run that a feature
starts, such as `run all the tests in`, is recorded in the store of the process that started it, which reads and clears its evidence
there, so a feature's runs don't reach the repository's store. The store is a cache: a run makes it where it isn't there, and starts it
again empty where its layout, or the shape of a type of record it holds, isn't the one this version reads, and nothing but `--once` reads it.

A suite runs its configs at once where the ports they open lie more than 20 apart, and a stepper option declares a port it opens
(`port` in its declaration). It also counts the instances a config declares: its own, beside every instance config under its directory and
the template of the spaces its features provision. A config starts only while the host's processors cover the instances already running
beside the ones it will start, two per instance, and the config that declares most instances starts first, so a config that launches several
instances at once never shares the host with every other config's instances; a config gives its processors back when its last run ends.
`HAIBUN_PORT_OFFSET` moves each of those ports by a number, so a second checkout runs the same configs on
the same host, such as `HAIBUN_PORT_OFFSET=4000 npm run test:e2e -- --once`. A feature derives each port it opens from its config's,
since an instance it launches opens the port its launcher states. The offset doesn't change the key of a run's conditions, so a run
with it and one without it share their evidence.

`npm install` points git at the hooks of `@haibun/tooling` (`modules/tooling/hooks`), whose pre-commit hook lints the staged files and runs the unit tests they reach and whose `commit-msg` hook rejects attribution lines, so each commit passes them.

Each group's `actualities.json` is committed with the code it measures, and each run of the group rewrites its entry for the machine
and the conditions it ran under: each level's line, its duration and its digests. `.gitattributes` names the merge driver `haibun-actualities` for the file, and `npm install` registers
it as `haibun-merge-actualities`, so a merge or a rebase combines two branches' files entry by entry and doesn't conflict. An entry that
both branches changed keeps the current branch's durations and leaves out its digests, since the merged code differs from the state
each branch read. A linked worktree holds its hooks and its driver in its
own configuration, so `npm install` in a worktree leaves the main checkout's settings as they are. Core's repository rules report each
actualities file that `.gitattributes` doesn't merge through the driver.

These files are the source of the repository's test results. `import the test results of repository {path}`
(`@haibun/cli/results-stepper`) records them as EARL assertions in the store of the instance that runs it, so a record that conforms to a
feature's file reads its verdict. Only a run of the feature as its file is now counts.

## Developing a repository on Haibun

A repository that builds on Haibun's modules keeps a Haibun checkout in its git-ignored `haibun` folder and lists `haibun/modules/*`
as its npm workspaces, so one `npm install` installs it with Haibun's modules. It names Haibun's tooling by package: its Vitest config
spreads `@haibun/tooling/vitest-preset.js`, its Biome config extends `@haibun/tooling/biome`, its bundles build through
`@haibun/tooling/bundles.js`, and its `prepare` script runs `haibun-install-hooks`. An application repository clones Haibun on its own branch
into `haibun`, then `npm run setup` installs its packages, builds Haibun, fetches the browsers and models, and builds the application.

The repository reads each Haibun package as an ordinary dependency: its build and `.d.ts`, through the package's exports. Haibun builds
before the repository uses a change: `npm run build` in Haibun, or Haibun's `build:watch` running beside the repository's own. The
repository compiles each of its projects with `tsc -p` in reference order, for a check and for its watch, since `tsc -b` compares only a
project's own inputs with its build info and doesn't watch a changed `.d.ts` in a linked package. Only Haibun's own workspace resolves its
packages' source, through the `haibun-source` condition of `workspacePreset` and of shu's bundles.
