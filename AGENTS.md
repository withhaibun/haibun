# Haibun agents guide

This document is designed for human and AI developers. It runs as a feature, with the steppers [config.agents.json](config.agents.json) names.

## What is Haibun?

Haibun is an orchestrator that extends behaviour-driven developmen with literary programming and simple logic approaches. It is designed to combine description, verification and proof in a single readable "executable" format.

The same file serves three purposes: defining expected behavior, verifying systems to that specification, and explaining the system to readers with up to date proof and artifacts such as screenshots and videos. All statements are reusable, built on a tested core and array of specialized steppers. Provided steppers usually wrap a widely used testing tool, such as Playwright.

> 👉 This document can be verified; lines starting with lowercase letters are steps. Run `npx haibun-cli config.agents.json` in the repository's root to execute all examples.

## What can be tested?

Steppers are modules that provide testing capabilities. They are configured via a command line or config.json file, and each may have their own runtime options. Use `--help` with haibun-cli and a config.json (typically, `npm test -- --help`to see configured options).

The main focus is Web applications, however Haibun provides steppers for other environments including APIs and file systems, and new stepper definitions are straightforward to create.

## Core syntax

### Case sensitivity rule

**Prose** (description) lines start with **uppercase or symbols**, analogous to the objective prose of Haibun.
**Steps** statements start with **lowercase** letters, analogous to the haikus of Haibun. Exceptions are Feature, Scenario and defined Wayfares.

    given example as "test"
    variable example is "test"

A line written as a sentence, which starts with a capital and ends with `.`, `!`, `?`, `:` or `;`, is prose. A heading such as `Scenario:` whose title ends with punctuation is still its heading. A line that starts with a symbol runs the step whose pattern matches it, and is prose where the step patterns don't match it.

Steps can also be written as Typescript modules, analogous to kireji, identified with .feature.ts. They can be mixed with text form and are displayed in text form as they run. Kireji provides syntax checking and code-based navigation. See [examples in e2e-tests](e2e-tests/tests/features/).

### Comments

Code comments are supported like this:

    given max_retries as 5 ;; allows retry logic

## Variables & Domains

Variables enable parameterization and reusable test configurations between environments. Domains act as **Types** (or Sets) in a formal system, defining a universe of valid values. Variables are **Terms** that must belong to a specific Domain ($x \in D$).

### Scoping

Variables and domains have Feature scope. A later scenario reads what an earlier one bound, and each feature starts without them.

A line binds a name once in its block, and a block is the lines before a feature's first scenario, a scenario, or a wayfare. A second binding of the name in the same block is refused where the feature loads, with both lines named. Another block can bind the name again, and the lines after it read the new value.

    given v as 1

    Wayfare: Demonstrate scoping
    given v as 2
    waypoint Variable changed by waypoint

    Variable changed by waypoint

    variable v is 2

### Variables

Use variables for configuration, test data, and efficiency.

    given base_url as "https://example.com"
    given timeout as 30

1. **Quoted values** (`"value"`) are **text**, in which a name in braces, such as `{base_url}`, is filled with its value. A backslash before the brace keeps it as text.
2. **Environment variables** (`$NAME$`) resolve from the `HAIBUN_ENV` context.
3. **Unquoted values** are resolved dynamically:
   - First, from any existing **Environment Variable**.
   - Second, from any existing **Defined Variable**.
   - Third, a value equal to a member of the parameter's domain is that member.
   - A number and JSON are literals as written, and so is a length of time for a duration, such as `pause for 30 s`. Any other unquoted value is refused, a waypoint's argument included.
   - If these rules don't apply, the step fails.

#### Examples

**1. Setting exact text**

    given preferred language as "English"
    variable preferred language is "English"

**2. Variable referencing (Unquoted)**

    given interface language as preferred language
    variable interface language is "English"

**3. Environment Variable**

Resolves from `HAIBUN_ENV` (set in `package.json` for these tests).

    given system override as $fromenv$
    variable system override is "envvalue"

**4. Environmental Fallthrough**

If an unquoted variable exists in the environment, it takes precedence.

    given external setting as fromenv
    variable external setting is "envvalue"

**5. Read-only Variables**

Environment variables cannot be overwritten.

    unknown whether given fromenv as "compromised"

