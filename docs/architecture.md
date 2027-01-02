# Haibun Architecture: The Journey of a Feature Line

This document explains how Haibun processes feature files, grounded in a practical example: logging into a site, verifying all requests stay within allowed domains, and checking that the requests don't return 4xx/5xx or take longer than 5 seconds.

The following concepts will be introduced: actuality, phases, steppers, domains, observations, quantifiers, wayfares, waypoints and proofs, and monitors.

## Design Philosophy

Haibun offers value by extending behavior-driven development with literary programming and simple logic approaches. The same plain language feature file serves three purposes:
1. Define expected behavior
2. Verify systems match that specification
3. Explain the system to readers with up-to-date proof (screenshots, videos, network diagrams, etc)

The name comes from the Japanese literary form that combines prose and haiku. In Haibun:
- **Prose** (Sentence form) describes intent and context
- **Steps** (lowercase statements) are executable statements, like haiku interspersed in prose

This case sensitivity rule creates self-documenting tests where prose and steps are visually distinct.

**Actuality** is the live system and its results. The live system is the world (`TWorld`), its steppers and its step registry, from the Executor's first dispatched step until it ends. Its results are the record of each dispatched step, a `SeqPath` individual: the step's line, the step it called, its status, its error where it failed, when it started and ended, and its access level. The level is the read level its call ran under, or, where that is more confidential, the level its arguments were read at: `reading at "unrestricted"` narrows what a step reads, and its author still reads its arguments, so the record, the events and the facts of `reading at "unrestricted", parse URL one` are at the level of the variable `one`. A record that such a step writes and states no level for, as `reading at "unrestricted", given two as one` does, is at that level too (`callWriteLevel`), and `at access` states another. The fact of a step's products is at the level the record they state is held at, or else the level of the read the step states, or else confidential. A step above it whose result quotes such a value states its verdict and its premises, and its error states the level of the reason. The record of a step that runs under an ask names the ask. The record of a call a transport carries also holds the call's parameters and result, and the agent and the delegation that its caller names, such as the model of a turn. The messages a step logs and the products it returns are recorded against that individual. Each level has a record of its own: the actuality's record states the digest of each dependency root of its features, by the root's path in its repository, and a scenario's record states the digest of its declared lines. A feature states what is expected, and each of its steps passes or fails against actuality.

A read states what it reads. `readsRecordsAt` is the level of the records it reads through a store, which confines each record to its audience and its readers. `readsAt` is the level of what the instance itself holds, such as a source file, a process's health or an attached browser. That has a level and no audience, so the gate refuses the step to a caller confined to an audience or to types where the level is above unrestricted. A read that states neither doesn't compile, and is refused as its step is declared.

Much of actuality is outside a feature's control, such as the requests a page makes to third parties. Haibun includes first-order logic to provide a grounded and consistent way to reason about it (like ensuring every request in a trace meets a performance threshold) without the brittle complexity and error-prone loops of general-purpose programming.

## The Example Feature

```gherkin
Feature: Secure Login Verification

Backgrounds: site-setup ;; this defines variables, such as portal and token.
declare set Allowed domains as "example.com" and "cdn.example.com" and "api.example.com"

Scenario: Login and verify domain compliance

    Wayfare: Log in
    go to the portal webpage
    input token for username
    input secret for password
    click "Sign In"
    wait for "Welcome"
    given session as "open"
    waypoint Is logged in with variable session is "open"

    First log in using the waypoint.
    ensure Is logged in

    Now verify all requests stayed within allowed domains and performed well.
    
    every host in http-trace hosts is some domain in Allowed domains is matches {host} with "*{domain}"
    
    every request in http-trace is variable request.status is less than 400
    
    every request in http-trace is variable request.durationMs is less than 5000
```

### Observability-Driven Verification

This example demonstrates observability-driven verification; validating constraints over runtime data that isn't directly controlled. The login steps are deterministic (classic BDD), but observations capture emergent behavior:

- Network requests: which hosts were contacted, response codes, latencies
- Accessibility violations: issues discovered in the rendered DOM
- Console messages: errors or warnings that surfaced during interaction

Domains define the constraint vocabulary. Quantifiers apply those constraints to observations:

```gherkin
declare set Allowed domains as ...           # Define what's valid  
every host in ... is some ...    # Assert all observations satisfy constraint
```

For example, to verify that console errors didn't occur:

```gherkin
declare set Allowed levels as "log" and "info" and "warn"
every entry in console-log is variable entry.level is some level in Allowed levels
```

This pattern generalizes to other member domains:

| Observation | Captures | Example Constraint |
|-------------|----------|-------------------|
| `http-trace` | Network requests | Statuses aren't 4xx/5xx, all hosts in allowlist |
| `http-headers` | Request/response headers | Valid auth tokens, security headers present |
| `console-log` | Browser messages | Entries aren't error-level |
| `page-performance` | Timing metrics | Largest contentful paint < 2500ms |
| Accessibility | WCAG violations | Serious = 0, moderate ≤ 3 |

These are examples of what can be built by combining member domains, domain constraints, and first-order logic with the same core tested syntax.

Compare this to traditional BDD "then" statements for the same verification:

```gherkin
Then the request to "example.com/api/login" returned status 200
And the request to "cdn.example.com/styles.css" returned status 200  
And the request to "api.example.com/user" returned status 200
And no requests were made to "tracking.adnetwork.com"
And the login request completed in under 5000ms
And the dashboard request completed in under 5000ms
```

The quantifier replaces these with a constraint over all captured data, which can be inspected using logging levels:

```gherkin
every request in http-trace is variable request.status is less than 400
```

# Phases

Haibun provides a core system that provides the following phases. The core has hundreds of unit tests and dozens of comprehensive end to end tests.

```mermaid
flowchart LR
    A["Feature Files"] --> B["Collector"]
    B --> C["Expand"]
    C --> D["Resolver"]
    D --> E["Executor"]
    E --> F["Stepper Actions"]
    F --> G["Monitors"]
```

## Phase 1: Collector

Reads files from `features/` and `backgrounds/` directories (main features are strictly from `features/`,  arbitrary subfolders can be used in both cases for organizing). The following formats are supported:

- `.feature`: Plain text BDD
- `.feature.ts`: TypeScript "kireji" (converted to BDD via `toBdd()`)

## Tickers

Once the steppers state their concerns, the Tickers phase refuses each ticker a stepper declares that can't start
(`requireStartableTickers`): a ticker the options start without urakata-stepper, an id two declarations state, and target types
the domains don't declare as persisted, an empty list among them. A refusal ends actuality before a feature runs.

A feature states a repetition of its own with `repeating every "2s", <statement>` (`repeatStatement`,
`modules/core/src/steps/urakata-stepper.ts`), as an import of a file that another program writes needs. The statement is proved
once as a step of the feature, and then by a ticker that holds the actions its steps require. Actuality doesn't record the steps
of those later proofs: they are part of the ticker's work, and a record they write names that work (`runAsPart`). So a statement
fit to repeat writes nothing where what it reads didn't change.

## Phase 2: Expand

`Backgrounds: site-setup` is expanded inline; the referenced background file's content is merged at that position.

## Phase 3: Resolver

Resolution matches each line to a step before any step runs, so every line of every feature is resolved before actuality starts.

### Pattern Matching

For `go to the https://example.com/login webpage`:
- Pattern: `go to the { name } webpage`
- Captures: `{name}` = portal's value `https://example.com/login`

For `every request in http-trace is variable request.status is less than 400`:
- Pattern: LogicStepper's universal quantifier (see Logic System below)
- Parses: the domain (`http-trace`), bound variable (`request`), nested statement

### A line several patterns match

A line goes to one step by what the patterns state, and a step doesn't name another whose line it takes (`closest`, `modules/core/src/lib/actuality/pipelines/resolver.ts`):

1. The step whose pattern opens with the most of the line's words: `create edge from …` goes to `create edge from {…} …` and not to `create {label} {data}`.
2. Of those, a step that isn't a `fallback`. A step states `fallback` where another step's line matches its pattern too: `variable {what} is {value}` leaves `variable x is less than 3` to the step of `is less than`, and core's read of a record leaves its line to a deployment's read.
3. Of those, the step whose first term ends first: `limited to 5 per kind, …` goes to `limited to {count} per {field}, …`.

A step that states `unique` takes its lines ahead of these, as the narrator's headings do. A line that several steps match alike is refused with their names, and the logic stepper refuses, as actuality starts, a pattern that two steps declare unless one of them leaves its lines to the other.

### Conditions on a line

A line states a condition in one of three forms, and core declares each form once, so no step states a condition in words of its own.

- **A scope** is a qualifier, which opens a line and holds for each step of the statement it wraps: `as of`, `at access`, `at store`, `on host`, `holding only`, `confirming`, `reading at`, `signing as` and `bearing` (`modules/core/src/lib/domains/qualifiers.ts`). Its value is a value of the call's context, which a step that reads it declares with `readsQualifiers`.
- **An argument** is a modifier, which closes an action: `replacing {digest}`, `because {reason}`, `allowing {actions}`, `until {expires}`, `as {format}` and `at {instance}` (`modules/core/src/lib/domains/modifiers.ts`). A step takes its pattern's close from `withModifiers`, which states the groups in the registry's order, so a call has one line. A modifier's value is a parameter of its step, validated by its domain's schema.
- **A verdict** is the clause `<statement> is refused( lacking <action>)?( as <cause>)?`, which the logic stepper declares over the reading `refused`. A time limit is `until <statements> within <duration>`, the reading `until`. `until` proves its statements again after each retry. A step that declares `waitsForEvent` waits for its event within the deadline `until` states in the call's context (`remainingWait`), so `until` calls it once and ends when it returns; a line that states such a step outside `until` is refused as it loads, so no call waits without a limit. A step that declares `requiresListLimit` lists from a source that holds more than one read returns, and reads under the limit `limited to` states: a line that states it outside `limited to` is refused as it loads, and a call whose limit doesn't reach the read, since a combinator the read doesn't take is between them, is refused before the step is called, so no call lists without a bound.

