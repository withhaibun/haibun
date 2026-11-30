# Developing Haibun

Clone this repository, then install its packages and build every module:

`npm install`

`npm run build`

The build is `tsc -b`, which builds each module after the modules its tsconfig references, the end-to-end tests' server and
the type checks of the features and the tests, then each module's `bundle` script. `npm run clean` removes what it built.

While modules change, `npm run build:watch` rebuilds them and shu's bundles.

`npm test` runs every module's unit and integration tests from the root, and `npm run test:watch` runs them on each change.
A module's own `build` and `test` scripts run the same tools for that module alone.

`npm run lint` runs biome and `tsc -b`.

`npm run test:e2e` is `haibun-cli e2e.json`, which runs the suite `e2e.json`: a JSON file whose `configs` lists the configs of
`e2e-tests`, shu's `tests*`, `mcp-server` and `config.agents.json`, which runs the examples of `AGENTS.md`. It runs each config in
the order the suite lists, from the config's directory with the `bases`, `filter` and `clears` the config states, and stops at the
first that fails. A word after the suite is the feature filter each config runs, `--list` prints the configs, and every other
option, such as `--once` or `--with-steppers=debugger-stepper`, reaches each run. `haibun-cli modules/shu/tests` runs one config
the same way, and `haibun-cli modules/shu/tests a-` runs its features whose path holds `a-`. Their browsers come from Playwright:
`npx playwright install chromium`.

`npm run depcruise` writes `dependency-graph.html`, a graph of the modules' imports, which needs Graphviz's `dot`.

## Verifying a change

`npm run build`, `npm run lint`, `npm test` and `npm run test:e2e` check a change, as CI runs them. `npm run test:e2e -- --once` skips
a group whose last pass holds against its present dependencies.

A suite runs its configs at once where the ports they open lie more than 20 apart, and a stepper option declares a port it opens
(`port` in its declaration). `HAIBUN_PORT_OFFSET` moves each of those ports by a number, so a second checkout runs the same configs on
the same host, such as `HAIBUN_PORT_OFFSET=4000 npm run test:e2e -- --once`. A feature derives each port it opens from its config's,
since an instance it launches opens the port its launcher states. The offset doesn't change a run's key in `actualities.json`, so a run
with it and one without it share their records.

`npm install` points git at the hooks of `@haibun/tooling` (`modules/tooling/hooks`), whose pre-commit hook runs lint and the unit tests and whose `commit-msg` hook rejects attribution lines, so each commit passes them.

Each group's `actualities.json` is committed with the code it measures, and each run of the group rewrites its entry for the machine
and the conditions it ran under. `.gitattributes` names the merge driver `haibun-actualities` for the file, and `npm install` registers
it as `haibun-merge-actualities`, so a merge or a rebase combines two branches' files entry by entry and doesn't conflict. An entry that
both branches changed keeps the current branch's durations and leaves out its digests. The merged code differs from the state each
branch read, so the next `--once` runs the group and records the merged state. A linked worktree holds its hooks and its driver in its
own configuration, so `npm install` in a worktree leaves the main checkout's settings as they are. Core's repository rules report each
actualities file that `.gitattributes` doesn't merge through the driver.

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