**6. Strictness**

Referring to an undefined variable causes an error.

    unknown whether given missing setting as UndefinedVar

**7. Literals**

A variable's name is one word or several, of letters, digits, underscores, hyphens and apostrophes, each word starting with a letter, a digit or an underscore. It doesn't hold the words `as`, `is`, `and`, `or` and `then`, which end a name. An unquoted term that starts that way names a variable, and is refused where it doesn't name one, so a literal that starts with a letter is quoted. A number, and JSON, are literals as written. A value of a domain is the domain's name, a colon and the quoted text.

    given greeting as "hello world"
    unknown whether given unread as hello.world
    given endpoint as "/api/items"
    variable endpoint is "/api/items"
    given alert as page-locator:"#alerts .item.active"

#### Stepper variables

Some steppers provide variables that are updated when steps execute. For example, `WebPlaywright.currentURI` and `WebPlaywright.navigationCount`.

### Domains

    declare set roles as "admin" and "editor" and "viewer"
    given user_role as roles:"admin"

#### Soundness and Validation

Haibun enforces **soundness** by preventing invalid states. A variable cannot hold a value outside its domain.

    unknown whether given guest_role as roles:"guest" ;; without `unknown whether`, this would fail because "guest" is not in roles

#### Built-in domains

`string`, `number`, `json`, `date`, and `page-locator`.

    given attempts as 0
    given options as {"enabled": true}

#### Next values and sums

Ordered sets enable state machines and efficient waypoint checks.

    declare ordered set statuses as "draft" and "review" and "published"
    given doc_status as statuses:"draft"
    given next_status as the value after doc_status
    variable next_status is "review"
    given retries_left as max_retries - 1
    variable retries_left is 4

##### Comparisons

    variable doc_status is less than "published" ;; true

    show vars ;; inspect all variables with domains and values
    show var doc_status ;; inspect a single variable

Each registered domain is a Domain record the declarations derive. Where shu's GraphSourceStepper is loaded, `graph query {"label":"Domain"}` lists them and `get Domain statuses` reads one.

#### Composing values

A quoted value holds text and the names of variables in `{curly_braces}`, each filled with its value.

    given api_base as "https://api.example.com"
    given version as "v2"
    given api_endpoint as "{api_base}/{version}/users"
    variable api_endpoint is "https://api.example.com/v2/users"

A value of a domain is filled the same way:

    given username as "admin@example.com"
    given login_selector as page-locator:"button:has-text('{username}')"

A value of random characters names its count, so each run has its own:

    given passcode as 10 random characters

## Step Arguments & Interpolation

Steps can accept arguments using `{curly_braces}` in definitions. Inside wayfares, bound variables are accessible by name.

In Definitions: `waypoint Initialize entities for {name}` creates a variable `name` available inside the wayfare.

Inside the wayfare `{name}` is the value the waypoint was called with, resolved as any variable is. In a variable's name it fills that part of the name. In backticks it names the variable to read.

In Steps: `given published as article` uses the value of the variable `article`.

    given article as "Haibun Guide"
    given published as article ;; `published` is "Haibun Guide"

### Structured values and dot-path access

Variables can hold structured (JSON) values. Fields are accessed via dot-path notation.

    given config as {"host": "localhost", "port": 8080, "nested": {"enabled": true}}
    variable config.host is "localhost"
    variable config.port is 8080
    variable config.nested.enabled is "true"

A name can also be bound to a statement, whose products become a structured value with dot-path access. The binding holds where the statement does.

    given info as show var base_url
    variable info.value is "https://example.com"
    variable info.domain is "string"

## Compound statements

A compound statement holds other statements in one line.

### Connectives

`and`, `or` and `if … then` join statements, each the line of any step.

    given x as "1"
    if variable x is "1" then given y as "2"
    variable x is "1" and variable y is "2"
    variable x is "3" or variable y is "2"

`and` joins more tightly than `or`, and `or` more tightly than `if … then`, so a line has one reading without a parenthesis:

    variable x is "3" and variable y is "3" or variable x is "1"

A line that would read in two ways is refused with both readings, and a statement isn't written in quotes. A quoted term holds ` and `, ` or ` and ` then ` as its own text:

    variable x is "1 and 2" or variable x is "1"