`holding only "Read:unrestricted", create Note "x" is refused lacking "Note:create"` states a scope and a verdict. `delegate this instance's authority over "https://a.example" to "did:key:z…" allowing "Read:unrestricted" until "2027-01-01T00:00:00Z"` ends with two arguments. `confirming "GraphStepper:deleteTyped", <statement>` holds each listed action of its statement, a model's call included, until a person confirms it: the call is refused, its remedy proposes the call as a change request, and the call runs as that request's invoked call once a person attests it. One gate (`modules/core/src/lib/steps/pipelines/gate.ts`) holds these actions and the ones an instance's quorum lists. Work that the statement starts keeps them: a call to another instance states them in its envelope (`callBounds`), a model's turn carries them, and each tick of a ticker is held to them. A process and a page act apart from the call that starts them, so `admitApart` refuses their start, unless a person confirmed the call that starts them. A standing query is evaluated with a read alone, which isn't an action a person confirms. The step rules `qualifierRestatements` and `modifierRestatements` (`modules/core/src/lib/test/step-rules.ts`) list each step that states one of these conditions in another form, against a baseline that only shrinks.

### The statements a line joins

Three connectives join the statements of one line: `A and B`, `A or B` and `if A then B` (`modules/core/src/lib/steps/domains/connectives.ts`). `and` joins more tightly than `or`, and `or` more tightly than `if … then`, so `A and B or C` holds where A and B do, or where C does, and a line doesn't state a parenthesis. A connective joins statements where it is outside a quoted term and a JSON value and where the text on each side of it reads as a statement, so a waypoint's outcome may hold ` and `, as `capture the page in the light and dark themes` does. It is read in either case and across any white space, and a bracket or a backtick that nothing closes doesn't enclose it. `LineReadings` (`modules/core/src/lib/steps/derivations/line-readings.ts`) returns each reading of a line, and the resolver refuses a line that reads in several ways, stating two of them or more. It holds two ways to divide a text and reads a text once however many divisions share it, and it refuses a line whose texts hold more characters than its bound, so the time to read a line that a call states is bounded. A statement isn't written in quotes, and a term that isn't quoted doesn't hold a connective, apart from a title and a domain that declares `holdsConnectives`, as a class expression's does.

Each place of a pattern states by its domain how loosely its statement may hold together. A place of the domain `clause` takes one clause, so its words bind more tightly than each connective: `not that`, `unknown whether`, a quantifier's check, a list combinator and `ensure` take one, and `not that A and B` joins `not that A` to B. A place of the domain `statement` takes statements a connective joins, as a qualifier, `until`, a waypoint's proof and both places of `if … then` do. So `on host 9, A and B` reads in two ways and is refused: a line states the qualified clause last, or names the joined statements as a waypoint and applies its outcome. A step's pattern doesn't hold a connective as a word, nor open with a connective's word in another form, which the step rule `ungrammaticalPatterns` holds.

### A line's statement

A resolved line parses to its statement (`StatementAst`, `modules/core/src/lib/steps/domains/statement-ast.ts`): the predicate its step proves, the outcome of the waypoint it applies or the step's method, and each argument by its pattern's placeholder in the pattern's order. An argument is an expression (`TExpr`): a literal the line states, a term the line resolves such as a variable's name, a nested statement, a list of statements, or a comparison whose operator is a store filter's. `whose`'s phrases, a variable's comparison steps (each declares the operator its pattern states through `compares`), an in-place property's checks and a class expression's facets read that one operator set. A statement also holds each option its line states: an optional group of the pattern without a placeholder, such as `ordered` in `declare( ordered)? set {domain} as {members}`, so `declare ordered set Sizes as "S" and "M"` and `declare set Sizes as "S" and "M"` state different statements. A waypoint line reads as the rule it states through the pattern of the step that states it: its outcome ends at the line's first unquoted `with`. A call states the statements a connective joins as a line writes them, `{"statements": "A and B"}`, and a call whose line would read as another statement than the call states is refused (`misreadOf`). A statement a line or a call holds resolves to a step, and not to prose, since prose passes without an action and `not that`, `until` and `every` would hold on it. `astToLine` renders a statement as its one canonical line through the same pattern, so a line renders as written where it states its values canonically, and a line, a call a transport carries and a contract's sentence state one step where their statements are equal (`modules/core/src/lib/steps/pipelines/statement-asts.ts`). A call of a waypoint by its outcome and its values dispatches from its statement: the statement domain's value carries the call's statement and the line it renders as, the statement reaches the step that holds the waypoint's rule with each value as its placeholder's literal, and the line is the line the call's record holds (`dispatchedStatement`, `modules/core/src/lib/actuality/pipelines/resolver.ts`). A call's statements parse as a line's do (`Resolver.withStatements`): a call with a statement that doesn't resolve to one step is refused as it arrives, with the cause `invalid` at the parameter that states it, as a line is refused as it loads, so `not that` and `until` don't read a statement that states nothing.

### Waypoint Resolution

A waypoint is a rule, which WayfareStepper holds as resolution reaches its line. A `Wayfare:` runs to its last `waypoint` line, and each waypoint's wayfare is the wayfare's lines before it. The wayfare's title is the description of each waypoint it states, which the step input, the Unification view, the step definitions and the language server show; a waypoint under a wayfare without a title is refused as resolution reaches it. A saved waypoint's title is its outcome. Its writer holds each action that its lines require, or the save is refused, and the record lists those actions with its writer's reads (`actionsApart`). However the waypoint is reached, its lines hold those of the listed actions that their caller holds (`savedLinesContext`), and nothing in them is the instance's own work. They sign as a party only under a delegation of the action to their caller, whose holder so lets the lines choose what is signed under it, and a request they send to another host isn't signed as the instance. A record lists no action for lines it wasn't saved with, as after an import, so they don't run until the same lines are saved again. The list outlasts the delegation of whoever saved it: who may remove the record ends it. A feature's rule applies in that feature, and a background's or a saved waypoint's in every feature. A line unifies with a rule's outcome where the outcome's pattern parses it: the outcome is the waypoint's name as written, and each placeholder takes the line's term, so `ensure The table is laid` unifies with `waypoint The table is laid with ...`, and `ensure dinner is ready` with `waypoint {m:meal} is ready with ...`. Such a line resolves to WayfareStepper's `apply` step, which holds the rule, and the logic engine applies it. A line that states an outcome alone runs the wayfare where the proof doesn't hold, and in a proof an outcome is a goal that its rule's proof proves. An outcome's proof is the reasoner's: `modules/logic/src/rules/waypoints.n3` states a waypoint's outcome as holding where each line of its proof holds, an outcome in a proof is a backward goal of the same EYE session, a step is a call of the line's proof, and an outcome whose proof doesn't hold is unknown, since a proof that doesn't hold doesn't make its outcome false (`modules/logic/src/pipelines/waypoints.ts`). The keys of the applications above a goal, each an outcome with its arguments, pass down across the proofs of steps whose statements nest a session of their own, so the bound of nested applications holds across sessions, and a proof that nests more than `MAX_NESTED_SESSIONS` sessions is refused as unknown. A waypoint whose proof or wayfare applies itself again, directly or through other waypoints, is a cycle: WayfareStepper refuses the rules that state one as actuality starts, and a saved waypoint that closes one as it is saved, with a remedy that opens the first waypoint's declaration (`modules/core/src/lib/actuality/pipelines/waypoint-cycles.ts`). The waypoint effect performs an outcome in TypeScript (`modules/logic/src/pipelines/prove.ts`): ensure's proof, wayfare and proof again, P ∨ (¬P ∧ [A]P), a line run alone's proof and wayfare, P ∨ [A], and each application's record; the wayfare's lines are proved as a proof's steps are, and `haibun.pl` holds only the closed proof of a line. `ensure "domain"` ensures a domain goal: it proves the goal over the producer rules, and where only its plan would prove it, calls the plan's steps and proves the goal again; the resolver takes a line whose term names a registered domain to it, and every other `ensure` line to a waypoint's.

## Phase 4: Executor

The Executor runs resolved features through stepper lifecycle methods. Actuality starts here: from this phase on there is a live system, and each step it performs adds to its results. Steppers that implement `IStepperCycles` take part in actuality through these cycles:

```
startActuality(features)     
  startFeature(feature)      
  featureStarted(feature)    
    startScenario(scopedVars)
      beforeStep(step)       
      [ACTION]               
      afterStep(step, result)
    endScenario()
  endFeature()
  featureEnded()
endActuality(results)
```

`featureStarted` runs once each stepper's `startFeature` has returned, and urakata-stepper registers in it each declared ticker
whose options start it. `endFeature` finishes and records a feature's work, and `featureEnded` runs once each stepper's `endFeature` has
returned and releases what a stepper held for the feature: its authority, its pages, its server and its store. MonitorStepper writes the
feature's report in `endFeature`, after the steppers that record there, so the report reads under the feature's authority and from its open
pages. `declaringType(label, domains)` runs before a type that a step or a saved
declaration declares registers: a store makes the type's table in it, and a store that can't refuses the declaration. Throughout actuality, `onEvent(event)` is called for each lifecycle event, log, or artifact. Monitors use this to observe and record actuality.

For example, when `click "Sign In"` executes:
1. `beforeStep` debugger can pause here
2. `onEvent` broadcasts the step start to monitors
3. WebPlaywright's `click` step action runs
4. `afterStep` monitors record the result, and each rule over step records that `after every` states proves its statement. WebPlaywright fails the step where the page threw an uncaught error during it, and reads the page after each line of a feature for the targets a module declares as faults: a fault that no line located fails the line after which it leaves the page, or the feature's last line where it stays (`modules/web-playwright/src/pipelines/page-faults.ts`)
5. `onEvent` broadcasts the step completion to monitors

## Logic System

Haibun includes logical constructs for expressing verification rules declaratively. It uses first order logic to reason about objects and their relationships using values from any step.

### Negation

`not that statement` holds where its statement is refuted, is refuted where its statement is proved, and is unknown or a contradiction where its statement is. It negates a step's line and a statement of facts, and a contract's negated statement reads through it, such as `not that {capability} is revoked`. A missing fact makes a statement of facts refuted only where its relation is declared complete:
```
not that variable status is "Error"
```

Its products hold the failure: its `cause`, with the cause's fields and its remedy, and the failing step's `seqPath`. A feature that expects a failure confirms it was the expected one by binding a name to the negation and reading its cause:
```
given secondRun as not that run all the tests in "once"
variable secondRun.cause is "lifecycle"
```

A statement that is unknown leaves its negation unknown: a comparison of a variable that isn't set or of a field its record doesn't hold, a statement whose argument doesn't read, whose context doesn't open, whose line doesn't resolve or whose step throws, a call its caller may not make, a goal without a fact, and a claim the records don't prove are each unknown, which isn't false in the open world. `unknown whether statement` holds where its statement is unknown, and is refuted where its statement has another verdict. Its products hold why the statement is unknown, with the action a refused call lacked, so a feature states an expected refusal through it:
```
given refused as unknown whether holding only "Read:unrestricted", given x as "2"
variable refused.action is "VariablesStepper:given"
```

### Conditionals

`if condition then action` proves the action where the condition is proved, and has the action's verdict. A condition that is refuted leaves the implication proved, and its action doesn't run. A condition that is unknown or a contradiction gives the implication that verdict, with the condition's reason:
```
if variable env is "staging" then given debug as "true"
```
An action that runs again up to a condition is a statement of `until`. A block binds a name once, so the action that binds a name again is a waypoint whose wayfare holds the binding:
```
Wayfare: Move the phase on
given phase as the value after phase
waypoint the phase moves on

until the phase moves on and variable phase is "prod" within "5s"
```

### Quantifiers

Quantifiers check **collections** of data without writing loops:

- `every x in domain is statement`: Universal quantifier (∀). Passes if statement succeeds for all values.
- `some x in domain is statement`: Existential quantifier (∃). Passes if statement succeeds for at least one value.

The bound variable `{x}` is available within the nested statement. A member domain returns its members as records, and a
statement reads a member's field as the variable and the field joined by `.`: `request.status` is status(request). A list
combinator stated before the quantifier selects its members at the store. From the example:
```
every request in http-trace is variable request.status is less than 400
```

This reads: "for every request captured in http-trace, verify that its status is less than 400."

Quantifiers, like other Haibun steps, are compasable. The nested form `every
... is some ... is ...` expresses "for all X, there exists Y such that
predicate(X, Y)":
```
every host in http-trace hosts is some domain in Allowed domains is matches {host} with "*{domain}"
```

### Rules

A waypoint states a rule H ← P. A placeholder of its outcome that names a domain ranges over that domain:
```
Wayfare: Cooked meals are edible
waypoint {meal: Meals} is edible with variable {meal} is "cooked"
```
`after every StepperName, statement` states a rule over step records: after each step of that stepper that a feature's line
states, the statement is proved under the step, apart from a step of the statement's own action.

A waypoint's outcome whose proof doesn't hold is unknown: the records state what holds, and a claim over the ontology and the
records (`individual … is a …`, `every … is a …`, `some …`) is how a feature states knowledge. `unknown whether statement` holds
where the statement is unknown.

A claim is an entailment check over the ontology and the records, K: it holds exactly where its axiom is entailed
(K ⊨ axiom), is refuted where the axiom contradicts K, and is `unknown` otherwise, where K doesn't entail the axiom and
doesn't contradict it. Validating a claim's line returns what it checks beside each value's reading, and its result and its step's
record state the task, the entailment, the verdict and the proof or witness:

| claim | axiom checked | OWL reasoning task |
|---|---|---|
| `individual X is a E` | `ClassAssertion(E X)` (Manchester `Individual: X Types: E`) | instance check |
| `every E1 is a E2` | `SubClassOf(E1 E2)` (Manchester `Class: E1 SubClassOf: E2` where E1 is a named class) | subsumption check |
| `some E` | a named individual entailed to be an E, without an axiom | instance retrieval (non-empty) |

The engine doesn't hold facts. A quantifier reads its closed set, a domain's values or its members, through
one effect within the line's authority. Actions and views read and write the store directly.

A line that reads as until states how long it proves its statements again, or it doesn't resolve. A proof that stops on an
exception, such as a wait for a node that isn't the until open at its position, fails its line with the line and the cause,
ends each record it opened, and the features after it run as `HAIBUN_CONTINUE_AFTER_ERROR` states.

### Work off the event loop

Core's worker pool (`IWorkerPool`, `modules/core/src/lib/workers`) runs CPU-bound work that would hold a process's event loop as
named tasks: a task module exports `runTask(schema, run)`, its input and output are parsed on each side, and each effect it
requests of its process crosses its own port. The pool holds at most 8 workers of 512 MB heap, one task each at a time, releases a
worker idle for 30 s, and sets `--no-wasm-code-gc`, a workaround for a V8 defect that aborts a process when workers share
WebAssembly code. I/O runs asynchronously instead: git through `execFile`, gzip through zlib's threads. The cli watches the event
loop of each process it starts (`watchEventLoop`), warns where a stretch holds it past 500 ms, naming the phase in progress (the
start's phase, a stepper's cycle method or a step), and states the delay's summary as the process ends.

### Description logic and the reasoner

Knowledge is open world: OWL 2 at the RL profile states it, and N3 rules run by EYE evaluate it
(`modules/logic/src/adapters/eye.ts`, `modules/logic/src/pipelines/reason.ts`). EYE runs on the swipl-wasm runtime the step
program uses, as tasks of core's worker pool (`modules/core/src/lib/workers`, `modules/logic/src/adapters/eye-task.ts`) so a
session's computation doesn't hold the process's event loop, one session at a time, in one runtime that a reset returns to what it held before its first session; a session
started within an effect of a session runs at once on a runtime of the next depth, which is dropped once it is idle. A rule
reads the store through the `h:read` built-in, which yields the read effect a proof's read yields, and performs one of a
proof's effects through `h:effect`. A type declares its named graph complete with `complete: true`, and a rule's
scoped negation (`log:notIncludes`) applies only over a complete graph, which the pipeline states as one formula. A graph is
complete only to a reader at or above its type's access level; below it the graph is open, and a claim its records don't prove
is unknown.

Each term of haibun's namespace has a document at its own IRI. An instance serves `/ns/<Term>` as Turtle, or as a page where
the request prefers HTML (`modules/shu/src/pipelines/namespace-routes.ts`): a class, a property, a type's shape, and a
vocabulary whose terms are fragments, such as `/ns/shu` for the page targets. `/ns/` lists them, `/ns/ontology.ttl` states
them all, and `/ns/caveats/v1` is the context a delegation's caveats are signed under. `npm run namespace -- <directory>`
writes the same documents as files (`modules/core/src/lib/records/pipelines/namespace-files.ts`), which the Namespace
workflow publishes to the repository that the variable `NAMESPACE_REPOSITORY` names, and `npm run namespace -- --check`
compares the published `@context` with the one the types declare. The description of a type that a person declares in a
feature or a call isn't stated, since every reader may read these documents.

A type, a field or a rule that names a term of another vocabulary names one that the vocabulary's published document defines. `scripts/published-terms.integration.test.ts`
compares the terms of `vocabularies.ts` and of the reasoner's rules with the names those documents define, which `scripts/published-terms.json` keeps. `npm run published-terms`
reads the documents again, and `npm run published-terms -- --pages` opens the page each term's link leads to (`termPage`). A type that no standard defines states no `type`, and is a
class of haibun's own vocabulary or of the repository that declares it.

`modules/core/src/lib/records/derivations/owl.ts` derives the ontology as OWL 2: each type's class `hbn:<label>` with its
declared `@type` IRI and its superclasses as superclasses, and each link relation with the union of the classes that declare it
as its domain and the union of the classes it reaches as its range. `show axioms of {view}` states each term's axioms in DL
notation (`modules/core/src/lib/records/derivations/axioms.ts`). `individuals of {expression}` returns the records a class
expression in Manchester syntax entails as its members (`modules/logic/src/pipelines/members.ts`); others may exist. Each field
and edge of a type is a property of its own, `<vocabulary>:<label>.<field>`, a subproperty of its relation, in the vocabulary
that defines the type's terms (haibun's, or the one a type names as its `vocabulary`), unless it declares a standard term or is
named for its relation; so two fields that share a relation stay apart, and a read of the relation reaches both.

A class expression is the one filter language of records. Core reads it (`modules/core/src/lib/records/derivations/class-expression.ts`,
each reader citing its production of the W3C OWL 2 Manchester Syntax grammar) and compiles the part a store's index runs to the
store's filters (`compiled-expression.ts`): a named type, a field's or a relation's `value`, an `or` of one property's values,
the facets `>=`, `>`, `<=` and `<`, and a `pattern` of plain text as `contains`. The reasoner reads the rest: a subclass, `some`
over a relation, `inverse`, a field the type doesn't compare, a pattern that isn't plain text. A caller states a graph query's
records as an expression (`RecordQuerySchema`), never as filters; `RecordQueries` compiles it, narrows a read to the members
the reasoner entails where a part needs entailment, and the page states where each part ran (`ran`). The page sends an
expression's text, and builds the expressions of its own reads as parts, which the graph it holds compiles where the site
doesn't respond. The page's address states one expression for each type (`GRAPH_PARAM.QUERIES`), and each view that lists records of
several types is narrowed by it: the graph, and the Unification view, which reads the members among the records it lists
(`SelectedRecordsController`). Their settings offer the same controls (`typeQueriesTpl`), generated from what each type declares,
so a view names no type or field to filter by. A list combinator's filter reaches a graph query's read as a conjunct of its expression.

GraphSourceStepper's `show axioms of {view}` returns the axioms of what a graph view shows under its filters, its limits
and its time cursor: an individual frame for each record with its class and facts, a class frame for each type, and a property
frame for each link relation of its edges, each in Manchester syntax and DL notation, beside the view they state
(`modules/shu/src/domains/graph-view.ts`). A graph view reads those axioms as a source format, which
`modules/shu/src/page/graph/domains/sources.ts` declares as data: a step that returns the axioms, its label and its file's
extension. The axioms open in a pane of their own, the component its domain declares
(`modules/shu/src/page/graph/components/shu-graph-source.ts`), from the graph view's ¶ control or from the step's products:
each frame with its DL notation, the statement and the record behind it on hover, a link to the record or the class it states,
the summary of its kinds, a copy and a download of its text, and the arrow keys, Home and End to move through the lines. The
pane holds the view it reads, and the lines that state the record a reader is on light.