### Statements that hold a statement

- `not that {statement}` - Negation: the statement was refuted. A statement that is unknown leaves it unknown, such as a comparison of a variable that isn't set, an argument that doesn't read or a call its caller may not make. `not that variable x exists` states that `x` isn't set
- `unknown whether {statement}` - The statement is unknown; state an expected refusal with `given r as unknown whether {statement}` and read its `action`
- `some {variable} in {domain} is {check}` - Existential quantifier
- `every {variable} in {domain} is {check}` - Universal quantifier
- `until {statements} within {duration}` - Proves the statement again until it holds

A negation, a quantifier and a list combinator hold the one clause that follows them, up to the next connective, so `not that variable x is "2" and variable y is "2"` negates its first clause alone. To negate statements that a connective joins, name them as a waypoint:

    Wayfare: Name a pair
    waypoint Both are three with variable x is "3" and variable y is "3"

    not that Both are three

## Logic & control flow

Logic steps enable dependant workflows and limited conditional behavior.

### Conditionals

    given env as "staging"
    if variable env is "staging" then given debug as "true"
    variable debug is "true"

An implication whose condition is refuted holds, and its action doesn't run.

    if variable env is "production" then given minified as "true"
    not that variable minified exists

### Negation

A negation holds where its statement was checked and is false. A statement that can't be checked, such as one of a name that isn't set, is unknown, and so is its negation.

    given status as "ready"
    not that variable status is "Error"
    unknown whether not that variable mood is "calm"

### Loops

`until` runs an action again until the condition joined to it holds, for at most the duration it states. A name is bound once in a block, so a wayfare binds the counter's next value, and the loop applies its waypoint.

    given counter as 0

    Wayfare: Count one more
    given counter as counter + 1
    waypoint the count goes on

    until the count goes on and variable counter is 3 within "5s"
    variable counter is 3

### Quantifiers

    given numbers as 1 and 2 and 3

#### Existential (some)

    some n in numbers is variable n is 2

#### Universal (every)

    every n in numbers is variable n is less than 4

#### Composition

A quantifier's `is` is followed by any one clause, another quantifier among them, so quantifiers nest.

For example, to verify that every visited page matches some allowed pattern:

    given urls as "https://test.com/login" and "https://staging.com/dashboard"
    given patterns as "https://test.com/*" and "https://staging.com/*"
    every page in urls is some pattern in patterns is matches {page} with {pattern}

This expresses: for every page in urls, there exists some pattern in patterns such that the page matches that pattern.

Variables bound in outer quantifiers (`{page}`) flow through to inner predicates.

#### Member domains

A member domain holds what a run records, which a line doesn't bind. It enables verification of emergent behaviors like network traffic, visited pages, and the patterns of the steps that ran.

A quantifier ranges over a member domain's members as it ranges over any domain:

    every host in http-trace hosts is some domain in Allowed domains is matches {host} with "*{domain}"
    every page in visited pages is some pattern in Allowed patterns is matches {page} with {pattern}

Available member domains:

| Domain | Members | Used for |
|--------|-------|----------|
| `visited pages` | URLs navigated during browser session | Verifying the session didn't access unexpected domains |
| `http-trace hosts` | Hostnames from all HTTP requests | Allowlist/blocklist verification |
| `http-trace` | Individual HTTP request IDs | Checking status codes, timing |
| `steps` | The feature's step records | Coverage and timing, through `step.called`, `step.stepper` and `step.duration` |

A statement reads a member's fields as the variable and the field joined by `.`, such as `request.status`. A list combinator stated before a quantifier selects its members, and the store applies the filter, so `whose "called" is "GraphStepper.graphQuery", every step in steps is …` reads the records of one step by an index. A filter of a field the domain doesn't index is refused.

Steppers collect the members, and a feature's members are its own.


#### Disjunction (or, some)

`or` holds where at least one of the statements it joins holds, proved in order up to the first that does. It suits a few distinct conditions. `some` holds where a check holds of at least one member of a domain.

    given Snack as "Lemon"
    variable Snack is "Lemon" or variable Snack is "Lime" or variable Snack is "Orange"