The graph view's DL view is one of its view choices: the same scene, nodes and edges, with the axioms mapped onto them
(`modules/shu/src/page/graph/derivations/axiom-overlay.ts`). A Class record carries its class's axioms, an edge its property's,
and a record the type it asserts (∈) and the types the ontology entails (⊨ ∈). A node a reader chooses in it opens the node's
column, as it does in every view, and an open axioms pane moves to the frame that states the node, since the pane follows the
page's active record. An edge a reader chooses opens the frame that states it in the axioms pane.

### The unification

`show unification` states what actuality can prove and what it has proved (`modules/logic/src/pipelines/goals.ts`): the steps on offer, each goal's resolution over the producer rules, the waypoints, the watched statements, the features of this actuality, the lint's findings over the step graph, the chain of features and waypoints, and the steps no line of either states, the runs of the suite whose store the actuality reads, and its criteria. A criterion is a requirement or a test case in EARL's terms, each once by its address (`modules/core/src/lib/records/derivations/criteria.ts`). A test case is a waypoint, a watched statement, a feature of a suite's config, a claim, a quorum or a check, judged by its own latest verdict. A goal isn't a criterion: it is a query of the logic program, which the reasoner proves backward over the rules each step's output states. A requirement is a record whose type's class is a subclass of EARL's `TestRequirement`, directly or through other classes; its parts are the targets it states `dcterms:conformsTo` to, a test case or the file that defines tests, and each requirement that is part of it. Core reads the requirements, their edges and their tests' latest assertions in bounded reads (`readCriteria` in `modules/core/src/lib/records/pipelines/task-states.ts`), and the reasoner derives the rest (`modules/logic/src/pipelines/requirements.ts`). One session reads the ontology under the rules of OWL 2 RL and returns the types whose records are requirements; a registry holds its result until its steps change. Another reads the records under `modules/logic/src/rules/earl.n3` and returns each criterion and its verdict, as Belnap's conjunction of four values: a requirement is told true where each part is told true and told false where any part is told false, a test case is told true by `earl:passed` and false by `earl:failed`, and a requirement that no test is part of is unknown, which its derivation states. `derivation of requirement` states the proof of one requirement's verdict as frames, which the axioms pane shows. The Unification view lists the criteria in one section for each facet, a requirement's class or a test case's kind, each section opening with the link to the paragraph of the guide that explains its entries (`sectionPhrase`), what failed first, then what is stale or assumed, then what is proved, then what is unknown. The guide states the standard term of each, linked to its IRI. The view is a walk through one graph (`unificationGraphOf` in `modules/shu/src/page/derivations/unification-entries.ts`). Its nodes are the entries, the steps, and the types and records that steps and features share. Its edges are the relations that have a name from each end (`INVERSE`), and the nodes at both ends state each: a requirement is tested by a feature that tests it, a feature wrote a goal that is written by it, and a goal is returned by a step that returns it. A press on a row opens its relations beneath it, each a list under its name, its term and the tally of its states, whose rows open the same way, so a reader follows any relation in either direction. A relation that leads only back to the row above isn't listed, and a node that the way holds already doesn't open again. What an entry relates to that is no node, as a file or a record, is linked in its column. An entry that is part of another has its place beneath it, and a feature beneath the config that runs it. The section of the features links the entry that states them in review order. The outline is a component that reads no type (`modules/shu/src/page/components/relation-outline.ts`): a view gives it the relations of a node, the row it draws for one, and the lists its reader opened (`open-lists.ts`). A vertical line in a view states depth alone, by one style (`depthCss` in `styles.ts`), and the lines over the row pointed at take the accent; a state is its mark and its word. A badge opens the derivation of its entry's verdict, and a name its entry's column. Each file a criterion names links its source where a package holds it (`modules/core/src/lib/records/pipelines/criteria-links.ts`): a target a requirement conforms to, a feature's file by its path and its config's file by the config's heading. A badge copies its mark, its state and why it holds it, as its tooltip states them. The goals stand after the criteria, in a section closed until a reader opens it or the address names a goal. The domain chain stands with the types: a type's pane offers it as its step domains view, which the site's graph presenter draws beneath the lint's findings (`modules/shu/src/page/graph/controllers/step-domains-controller.ts` over the projection of `modules/shu/src/page/derivations/project-domain-chain.ts`), read again as steps end, and each node of the chain opens what it stands for: a goal's domain its entry in the Unification view, any other domain and a field the view of its type, a waypoint its entry, a feature its file or the record of its waypoints, and a fact the step that produced it.

A view shows what it shows in the graph through one control, the graph's mark beside the words that name what the graph shows (`modules/shu/src/page/components/graph-shown.ts`). Each view states its graph in one method, `graphShown()`, as a `TGraphShown` (`modules/shu/src/page/derivations/graph-shown.ts`): a scene, a layout, the types drawn, each type's query, and the record marked. A view of one record marks it with what it links to. A view of several draws their types, in the scene its one type declares, or along time where each type declares when its records start. An index or a filter column adds its query, the Unification view states the proof scene from left to right, and the log states its steps from left to right. The page's address holds each of these as a parameter (`GRAPH_PARAM` in `modules/shu/src/page/domains/route.ts`), so a link opens the same graph, and the graph shows them without storing them over its reader's own choices. An address that names a type or a field the catalog doesn't declare is refused whole, as a malformed one is. A record's detail offers each built-in scene that draws its type, and the Unification view heads its sections with each scene that draws its criteria's types where more than one does.

A link and a node that name one record are hovered together, by the link's address alone. A reader who points at a link hovers its node in each graph (`followPointedLinks` in `modules/shu/src/page/components/ref-navigation.ts`), and a graph that follows brings the node where its label is read and returns the reader's view as they point away (`CameraController.point`), and a node the pointer is on marks each link to its record in each pane (`markLinksTo`). The mark is one rule in one sheet that the root of each view adopts by reference, selected by the addresses that name the record, so it needs no listener or state in a link, and a link drawn later is marked too.

A scene opened about a record draws that record's way and nothing else (`recordsAbout` in `modules/shu/src/page/graph/derivations/about.ts`): each record that leads to it, and what all of these lead to. A press on another record marks that one and leaves the graph about the first, and the control that prunes the graph shows the whole scene again. About a delegation, the way is its parents to the root and what was made under it. About a key, it is each delegation to the key or by it, with their roots. The address can state instead that the graph is about who may read the record (`GRAPH_ABOUT`): it then draws each delegation that allows the read, with its way to the root, decided by the rule a call is allowed by (`actionUnder`) over the record's own address. The edge from a delegation to its parent states what the delegation narrowed, by `attenuationOf` in `modules/core/src/lib/domains/actions.ts`, read from its signed document as the graph is drawn. Each delegation is read under the page's key, so the graph states none that the page may not read.

Each place that uses a permission links to that graph through one function, `authorityLinkTpl` (`modules/shu/src/page/components/authority-link.ts`): the page's key in the permissions panel, a permission the page holds, each key a turn acted under, the key a refusal names, and a record's access level. It offers no link where the site's types don't state the authority scene or the page may not read delegations.

A press on a pane's title and the column actions reach the same target for each tap action (`findTapTarget` in `modules/shu/src/page/components/shu-element.ts`): the pane's view where it supports the action, else the pane. An action that neither supports isn't offered. The actions bar is a pane too: its header shows its applied actions and opens its own column actions without changing the active record. Each view's copy is what it shows, as data: one record as Markdown and HTML with its links (`record-copy.ts`), and anything else as the JSON of its summary.

A pane's details, which its inspect tap action opens, are the same list for every pane. Their Access row states each action the pane's steps require, once, with those the page lacks first. An action links to its own column, which states what it allows and who can delegate it, and beside it are the pane's steps that require it and, where the page may read its record, the delegation the page holds it by. The steps are the ones that open the pane (each step whose products are the concern the pane's view presents), the ones its views offer at any depth, and the step of each form it shows. An action that a call in the pane was refused for is in the list as refused, even where the page reads that it holds the action, until a call of a step that requires it returns. The controls of its steps lock by what the page reads, so a press sends the call again and the gate decides. Where the page lacks an action, the pane's header has a lock whose title says how many, and a press on it opens the row. `PaneAccess` holds this for a pane (`modules/shu/src/page/controllers/pane-access-controller.ts`).

A control that calls a step takes the step from `OfferedSteps`, by the step or by its name, which states the step to the pane that hosts the view. The view draws the control through one directive, `stepControl(offered, { title, name }, act)` (`modules/shu/src/page/components/step-control.ts`), written in the control's opening tag, which sets its title, its accessible name and its press. Where the page lacks the step's action, the control shows the lock with the action in its title and name, and a press opens the pane's Access row in place of a call the site refuses. `iconToggle` and a column's actions draw through it too. A view can't import `callStep` or `requireStep`, press an offered step or write a locked title itself (`modules/shu/src/test/data-access-scan.ts`), so each control's step is one its pane states, and none leaves out a part of the lock. `<shu-refusal>` states each refusal it draws. Both read the page's authority through `pageMay`, which holds what the page was delegated and what its key invokes with its own root, and both draw again as that changes. `pageLacks` is the page's one reading of whether it may call a step: the first action it lacks of those the step requires. Each list of the steps the page may call filters what actuality declares by it, rather than by the `callable` of a step's read, which states what one delegation allowed when the list was read. A page that hasn't read what it holds lacks nothing it can state. The page reads its delegations again when a person opens a pane's access, and when the page is shown again while a pane lacks an action, so an action delegated in the meantime needs no reload. Where that read fails, the page keeps what it held, and the Access row shows the refusal. The words for who holds an action are in `modules/shu/src/page/components/held.ts`. A step that a view calls to read what it shows isn't in the list until a call of it is refused.

An act that its gate refuses before its step runs changes nothing, and its refusal states that first. The page's pipeline of a call (`modules/shu/src/page/pipelines/call-step.ts`) adds the actions the step requires to the refusal, as `unrun`, where the gate refused an action the step's declaration requires, or the proof the call presented. The refusal's verdict stays unknown, since a refused call isn't judged. `<shu-refusal>` links the action and opens the pane's Access, and the pane reads its authority again where it held the action, so its locks agree with the refusal.

## Domains

Domains are **safeguards**. They define exactly what values are allowed, preventing typos and invalid data from breaking tests. Often useful for observations.

```gherkin
declare set allowed-hosts as "example.com" and "cdn.example.com" and "api.example.com"
declare set log-levels as "log" and "info" and "warn"

unknown whether given endpoint as allowed-hosts:"tracking.adnetwork.com"  ;; the binding is refused, since the set doesn't hold the host
unknown whether given severity as log-levels:"error"
```

A domain's membership, `{value} is in {domain}`, is the predicate `member_of(V, D)`. Ordered domains enable comparisons and
state transitions, often useful for waypoints, and a comparison reads the order the declaration states, `precedes(D, A, B)`.
`given {what} as {value}` reads two value terms in its value: `x + n` and `x - n` over numbers and variables, and `the value after x`,
the member of x's ordered set after its value, which stays at the last member. A term refuses where a variable it reads isn't set,
a value it adds isn't a number, or a value isn't a member of its ordered set.
```
declare ordered set request-status as "queued" and "loading" and "complete" and "error"
given api_state as request-status:"queued"
given next_state as the value after api_state
variable next_state is "loading"
variable next_state is less than "complete"
```

### Bindings

`given {name} as {value}` binds a name to a value, and `given {name} as {statement}` binds it to what the statement returns (`modules/core/src/lib/steps/domains/binding.ts`). A text that reads as a statement is one, and any other is a value, which is one of these forms:

| Value | Form |
|-------|------|
| A text, in which a name in braces is filled with its value | `"Hello {who}"` |
| A number | `30` |
| A list | `"dinner" and "lunch"` |
| JSON | `{"port": 8080}` |
| A value of a domain | `page-locator:"#alerts .item"` |
| Another name, or a path into its value | `reply.author` |
| A value term | `counter + 1`, `the value after phase` |
| Random characters | `10 random characters` |

A text in quotes on a line is a template, whichever step takes it: a run fills each name in braces once, before the step reads the text, and a line whose text holds a name that isn't set is unknown. The JSON that a line states is a template too, in which a value stays the one value of its place. A parameter's domain whose text has a syntax of its own states how the text takes a value (`writes`): the address of `show view` is a query, so a value filled into it is percent-encoded and an id that holds `&` stays one value. A backslash before the brace states it as text, as `"\{who}"` does, and braces around anything that isn't a name, as in `"\d{3}"`, are text.

These texts are stated as written, with or without quotes, and nothing in them is filled:

- a title of a feature, a scenario, a wayfare or a waypoint, and a comment
- a declaration, such as the one `declare type` takes, a class expression, and the name of a domain or a background
- a record's data, as a step that writes a record takes it
- what a variable holds and what a call states, which are data

The domain of the step's parameter states which it is: one that is `written` takes the text as the line writes it, and one that is also `filled` fills the names in it, as the name of a variable and the members of a set do.

A statement that `on host` sends states the value of each name in it, apart from a name that the statement binds at the other host, such as a quantifier's member. A name that isn't set is refused before anything is sent, so the other host never fills it with a variable of its own.

A bare word that names no value is refused, so a text without its quotes doesn't pass as one. A name is one word or several, and doesn't hold `as`, `is`, `and`, `or` or `then`.

A name is bound once in a block, which is a feature's lines before its first scenario, a scenario or a wayfare. `BlockNames` (`modules/core/src/lib/steps/derivations/block-names.ts`) refuses a second binding as the feature loads, and names both lines. A later block reads the name, and can bind it again.

## Wayfares and Waypoints

Wayfares implement idempotent, goal-oriented testing. A waypoint's proof is an arbitrary statement that resolves to true or false, like every statement in Haibun. 

1. `ensure Outcome` first checks the proof (P)
2. If proof passes, skip the wayfare (efficiency)
3. If proof fails, run the wayfare (A), then re-check the proof

```gherkin
Wayfare: User is logged in
go to the login webpage
input token for username
click "Sign In"
given session as "open"
waypoint User authenticated with variable session is "open"

ensure User authenticated  ;; skips wayfare if already logged in
```

Waypoints can be parameterized:
```
waypoint Navigate to {page} with variable WebPlaywright.currentURI is {page}

ensure Navigate to mainUrl
ensure Navigate to haibunUrl
```

### Waypoint libraries

A step is a general-purpose primitive, and a combination of primitives that a feature states as one outcome is a waypoint. A
module ships its waypoints as a library, `@haibun/<module>/waypoints`: the module's `waypoints/backgrounds` directory, which its
package.json exports as `./waypoints` and `./waypoints/*` and lists in `files`. Each background exports the outcomes it declares as
functions, such as `testRuns.pass(where, seconds)` in `@haibun/cli/waypoints/backgrounds/test-runs.feature.ts`, and a feature
imports them to state an outcome, so the outcome's text is written once. The libraries are `@haibun/core/waypoints` (actuality's
declarations, such as `show shows`), `@haibun/logic/waypoints` (what the records of a feature's steps state), `@haibun/cli/waypoints`
(test runs), `@haibun/web-playwright/waypoints` (web pages), `@haibun/web-server-hono/waypoints` (served files),
and `@haibun/shu/waypoints` (views, and the ontology). An application's service names
`@haibun/core/waypoints` and `@haibun/shu/waypoints` beside its own, so their outcomes are offered where its pages are. It names
them once, in the `haibun-cli` call of its `serve` script, and its other launches run that script or read its bases through
`haibunCliCalls`.

An instance lists each waypoint in scope among its steps (`modules/core/src/lib/steps/pipelines/waypoint-tools.ts`), so a caller
finds a waypoint by the read that finds a step and calls it the same way. An entry of `show steps` and of `show step definitions`
states its `kind`, `step` or `waypoint`. A waypoint's entry states its outcome as its pattern, its outcome's placeholders as its
parameters, its wayfare's title as its description, the library that states its rule, and the actions a call requires: those of
`ensure`, and those of each line of its proof and its wayfare. Its method is `Waypoint-` and its outcome's words in camel case
(`waypointMethod`), such as `Waypoint-greetedWho` for `Greeted {who}`, which is its method over RPC, its tool's name over MCP and
for a model, and its option in the page's step input, marked `waypoint · <library>`. A call of it with a value for each
placeholder runs as `ensure` of the outcome with those values, and `matching "Waypoint-", show steps` lists every waypoint.

A config names a library by its package beside its own base, such as `"bases": [".", "@haibun/shu/waypoints"]`, which `haibun-cli <config directory>` reads.
A step that starts a run or an instance from a directory reads the same bases, and one that names libraries after the directory reads
those in place of them, such as `start a haibun instance from "service,@example/waypoints" on port 8737 as host 3`. A group's config names a stepper, the config it extends and a
`dependsOn` path by its package in the same way, such as `@haibun/cli/config.base.json`, and the cli finds the package from the
group's directory as Node does, so a group doesn't name a parent path.

What a feature needs running before its first step is the work of a stepper's start cycle where an option states it, rather
than a step without a parameter: WebServerStepper's RPC serves `/rpc` on each feature's web server, WayfareStepper states
each saved waypoint's rule from its record once the feature's store is open, and BROWSER_RELAY serves web-playwright's relay on
the feature's web server. An application's steppers do the same, such as a store that opens as each feature starts. A service
stays up after its features end where `HAIBUN_STAY` states it, which the launch of an instance sets, and its handshake states
that it serves once its features passed. A group whose features serve pages that run a script runs them on a server that
doesn't serve RPC, since a served file carries the artifact policy while the server dispatches `/rpc` calls.

A person finds an outcome where a step is found. The actions bar's step input lists each outcome with the steps, ranked as a step is,
marked `waypoint · <library>`, where the library is the package whose background states it, the feature that states it, or
`saved`, and choosing one opens the sentence form of `ensure <head>`, which is recorded and gated as every step is. The language
server completes an outcome with the same mark, and `show step definitions` lists each outcome as a predicate whose `waypoint` names its library.

Each repository holds its steps to the rules of `modules/core/src/lib/test/step-rules.ts` in `scripts/rules.test.ts` through core's rule suite, with a baseline in
`scripts/steps.baseline.json` that only shrinks: something runs each step, and the count of declared steps is in the baseline, so
a change that adds a step removes one it replaces, or the operator raises the count, as a bundle budget is raised. A step's pattern
doesn't filter, bound, page, order or count its own list (`limit`, `matching`, `whose`, `count`, `first`, `per`, a read's
`since {date}` or `from {n} to {m}`): a combinator applies each of those to a plain read, and a step whose such word selects what
it acts on, such as the features a test run runs, is listed in the test with why. A domain whose products hold a list of records
or a count declares its list. The commit hook appends each commit's net source lines and the change in its count of declared
steps to its message.

shu's `waypoints` base holds the waypoints of its views and of the ontology (`show the ontology of {term}`). Each outcome of a view names the view whose page it reads by its tag, and each wayfare calls only web-playwright's steps within
that view, reading the view's accessible document and the page targets every view shares:

```gherkin
scroll view "shu-monitor-column" to its end
until not that view "shu-monitor-column" shows row 1 first within "30s"
view "shu-document-column" is scrolled to its end
```

A view waypoint that states a state the page shows holds a proof that reads that state at once. A feature states that the state
doesn't hold as `until not that <outcome> within <duration>`: the negation reads the waypoint's proof alone and doesn't run its
wayfare, so each attempt of the `until` reads the page as it is, and the `until` waits where the state holds before it changes.

A graph view's outcomes read its accessible document, the reading beside the picture, which names each node it draws as its
chip reads and states the active node, a dimmed node and a pinned node as the picture shows them, the title of each group
box, and each lifeline a lane view draws, and is busy while what the graph shows still changes. An outcome that
every view benefits from, such as reading a control's value, is general; an outcome for what only the graph draws names the
graph:

```gherkin
open node "a@test.com" in graph "shu-column-pane[column-type='shu-polymorphic-graph-view']"
node "a@test.com" of graph "shu-column-pane[column-type='shu-polymorphic-graph-view']" is active
graph "shu-column-pane[column-type='shu-polymorphic-graph-view']" shows group "Email"
control "polymorphic-z-time" of view "shu-column-pane[column-type='shu-polymorphic-graph-view']" shows "connections"
```

The graph's layout, camera and pointer invariants are unit tests of the scene's parts against a real layout, without a
browser, and what only a drawn frame shows, such as when the scene draws and where a pick lands, is an integration test of
the page.


### List combinators