`some` quantifies over a domain:

    declare set Citrus as "Lemon" and "Lime" and "Orange"
    some fruit in Citrus is variable Snack is fruit

This combines membership checks across multiple groups:

    declare set Berries as "Strawberry" and "Raspberry"
    given Dessert as "Strawberry"
    some fruit in Citrus is variable Dessert is fruit or some fruit in Berries is variable Dessert is fruit

#### Conjunction (and)

`and` holds where each statement it joins holds, proved in order. A later statement reads what an earlier one set:

    given Basket as "Lemon"
    variable Basket is "Lemon" and given count as 2 and variable count is less than 3

#### Sets of sets

A set can hold the members of the sets it names:

    declare set berries as "strawberry" and "cherry"
    declare set gourds as "cucumber" and "melon"
    declare set seasonal as berries and gourds
    given in-hand as seasonal:"cucumber"
    in-hand is in seasonal

## File organization

A tests folder will have a features and backgrounds subfolder, and usually one or more config.json files (config.json can be specified by cli's -c). Tests are stored in features. Test filters (by folder/filename) can be passed comma-separated as a cli argument.

Backgrounds are stored in the backgrounds folder at the same level as features. See [examples used by feature tests](e2e-tests/tests/backgrounds/).

### Backgrounds

Backgrounds are reusable steps that can be explicitly invoked with `Backgrounds: flows/login, flows/portal`, etc. It can become unweildy to manage many backgrounds, so using wayfares and waypoints may be preferred.

## Wayfares & waypoints

Wayfares and waypoints enable reusable goal-oriented, idempotent tests. They are best stored in backgrounds, where they will be discovered without explicit imports (missing waypoints or duplicate naming results in errors).

A step is a general-purpose primitive. A combination of primitives that features state as one outcome is a waypoint in its module's library, `@haibun/<module>/waypoints`, which a config's `bases` names beside its own, as `"bases": [".", "@haibun/cli/waypoints"]`, so `haibun-cli <config directory>` reads both, and an instance's launch names after its directory. Each library's background exports its outcomes as functions, which a feature imports to state an outcome. To find an outcome, type in the actions bar's step input, which lists each outcome marked `waypoint · <library>`, or read `show step definitions`, whose predicates name each outcome's library. A list a read returns is narrowed, counted, limited, ordered and bounded by time with the list combinators, such as `matching "GraphStepper-", show steps` (see [architecture](docs/architecture.md#list-combinators)). A step without a parameter doesn't start or keep something: a stepper starts what each feature needs as the feature starts, where an option states it, such as `HAIBUN_O_WEBSERVERSTEPPER_RPC`, which serves `/rpc` on each feature's server, and a service stays up after its features where `HAIBUN_STAY` states it, which an instance's launch sets. A family of steps that differ by one value is one step that takes it, such as `use Authorization Basic header with "user:password"` and `use Authorization Bearer header with token`. `scripts/rules.test.ts` holds a repository's steps to these rules, through core's rule suite (see [architecture](docs/architecture.md#waypoint-libraries)).

The list combinators compose before a comma, innermost first. A count states how many items a list holds, and fails where it doesn't, so `until` waits for it; a field's value keeps the items that hold a text; and `as of` reads actuality at a step.

    exactly 2, matching "Haibun-showStep", show steps
    at least 3, whose "stepperName" matches "Haibun", show steps
    limited to 1, skipping 1, ordered by "method" descending, matching "Haibun-show", show steps
    limited to 1 per "stepperName", show steps
    as of 0.1, show unification
    for each step of whose "method" matches "Haibun-show", show steps: matching step.method, show steps


A module holds the waypoints every group uses in a base of backgrounds, which a group names beside its own base. shu's `waypoints` base holds the waypoints of its views, which call web-playwright's steps within a view, so a feature states what a view shows without a step of its own. Its waypoints over the registered domains state what the Domain records hold as a phrase, `the domains hold {key}` and `domain {key} is a view drawn by {component}`, so a feature doesn't write a graph query. A graph view's waypoints read its accessible document: the nodes it names, the active, dimmed and pinned states, the group titles and the lifelines. An outcome every view benefits from is general, and an outcome for what only the graph draws names the graph (see [architecture](docs/architecture.md#wayfares-and-waypoints)).

NB The ensure pattern guarantees prerequisites, not outcomes. Use ensure to establish the starting state required for a test (e.g. auth or database setup). Avoid using ensure to enforce the primary behavior under test, as it may obscure failure logic by "correcting" it.

```mermaid
graph TD
    A[Start 'ensure Goal'] --> B{Check Goal Proof}
    B -- Pass --> C[Skip Wayfare - Idempotent]
    B -- Fail --> D[Run 'Wayfare' Steps]
    D --> E{Check Goal Proof Again}
    E -- Pass --> F[Success]
    E -- Fail --> G[Fail Test]
```

NB Wayfares in a feature are definitions and do not run inline. They are only executed when called by a waypoint. Generally, wayfares should be stored in backgrounds. They are included here to make examples clearer.

### Defining wayfares

Wayfares represent high-level goals or workflows.

    Wayfare: Initialize System
    given system_ready as "true"
    waypoint System is ready with variable system_ready is "true"

### Waypoints as goals

Waypoints define verifiable goals with proof steps.

    Wayfare: Setup Database
    given db_ready as "true"
    waypoint Database is initialized with variable db_ready is "true"

### Using ensure

Verifies the waypoint's proof.

If the proof passes: skip the wayfare (efficiency).
If the proof fails: run the wayfare, then re-check the proof.

    ensure System is ready
    ensure Database is initialized

    show unification ;; the snapshot includes all verified waypoints

## Usage patterns

NB these tests use variables for proofs, in a "live" system they might rely on API endpoints or browser elements.

### Domain-driven workflows

    declare ordered set ticket-states as "open" and "assigned" and "resolved" and "closed"
    given ticket as ticket-states:"open"

    Wayfare: Move a ticket on
    given ticket as the value after ticket
    waypoint the ticket moves on

    Wayfare: Process ticket
    until the ticket moves on and variable ticket is "closed" within "5s"
    waypoint Ticket is closed with variable ticket is "closed"

    ensure Ticket is closed

### Parameterized tests

    given API Endpoint as "api.staging.example.com"
    given API Timeout as 5000

    Wayfare: API health check
    given API Status as "true"
    waypoint API responds with variable API Status is "true"

    ensure API responds

## Common patterns

### Pattern 1: Idempotent setup

    Wayfare: Environment setup
    given Environment configured as "true"
    waypoint Environment is configured with variable Environment configured is "true"

    ensure Environment is configured

### Pattern 2: Efficient state checks

    declare ordered set approval-stages as "draft" and "reviewed" and "approved"
    given Document stage as approval-stages:"draft"

    Wayfare: Move a document on
    given Document stage as the value after Document stage
    waypoint the document moves on

    Wayfare: Approve document
    until the document moves on and variable Document stage is "approved" within "5s"
    waypoint Document is at least reviewed with variable Document stage is more than "draft"

    Checks for minimum required state (at least "reviewed"), not exact state.

    ensure Document is at least reviewed ;; the wayfare sets the stage to "approved", and the proof passes
    variable Document stage is "approved" ;; verify the wayfare ran to completion

### Pattern 3: Parameterized workflows

    Wayfare: Publish article
    given published as article
    waypoint Article {article} is published with variable published is article

    ensure Article "Writing haibuns" is published

### Pattern 4: Dynamic domains

A talent agency can have different types of clients, including artists and venues. Each client has different considerations, such as if they are signed or advertised. The artist has to agree to each of these states.

    declare ordered set client-status as "negotiating" and "agreed"

    Wayfare: Engage a client
    given {name} signed as client-status:"negotiating"
    given {name} popular as client-status:"negotiating"
    waypoint Engaged {name} with variable {name} signed exists

    Wayfare: Foster a client
    given {name} {concern} as the value after {name} {concern}
    waypoint {name} is past negotiating on {concern} with variable {name} {concern} is more than "negotiating"

    ensure Engaged "Theatre Z"
    ensure Engaged "Le Artiste"
    ensure "Le Artiste" is past negotiating on "signed"

    variable Theatre Z signed is "negotiating"
    variable Le Artiste signed is "agreed"
    variable Le Artiste popular is "negotiating"

## Next steps

Examples are available in [e2e-tests](e2e-tests/tests/features/).