A read that returns a list returns it in its domain's shape, and its domain declares which array field is its list
(`list: listOf(schema, field)`), the field of each item that states its time for a list of records, and the companion fields
that narrow with the items; the products state how many items there are and whether that count is a floor (`total` and
`saturated`, `CountedFields`). A combinator is a step that proves the statement after its comma. Its `transformsList` states
its listing from its line's values, and dispatch passes the listing on to the last step of the statement, after the listings of
any combinator that encloses it. The step whose products domain declares the list returns its list as the listings make it,
innermost first, and narrows each companion to the items kept, so `matching "<method>", show step definitions` returns only
the steppers, domains, types and predicates that step names. A statement whose last step doesn't return a declared list is
refused. A read that takes a list query (`takesListQuery`) reads its list by the filters, in the order, from the offset and to
the limit the first listings state (`listQuery`), at its source, so its count stays its source's count; a graph query takes one
where it doesn't state its own page or order, and a filter only before the listings page the list. A list's products aren't kept on the step's event or as its fact, since the list is the
response. A caller over a transport states a combinator's statement as a call, `{ method, params }`, which reads as that
step's line.

- `matching {text}, {statement}` keeps the items that hold every word of the text, each in one of their values, without regard to case, so a word added to the text narrows the items
- `counting {statement}` returns the count without the items
- `limited to {count}, {statement}` keeps the first items, with the count of the whole list
- `ordered by {field}, {statement}` orders the items by a field they hold, as a graph read orders them
- `since {time}, {statement}` and `before {time}, {statement}` keep the records whose time is at or after the time, or before
  it, and refuse a list whose domain doesn't state its items' time
- `ordered by {field} descending, {statement}` orders the items the other way, and `skipping {count}, {statement}` keeps the
  items after the first, with the count of the whole list
- `whose {field} {comparison}, {statement}` keeps the items whose value of a field compares with a value: `matches` holds the
  text without regard to case, `is` equals it, and `is more than` and `is less than` order by it, numbers by size and any other
  value by its text, as `variable … is less than` does; a read that takes a list query compares each but `matches` at its source,
  such as `whose "folder" is "INBOX", list Email`. `falls under {concept}` equals the concept, a concept whose chain of broader
  concepts (`skos:broader`) reaches it, or a concept that matches one of those exactly (`skos:exactMatch`), which the step reads
  from the store's concepts as it runs, up to `MAX_EXPANDED_CONCEPTS`, such as `whose "hasBody" falls under "baking", list "Tagging"`. `limited to {count} per {field}, {statement}` keeps the first items of each
  value of a field and counts what it keeps, so `at least 2, limited to 1 per "subject", …` holds over two subjects. A filter of a list that was read
  in part, as one stated outside `limited to`, counts a floor, and a count above the floor is unknown
- `exactly {count}, {statement}` and `at least {count}, {statement}` return the list where it holds that many items, and are
  refused with the count it holds otherwise, so `until` waits for a count

Two steps compose with any statement. `as of {step path}, {statement}` proves its statement as of a step of actuality, so a
read that reads actuality at a step, such as `show unification`, reads it there. `as of {time}, {statement}` proves it as of a time,
as an ISO 8601 date and time with its offset, and its statement reads, so nobody writes what a rule allows later by stating that
time. `for each {what} of {list}: {statement}` proves
its statement for each item of the list's statement, with the item bound to the variable and each of its values bound as
`{what}/{field}`; the list's statement ends at the first colon outside a quoted term, so it composes combinators.

An ordering comparison of a time takes `the time of verification`, and a length of time before it, such as
`variable call.published is less than P14D before the time of verification`. That is the time `as of` states, or else actuality's
clock (`modules/core/src/lib/actuality/domains/verification-time.ts`). A period that hasn't ended by then is unknown, since time
alone ends it, so its refusal has the cause `unelapsed`, which states when the period ends, and the remedy `wait`. The record of a
step that compared such a period states `validUntil`, the earliest end among what it and the steps beneath it compared, except where a
more confidential step beneath it read the time: that step's record states the end, and a read of the verdict finds it there. One rule of
the staleness engine reads it for whatever shows the step's verdict: a standing query is evaluated again after that time, and a step
cell's write joins the queue with an invalidation of its step that is due then. `whose` doesn't take the time of verification, since
a filter leaves an item out and can't state that it is unknown.

Combinators compose, such as `limited to 1, ordered by "method", matching "Haibun-show", show steps`. The reads of actuality's
declarations are plain: `show steps` lists every step actuality declares, each with whether its caller may call it
(`callable`) and the steppers of its steps, and `show step definitions` adds the schemas of their arguments, the persisted types, and each
predicate that no definition states, since a step's method names the predicate it proves. A definition links the schema of its result, which
`show result schemas` holds, so a page doesn't load the schemas, and another instance reads them for the tools it states. The
declarations are derived once for each version of the
registry's steps, which changes as actuality emits `STEPS_CHANGED`. The list states its `version`, and so does a count of it, so a page whose stream opens again reads
the list only where the version differs. The reply to a call is compressed where its caller accepts it. A summary links its definition as
`matching "<method>", show step definitions`. The page reads the definitions once and holds the steps it may call beside every
step, so shu's step and action views state why a page can't call a step and which steps an action allows without another
read. The declarations derive records a reader reads as any other: the ontology's Class and Property records, which the class
browser draws, and a Domain record for each registered domain (`modules/core/src/lib/records/derivations/domain-records.ts`),
whose components the views picker lists. A domain that names a component a reader opens as a pane is a view, and its `ui.inspects`
states in one line what the view inspects, which the picker shows beside its title. Registration refuses a view without it.

## Steppers

### Core Steppers

| Stepper | Example Steps |
|---------|---------------|
| Haibun | `Backgrounds: name`, `Feature:`, `Scenario:`, `Pending scenario:`, `until statement within duration` |
| VariablesStepper | `given var as "value"`, `given var as show vars`, `variable var is "value"`, `declare set domain as "a" and "b"`, `{value} is in {domain}`, `variable var is less than "value"`, `matches {var} with "pattern"`, `given next as var + 1`, `given next as the value after var` |
| WayfareStepper | `Wayfare: name`, `waypoint Label with proof`, `ensure outcome`, `after every StepperName, statement` |
| LogicStepper | `not that statement`, `unknown whether statement`, `if condition then action`, `statement and statement`, `statement or statement`, `every x in domain is statement`, `some x in domain is statement`, `resolve goal`, `ensure "goal"`, `plan goal`, `advance plan plan with args`, `show unification` (with the chain's lint findings, which a type's step domains view lists) |
| DebuggerStepper | `debug step by step`; debugger commands: `step`, `continue`, `retry`, `next`, `fail`; `DEBUG_STEPPERS` names the steppers it pauses before as actuality starts |

### Web Steppers

| Stepper | Example Steps |
|---------|---------------|
| WebPlaywright | `go to the {uri} webpage`, `click "{target}"`, `click "{target}" by "placeholder"`, `input {what} for {field}`, `wait for "{target}"`, `wait until {target} is gone`, `hover over {target}`, `scroll {target} up a screen`, `in {container}, {statement}`, `see "{text}"`, `cookie {name} is {value}`, `take a screenshot` |
| WebServerStepper | `serve files at /path from "dir"`: `dir` is relative to the directory a run starts in, as every path a step takes is, and in one that `READ_DIRECTORIES` states. A served file requires `Read:unrestricted`, which a deployment serving a site allows without a delegation; the `RPC` option serves `/rpc` on each feature's server |
| A11yStepper | `page is accessible accepting serious {N} moderate {N}` |
| WebHttp | `fetch from {url} is "{expected}"` |

### Storage Steppers

| Stepper | Purpose |
|---------|---------|
| StorageFS | File system artifact storage |
| StorageMem | In-memory storage for tests |

## Member domains

A member domain returns its members that ended by the quantifier's start, so a step doesn't range over itself, its parts or a
later step. A statement reads each member's fields, such as `step.duration`. A domain that indexes its members' fields takes a
list combinator's filters and order, and its store applies them.

| Domain | Members | Fields | Provider |
|--------|-------|-----------|----------|
| `steps` | The feature's step records | each field of the record, `stepper` and `duration` in milliseconds | LogicStepper |
| `http-trace` | HTTP request IDs, each the method and path, with the origin of another site | each field of the request's record, such as `status` and `durationMs` | WebPlaywright |
| `http-trace hosts` | Hosts contacted: another site by its hostname, and this site, at each origin its web server states, by its principal | `name`, "This site" for this site; `requestCount` | WebPlaywright |
| `visited pages` | URLs navigated | `name` | WebPlaywright |
| `blips`, `watched blips` | Blip names, watched occurrences | `count`; a watched occurrence's attributes | BlipsStepper |

Steppers register sources via `getConcerns()` in their cycles.

## Monitors

Monitors receive `THaibunEvent` via `onEvent` throughout actuality. They track progress, emit telemetry, and generate reports.

| Monitor | Purpose |
|---------|---------|
| MonitorOtelStepper | OpenTelemetry traces to OTLP backends. Features become root spans; steps become child spans. |
| ConsoleMonitorStepper | Simple console output. |
| MonitorTuiStepper | Terminal UI showing live progress. |

## What a reader reads

A record states its access level, and `readableBy` (`modules/core/src/lib/domains/readable.ts`) decides which records a caller
reads. A record can name another record twice: by an edge, and by the field under the edge's key, which holds the id of each
record the edge reaches. A read leaves out an edge to a record its caller doesn't read, and `fieldsRead`
(`modules/core/src/lib/records/derivations/named-records.ts`) leaves the id out of the field. Every store and the records a
page holds apply that one rule, so a record, a projection of it, its quads, a group, a card and an export state the same
references to the same caller.

- A field that names one record is left out, and the record is returned with its other fields. A typed read (`readRecord`) returns a
  record whole, so it is refused where the type requires that field.
- A list keeps the ids that its caller reads. A list that keeps none is left out, or is empty where the type requires it.
- An id whose record no store holds stays, as its edge does.
- The quad store holds some types in its own layer and routes others to a backing store. A type is routed with each type that owns
  it and that it owns, since a change of a part is a change of its owner, and `registerStore` refuses any other route. Where a record of its own layer names a
  record of a routed type, the backing store decides whether the caller reads it: `unreadRecords` reads the names as the caller, and
  the ones that read doesn't return as the instance, so a record the backing store holds isn't named to a caller that doesn't read it.
- A standing query states the keys of what its evaluation read, at its own level. It leaves out the key of a record that a reader at that
  level doesn't read, and keeps the key of the record's type, so a write of the record still makes it due.
- A read doesn't state which ids it left out, so code doesn't take a missing reference for a fact about the record. It decides
  by what the record states: the root of a chain of capabilities is the one whose id is a root's, and not one without a parent.

Every store runs `describeAudience` (`modules/core/src/lib/test/audience-conformance.ts`), which has an entry for each read of the
store's port. A read added to the port compiles once it has one. The suite reads as an unrestricted caller before and after the store holds a
confidential record, by each entry, and the two outcomes are equal, refusals included. A record that names the confidential one then doesn't name it.

## The site of an instance

The records that a reader may read are a site: each page has an address, links the next ones, and is complete without scripts. The routes are those of `modules/shu/src/pipelines/list-routes.ts` and
`record-routes.ts`, and each calls the instance's own step as the reader of the request, so a page states what the step returns to that reader.

| Address | What it states |
| --- | --- |
| `/records` | The types that have a record the reader reads, or, with a query, a search of them all |
| `/records/<type>` | The records of a type, the latest first, as an ActivityStreams collection in pages and as HTML |
| `/records/<type>/<id>` | A record, in each format it is served in |
| `/sitemap.xml`, `/robots.txt` | The addresses of the lists and the records, for a crawler (sitemaps.org, RFC 9309) |

A list is narrowed by `search`, `from`, `to` and `page`. It offers a search where the store indexes the text of the type, and refuses one elsewhere.

- **Who reads a list.** A record's address serves an unrestricted record to anyone who has the address. A list names records to a reader who has none, so it is served as its caller reads: to a visitor only
  where the deployment allows `Read:unrestricted` without a delegation, which is the setting that lets the app's own lists do so.
- **The app.** A page at the address of a record, a list or a source states what it is of and links the app. Its script starts the app there only in a browser that has opened the app before, which it finds by the
  page's key. A visitor's browser then requests the document alone, which a shared cache can keep.

## What a shared cache keeps

A shared cache, such as Varnish in front of a public site, serves one response to many readers. The instance decides which responses it may keep, in one
place, and states it in each response: `SharedCaches` (`modules/web-server-hono/src/pipelines/shared-caches.ts`), which every address calls. A cache holds no rule of access.

- **Kept.** A response may be kept where its request proved nothing, its reader is bounded to unrestricted records, and it names what it was made from. Every other
  response states `private, no-store`, or has a cache ask the instance before each use.
- **Served while the instance is stopped.** A cache serves a response for 60 seconds (RFC 9213), and for an hour after that only where the instance doesn't respond, as while it starts again (RFC 5861).
- **Named.** A response names each record it states, each record its links reach, and the type of a list, by HTTP Cache Groups (RFC 9875). A group is a hash, so it
  doesn't tell a cache which record it is of. `modules/core/src/lib/records/derivations/cache-groups.ts` derives the groups of a response and those of a change.
- **Derived.** The records core derives from the declarations, such as each Class and Property, have one group together, since a type declared while the instance runs changes records beside its own.
  Its declaration is announced as a change of a record is (`declareDefinition` in `modules/core/src/lib/actuality/pipelines/declared-types.ts`).
- **Dropped.** A change drops its groups, by the events that keep an open page current. The step that made the change waits for each cache to confirm. Where the change made
  a record confidential and a cache didn't confirm, the step fails and names the cache. The instance then lets no cache keep a response until the cache has confirmed, and asks it again
  as a reader reads. So the 60 seconds bound a missed drop, and the hour as well where the instance stops before it could ask again.
- **Not dropped.** A change of a confidential record drops no list, since a list that is asked for again would tell every reader when such a record changed.

```mermaid
sequenceDiagram
    participant Anyone as Reader without a proof
    participant Cache as Shared cache
    participant Instance
    participant Writer
    Anyone->>Cache: GET /records/letter/l-1
    Cache->>Instance: GET /records/letter/l-1
    Instance-->>Cache: the record, CDN-Cache-Control, Cache-Groups
    Cache-->>Anyone: the record, Cache-Status: fwd=miss, stored
    Writer->>Instance: make the record confidential, with a proof
    Instance->>Instance: store the change
    Instance->>Cache: PURGE, Cache-Group-Invalidation
    Cache-->>Instance: 204, the responses of the groups are dropped
    Instance-->>Writer: the step is done
    Anyone->>Cache: GET /records/letter/l-1
    Cache->>Instance: GET /records/letter/l-1
    Instance-->>Anyone: 404, as for a record it doesn't hold
```

The `CACHES` option of the web server names the address where each cache takes drops. Where it is unset, no shared cache is told to keep a response.

## A window of time

A page of records, a count and a graph's sample each take a `window` (`modules/core/src/lib/records/domains/time-window.ts`), which narrows what they return
and count to the records it holds. A window states what places a record in it: when it was written, or when a caller of the store accessed it or read it.

- **Written.** A record is placed by the time it was generated, or by its valid time, when what it records happened (`validTimeFieldOf`). A record that states
  no valid time is placed by the time it was generated, and a record that states neither isn't in a window. The field that holds a type's valid time is
  queryable by that declaration, so a store with a query engine keeps a column of it.
- **Accessed or read.** The store's ring of recent accesses names the records. The ring is bounded, each access level apart, and holds no access from before the process started, so a
  window that begins earlier holds the accesses since. A read of such a window isn't an access of what it holds, and neither is a count. The accesses of a
  page's own copy and of the records core derives aren't recorded, so a window of them is refused there. The oldest `StoreAccess` record its caller reads
  states where the accesses begin, which a view reads as a page of one record, sorted by `generatedAtTime` ascending.
- The window narrows what a read selects. The records a card names and the ends of a record's edges are read whatever their time.
- A read of `reachedFrom` takes no narrowing, and refuses a window.

`windowed` (`modules/core/src/lib/records/derivations/time-window.ts`) derives the conditions, which each store compares as it compares a read's filters.
Every store runs `describeTimeWindow` (`modules/core/src/lib/test/time-window-conformance.ts`).
## Running for years

An actuality that serves requests runs until it is stopped, so each thing it does again and again touches as many rows
after years as after a day, and each thing it holds has a bound.

- **A store reads by a key or in pages.** `IQuadStore.query` names a subject, or a relation and the record it reaches. A
  backing store that holds every record of a type refuses a pattern without a key, and refuses `all()`; the quad store
  conformance suite checks both for a store that declares itself `keyed`. A type's records are read in pages through
  `readRecords`, whose limit is 1 to `MAX_PAGE_ROWS`. `FeatureVariables.clear` clears the graphs of its own layer and
  doesn't read a backing store's types.
- **Instrumentation has a retention.** A type that records actuality itself (`topology.instrumentation`) is kept
  by a persistent backing store for the days the store states, and the store removes the records past them that ended,
  that don't have a kept part, and that a record of a feature's data doesn't cite. `topology.countedBy` names the fields the
  store counts each removed day by, which are the fields a density groups and filters by, so a rail still marks a day
  whose records are removed. A count is added to and isn't computed again, and it keeps the names its records had: an
  update of a type leaves the counts as they are.
- **Each type declares what identifies its records.** `identity` is required, and states one or more of four forms, which a
  store tries in order: `key`, the fields that together identify a record; `made`, an id this instance makes; `named`, a
  name from outside with the source that states it, and what sets two records of one name apart; and `part`, a part of
  another record, whose type its id states too. `modules/core/src/lib/records/derivations/record-id.ts` makes every id from them, and no step or
  import writes an id's text. An id doesn't state a level, a store, a host path or a port. `modules/core/src/lib/test/identity-conformance.ts`
  runs over every type of a registry and a store: two sources that give one name write two records, in either order.
- **Records are updated to the shapes their types declare.** Code reads the declared shape alone. A store states the digest
  of the shape of each type's records (`storedShapes`), and `StoreUpdate` compares them as the store opens, before anything
  else reads it. Records of an earlier shape are rewritten through the updates that lead from it (`TRecordUpdate`), which a
  module states in its `updates` folder and its stepper names in `concerns.updates`. An update keeps each record's type
  and level, the activities that wrote it, its link to each record it owns, and the document a key signed, which no update
  can sign again. An update that states a record's id again (`named`) renames it with each link to it, each record that
  it owns, and each record whose own id reads a link to it. It is refused where another record has the name. The engine
  states the earlier name as the record's `hbn:wasRenamedFrom`, which no caller writes and no import states, so an earlier
  address opens the record for a caller that reads the record, and answers as an absent one to any other. A record that several others own is left to none of them, since the store
  can't state whose text it holds: it stays confidential, and the update's activity names it and each of its owners. A file
  that a record names moves within the directory of the kept files alone. It has both names until each record of the type is
  updated, so no record names a file that isn't there, and the update's place states the names to remove, which the next
  start removes where a process stopped before. No update
  removes a record: a revocation is read from a held record, so a removed one would make what it revoked valid again. Each
  page of records is one transaction with the update's place, so a process that stops partway
  continues from its last page as it next starts. A store that can't be updated is refused before anything in it changes:
  it doesn't state its shapes, or no update leads from one. The record of the update's activity states what was done, how
  many records it updated, its start and its end. An updated record links the activity of each update it passed through
  `hbn:wasReshapedBy`, a further influence in PROV's terms: an update isn't a writer, so a read of who wrote a record finds
  the activities it found before. The rules suite fails where a type's shape changes without an update.
- **A start-up ends what an interrupted actuality left open.** A process that stops before a step ends, by a crash, a kill or
  a restart, leaves the step's record and each record it is part of without an end, and the retention keeps them. An
  instrumentation type that states an end (`prov:endedAtTime`) also states its status (`schema:actionStatus`), the step that
  ended it (`prov:wasEndedBy`) and its actuality, which `ResourceRels.ending` returns and the registry requires. A persistent
  store's start-up ends each such record that another actuality left open, a page at a time by the index of the end: its
  status is `interrupted`, it names the start-up's step as what ended it, and its end is the latest time a record of its
  actuality states, the last moment a record shows its process running, so the record doesn't state that it ran longer than
  its process did. The running actuality's records stay as they are.
- **An artifact is reached through its record.** An Artifact record names its file by its artifact path (`artifactPathOf`):
  the file's path below the instance's artifact directory (`capture/DEST`), which starts with the directory of its actuality,
  each segment percent-encoded. Each reader reads the record and its file in its own call through `readArtifact`, so an address alone
  doesn't allow a read: a request for the address, a model's turn whose call names it, and a step that copies it. A reader that holds the file
  whole states the most bytes it takes. `/artifacts/<artifact path>` serves the file of a record its reader may read, and responds to a
  path no record names as it does to a record its reader may not read. It sends the file as it reads it, whole or as the range of
  bytes the request asks for (RFC 9110, section 14), so a video plays from any of its times. `AStorage` reads and removes a file by
  that path (`heldArtifact`, `removeArtifactFile`), and refuses a text that isn't the artifact path of a file and a file a link
  redirects. A file already gone isn't an error. A store's retention removes the file with the last record that names it, in the same pass.
- **A repeating condition is reported as it starts and as it ends.** `Conditions` (lib/machines/conditions.ts) holds a
  condition by its key from its first occurrence to its end, with how often it occurred. The urakata registry reports a
  ticker that fails each tick once as it starts failing, and once as it recovers or stops while it fails, through its
  `TTickReporter`.
- **What a process holds has a bound.** A stream's replay buffer holds 5,000 events. The counts of the paths under a call
  this host allocated a seqPath for, and under a ticker's tick, are released as it ends (`releaseSeqPaths`), so the counts
  hold the calls in progress and the features' own steps.
- **A page writes its device database one write at a time.** The page's device store of quads (shu `IndexedDbQuads`)
  starts each write once the one before it ends, and the facts that arrive while a write runs wait together for the next
  one, each in place of a waiting fact with its subject, predicate and graph. Writes that overlapped held one fact more than
  once and each later write read and removed every copy, and the browser runs each origin's databases through one queue, so
  the work a page queued grew with each write and outlasted the page.

## Variable Resolution

`FeatureVariables.resolveVariable()` resolves values based on origin. A parameter of a written domain (`statement`, `variable-name`, `domain-name`) takes the term the line writes, whatever its origin: `given x as 1` names the variable x, and never reads a variable called x. A domain that is also `filled`, as a variable's name is, has each `{name}` in it filled, so `given {who} greeted as "yes"` names a variable after the value of `who`.

For `Origin.defined` (the common case for unquoted variable references):

1. runtimeArgs: Check `featureStep.runtimeArgs[term]` (bound by quantifiers like `every x in`)
2. Environment: Check `world.options.envVariables[term]`
3. Stored variables: the variable of that full name, then a dot path into a variable that holds fields
4. Domain value: If the parameter's domain lists values (an enum) and the term is one of them, the term is that value, so `click "username" by placeholder` and `make an HTTP GET to ...` don't need quotes. A variable of the same name still wins
5. Otherwise the term is refused, and the message states to quote it to pass it as a literal. A dot path that names a field its variable doesn't have is refused with the fields the variable has

A number, a length of time for a duration parameter (`pause for 30 s`) and a term that starts with a symbol are literals as the line writes them. A variable's name starts with a letter, a digit or an underscore, so a term that starts with any other character, as JSON, a CSS selector (`#alerts`, `.item.active`), a path (`/api/items`) or a glob (`*.json`) does, isn't looked up, and a dot in it isn't a field path. Such a term is quoted only where it holds a quote, or a comma or a colon that ends its placeholder.

For `Origin.quoted` (quoted strings like `"literal value"`):
- The text states a quote as `\"`, and each backslash right before a quote, the closing one included, twice. Any other backslash stands for itself, as in `"\d+"`. `quotedTerm` writes a text as its term
- If `{varName}` syntax inside quotes, resolve via runtimeArgs → stored
- Otherwise, strip quotes and use as literal

For `Origin.var`: Direct lookup in stored values

For `Origin.env`: Direct lookup in environment variables

## TypeScript Features (Kireji)

For `.feature.ts` files, type-safe helpers generate BDD statements that support libraries:

```typescript
import { withAction, type TKirejiExport } from '@haibun/core/kireji/derivations/withAction.js';
import { wayfareHeading } from '@haibun/core/lib/domains/feature-headings.js';
import VariablesStepper from '@haibun/core/steps/variables-stepper.js';
import WayfareStepper from '@haibun/core/steps/wayfare-stepper.js';

const { given } = withAction(new VariablesStepper());
const { ensure } = withAction(new WayfareStepper());

export const backgrounds: TKirejiExport = {
    'Login setup': [
        wayfareHeading('Setup authentication'),
        given({ what: 'baseUrl', value: '"https://example.com"' }),
        given({ what: 'loginUrl', value: '"{baseUrl}/login"' }),
        'waypoint Authentication ready with variable baseUrl exists',
    ]
};

export const features: TKirejiExport = {
    'Login verification': [
        ensure({ outcome: 'Authentication ready' }),
        'go to the {loginUrl} webpage',  // Raw strings passed through
        'click "Sign In"',
    ]
};
```

## Extension Points

| Extension | How |
|-----------|-----|
| New Steppers | Extend `AStepper`, define `steps` object with `gwta`/`match`/`exact` patterns |
| Lifecycle Hooks | Implement `IStepperCycles` (`startFeature`, `afterStep`, `onEvent`, etc.) |
| Domains | Declare `TDomainDefinition` in the cycles' `getConcerns`: a schema that takes each form of the value and yields it |
| Member domains | Declare a domain's `members`, whose `read` returns the records a quantifier ranges over (`every x in domain is …`), with the fields its store indexes |
| Representations | Declare a type's `representations` in `getConcerns`: a media type and the function that returns a record's text in it. The step that reads a record, the record's address, its `alternate` link and its pane's copy each serve it. A type has one |
| Monitors | Implement `onEvent` to receive actuality's telemetry |

# How code is organized

Steppers, cycles and domains are how code extends haibun. Inside a module, each file holds one kind of code from the
table below, and each kind depends only on the kinds that "Kinds" allows it. A test reads each file's imports and fails
where a file depends on a kind it isn't allowed, so a function that mixes kinds fails where it is written.

## Areas

An area is a directory that holds the code of one concern: a store, a transport, a conversation with a model, a family
of views. Its files are of the kinds below, one kind per file, and the area's composition root in `root.ts` builds its
ports for the steppers that use them. An area that depends on another area is a subdirectory of that area's directory.
Its steppers and controllers import the composition root of each enclosing area.

## Kinds

Each kind except the stepper depends on its own kind and on the kinds its row lists. A stepper calls another stepper's
steps through `dispatchStep`, so a stepper doesn't import another stepper. A stepper imports domains because it returns
them from `getConcerns` and names their keys in its step patterns.

| Kind | Holds | Depends on |
|------|-------|------------|
| Domain | A declaration: a schema and its topology, given through `getConcerns` | core types |
| Derivation | A pure function from declarations: a read surface, a title, the concern catalog | domains, derivations |
| Machine | Statuses that events move: one state type, one event type, one pure transition and one table test | domains |
| Pipeline | One operation as pure steps over ports | domains, derivations, machines, ports |
| Port | An interface a pipeline reads or writes through: a store, an endpoint, a mailbox, a clock. An area's `ports.ts` holds only port types | domains, types |
| Adapter | I/O through a database driver, HTTP, a mail server, a model endpoint, a browser or the filesystem. An adapter implements a port, raises a machine's events and returns data. It doesn't hold policy | domains, ports, libraries |
| Composition root | The function in an area's `root.ts` that builds the area's ports from its adapters, and the area's machine instances from its machines, for the steppers and controllers that use them. A program's entry point, a file that starts with `#!`, is a composition root that also starts the pipeline of the program's operation | ports, adapters, machines, domains; an entry point's pipeline |
| Stepper | Steps that parse their input by domain, call one pipeline or send one machine event, and return products or a refusal. Its cycles connect lifecycle events to the same pipelines and machines | domains, pipelines, machines, the composition root of its area or of an enclosing area |
| Feature | A builder of features in an area's `features/` directory. It composes the steps of steppers into the steps a feature written in TypeScript calls | steppers, domains, derivations |
| Controller | A Lit `ReactiveController` a view holds. It reads the catalog's derivations and a machine's status, calls one pipeline or sends one machine event, and requests its host's update | domains, derivations, machines, pipelines, the composition root of its area or of an enclosing area |
| Update | What the records of an earlier shape become, in a module's `updates` directory. It is the one place that states an earlier shape. No kind imports one: a stepper's concerns name its file, which a store loads where its records need it | domains, derivations |
| View | A `ShuElement` that renders from the concern catalog and machine statuses, through controllers. A view imports another view | controllers, domains, derivations |

Operations that share a port belong to one class that receives the port in its constructor, and functions over plain
values stay functions. A test reads each file's exported functions and fails where three of them take the same port: a
type a `ports.ts` declares with an operation, `TWorld`, `IQuadStore` or `GraphStore` (`CR9`).

## One flow

1. Every request enters through `dispatchStep`: a feature line, an RPC call, an MCP call, a model's tool call and a
   page's call. The dispatcher applies the gate, validates the input and writes the step's record.
2. The step calls one pipeline or sends one machine event.
3. The pipeline reads and writes through ports, and adapters perform the I/O.
4. The step returns products in a declared domain, or a refusal that states its cause and its remedy as a control.
5. The record, its facts and its events reach actuality.
6. Views render what actuality holds through the catalog and the machines' statuses.

## Rules

- Only an adapter imports a database driver, `fetch`, `node:fs`, a socket or a timer. A domain, a derivation, a machine
  and a pipeline don't perform I/O, and a pipeline reads the time through a clock port.
- Every read of records calls one read function. It bounds the page, states whether its count stopped at a ceiling,
  refuses what it can't reach, and states an order that gives each record one position.
- Everything a view shows has a declaration, including the named graphs actuality writes, so every node, row and link
  opens to a record that states what it is.
- A view doesn't name a type or a field: it reads both from the concern catalog.
- A refusal states its cause and carries its remedy as data, which a page renders as a control.
- A value that is absent is refused with a message that names what is missing and what supplies it, or its type states it
  as optional and the code reads its absence by name. Code doesn't replace an absent value with a default: a constant
  after `??` or `||`, a parameter's or a destructured initializer, a schema's `.default()`, or a compose variable's
  `${VAR:-value}`. A caller without a read action doesn't hold a read level, and a read, a write or an event without a level
  is refused.
