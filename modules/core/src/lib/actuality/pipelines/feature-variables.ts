import * as z from "zod";
import { runEngineWrite } from "../../records/domains/engine-writes.js";
import type { TFeatureStep } from "../../steps/domains/stepper.js";
import { fromJsonText, parsedRecord } from "../../domains/json-text.js";
import { type TNavigateResult, parseDotPath, navigateValue } from "../../domains/dot-path.js";
import { readSourceProperty, sourcePropertyOf } from "../../domains/source-properties.js";
import { itemAt } from "../../domains/item-at.js";
import { runEnvEntries, type TWorld } from "../domains/world.js";
import { Origin, TOrigin, TProvenanceIdentifier, TStepValue } from "../../domains/protocol.js";
import {
	DOMAIN_JSON,
	DOMAIN_NUMBER,
	DOMAIN_STRING,
	DOMAIN_VARIABLE_NAME,
	DOMAIN_UNION,
	DOMAIN_VERIFICATION_TIME,
	domainKeyOfLabel,
	domainOfTerm,
	domainParts,
	jsonValueDomain,
	namesMember,
	normalizeDomainKey,
	persistedDomainOf,
	registeredDomain,
} from "../../domains/domains.js";
import { readDeclarationsOf } from "../../records/derivations/read-records.js";
import { readUpTo } from "../../records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { declaredRecordsReader } from "../../records/pipelines/declared-records.js";
import { VARIABLE_FIELD, VARIABLE_LEVELS, VariableSchema, type TVariable } from "../../records/domains/variables.js";
import { QuadStore, newStoreChain } from "../../steps/pipelines/quad-store.js";
import { OBSCURED_VALUE, isSecretName, soughtTexts, textsOfSecret } from "../../steps/domains/secrets.js";
import { isWithinQuotes, textOfQuotedTerm } from "../../steps/domains/quoted-term.js";
import type { TSecrets } from "../../steps/ports.js";
import { bracedName, namesInBraces, templateParts, unfilledText } from "../../steps/domains/names.js";
import { isJsonTemplate } from "../../steps/domains/binding.js";
import { WRITES_VALUE, type TValueWriter } from "../../steps/domains/value-text.js";
import { namesReadIn } from "../../steps/derivations/block-names.js";
import { obscuredNode, obscuredText } from "../../steps/derivations/obscured.js";
import {
	accessBound,
	callAttribution,
	CALLER_KIND,
	callerActor,
	callLevelOf,
	callReadsEveryRecord,
	callStoreName,
	inCall,
	readingAsStated,
	writeBound,
	writesInFlight,
	runReadingAsTheInstance,
} from "../../domains/capability-context.js";
import { fieldRefusal } from "../../domains/refusal-terms.js";
import { isRefusal } from "../../domains/util.js";
import type { TRegisteredDomain } from "../../domains/domain-definition.js";
import { refusalError } from "../../transport/domains/rpc-wire.js";
import { activityInFlight } from "../domains/step-in-flight.js";
import { Access, EDGE, INFLUENCE_LABEL, SEQ_PATH_LABEL, declaredLevels, isPersisted, AccessQuery, isReadable, readableBy } from "../../domains/resources.js";
import { recordTime } from "../domains/record-time.js";
import { verificationTimeOf } from "../domains/verification-time.js";
import { actualityFeatureOf, formatRecordName } from "../domains/seq-path.js";
import { type IQuadLayer, IQuadStore } from "../../steps/ports.js";
import type { TMergeNode, TUnitWrite } from "../../records/domains/unit.js";
import { listOrder, pageBound, quadObservations, SHARED_GRAPH } from "../../steps/domains/quad-types.js";
import { recordOfCurie, referenceTo, type TRecordName } from "../../records/domains/unit.js";
import { READ_STATES, isReadState } from "../../records/domains/individual-with-edges.js";
import { withReadStates } from "../../records/pipelines/read-states.js";
import { actingPrincipal } from "../../pipelines/principal.js";
import { listed, listQueries, queriedFields, type TList, type TListItem, type TListQuery, type TListStage } from "../../domains/lists.js";
import type { TFeatureEffects } from "../domains/feature-trace.js";

export { SHARED_GRAPH };

/** A value as a message, an event or a record states it: a secret's value is obscured. */
export const statedValue = (value: unknown, secret: boolean | undefined): unknown => (secret === true ? OBSCURED_VALUE : value);

/** The id of a record or a value a line's CURIE names, which the line writes as a quoted term where the id holds a character a term doesn't, such as a dot. */
function statedId({ id }: TRecordName): string {
	const quoted = textOfQuotedTerm(id);
	return quoted === undefined ? id : quoted;
}

/** A variable that starts a next scope, with the record names of the steps that set it. */
type TCarriedVariable = TStepValue & { generatedBy: string[] };

const isOrigin = (value: unknown): value is TOrigin => typeof value === "string" && value in Origin;

/** A variable as its record states it. A secret's record holds the obscured value. Throws where the record states an
 *  origin that isn't one of `Origin`. */
function variableOf(record: TVariable): TStepValue {
	const term = record[VARIABLE_FIELD.name];
	const origin = record[VARIABLE_FIELD.origin];
	if (!isOrigin(origin)) throw new Error(`the record of the variable ${term} has the origin ${origin}, which isn't one of ${Object.keys(Origin).join(", ")}`);
	return { term, domain: record[VARIABLE_FIELD.domain], value: record[VARIABLE_FIELD.value], origin, ...(record[VARIABLE_FIELD.secret] === true ? { secret: true } : {}) };
}

/** What actuality does with its own records: writes, reads and clears them. */
type TOwnRecordStore = Pick<IQuadStore, "create" | "merge" | "writeMany" | "readRecords" | "clear">;

/** Obscures secret variable values in the world event hub during actuality. */
export const secretsOf = (world: Partial<Pick<TWorld, "shared">>): TSecrets => ({ values: () => (world.shared === undefined ? [] : world.shared.secretTexts()) });

/** Retrieves the recorded step statements that assign a value to the specified variable name. */
function stepsOf(stepsThatSet: ReadonlyMap<string, string[]>, name: string): string[] {
	const steps = stepsThatSet.get(name);
	if (steps === undefined)
		throw new Error(`the steps that set the variable "${name}" weren't looked up before they were needed. Look them up for every variable a caller requests.`);
	return steps;
}

/** The domain of a binding: a metric that is a number is of the number domain, and every other binding is of the domain its term states. */
const boundDomain = (bound: string | number, written: string): string => (typeof bound === "number" ? DOMAIN_NUMBER : written);

/** The refusal of a store name that no store is registered under, which lists the registered store names where there are any. */
export const unregisteredStoreRefusal = (target: string, available: readonly string[]): string =>
	`no store named "${target}" is registered${available.length === 0 ? "" : ` (registered stores: ${available.join(", ")})`}`;

/** The refusal of a binding of a name the environment holds, which a feature binds under another name. */
export const environmentVariableRefusal = (term: string): string => `the environment holds "${term}", which a feature reads and doesn't bind; bind another name`;

/** The issue of a parameter that names a secret where its caller isn't the instance's own feature. */
export const SECRET_ISSUE = "a secret's value is given only to a step of a feature this instance runs";

/** The names a parameter's term can read: the term itself, whatever its origin, and each name `namesReadIn` reads in it. */
const namesRead = (value: TStepValue): string[] => [value.term, ...namesReadIn(value)];

/** The refusal of the secret `name` to a caller that isn't the instance's own feature, which corrects the parameter of `featureStep` that reads it. */
function secretRefusal(name: string, featureStep: TFeatureStep | undefined): Error {
	const reading = Object.entries(featureStep?.action.stepValuesMap ?? {}).find(([, value]) => namesRead(value).includes(name));
	const field = reading === undefined ? name : reading[0];
	return refusalError(fieldRefusal(field, SECRET_ISSUE), `${field} names the secret "${name}": ${SECRET_ISSUE}. State a value, or name a variable that isn't a secret.`);
}

/** The refusal of a variable name with a dot, which only a stepper's variable holds. */
export const dottedVariableNameRefusal = (term: string): string => `the name "${term}" holds a dot, which only a stepper's variable holds; name the variable without a dot`;

/** The refusal of a variable whose domain is not registered, which says how to declare the domain. */
export const unregisteredDomainRefusal = (term: string, domain: string): string =>
	`the variable "${term}" names the domain "${domain}", which isn't registered; declare it with \`declare set\` or \`declare type\`, or load its stepper`;

/** The refusal of a set that no line binds or declares. */
export const unnamedSetRefusal = (name: string): string =>
	`"${name}" doesn't name a set; bind it with \`given ${name} as\`, declare it with \`declare set\`, or load the stepper that declares it`;

/** The refusal of a set's name that names both a value a line binds and a registered domain. */
export const twoSetsRefusal = (name: string): string => `"${name}" names both a value a line binds and a registered domain; bind the value to another name`;

/** The refusal of a name whose value or whose domain isn't a set. */
export const notSetRefusal = (name: string): string => `"${name}" isn't a set: a set is a list of texts or numbers, one of them alone, or a declared set`;

/** The refusal of a filter or order on fields a domain's members do not index, which names the fields it does index. */
export const unindexedMembersRefusal = (domainName: string, unindexed: readonly string[], indexed: readonly string[]): string =>
	`the members of ${domainName} can't be filtered or ordered by ${unindexed.join(", ")}, which it doesn't index. Filter and order them by ${indexed.join(", ")}.`;

/** The refusal of a read of a property that a domain does not declare, before the list of the properties it declares. */
export const noPropertyRefusal = (label: string, field: string): string => `the domain '${label}' has no property named '${field}'`;

/** The refusal of a dot path whose base holds no field `missing`, which names the fields `has` the base holds. */
export const fieldMissingSaid = (where: string, missing: string, has: readonly string[]): string =>
	has.length > 0 ? `${where} doesn't have ${missing}; it has ${has.join(", ")}` : `${where} doesn't have ${missing}, since it doesn't hold fields`;

/** The refusal of a template whose placeholder `name` names no variable that is set. */
export const placeholderUnsetSaid = (name: string): string => `the template's placeholder {${name}} names no variable that is set`;

/** The refusal of `name`, which a line reads and whose filled text is the name of an environment variable. */
export const filledEnvironmentRefusal = (name: string): string =>
	`${name} is filled to the name of an environment variable, which a line names itself and no value does. Write the variable's whole name in the line`;

export class FeatureVariables {
	private store: QuadStore;
	/** Each secret variable's value, by name, apart from the graph, which holds the obscured value. Resolution and `carried`
	 *  read this map. */
	private readonly secretValues = new Map<string, unknown>();
	/** The text of every value stated as a secret since actuality began, one set that each scope's variables share with their predecessor's, so
	 *  the events hub, which reads the actuality's own, obscures a value that the running feature set, and one that a later scope dropped. */
	private readonly secretsStated: Set<string>;

	/** `layer` holds the default store's own quads, such as the file a suite's supervisor opens, whose records outlive its process.
	 *  Without it, the store holds them in memory. */
	constructor(
		private world: TWorld,
		layer?: IQuadLayer,
	) {
		// The predecessor's backing routing and federated peers are shared by reference, never copied: a registration
		// anywhere in the chain is visible to every store in it, and its owner's unregister removes it from all at once. A world's
		// first variables are made before the world holds any, so they start a new chain.
		const predecessor = (world as Partial<Pick<TWorld, "shared">>).shared;
		this.secretsStated = predecessor?.secretsStated ?? new Set();
		const prev = predecessor?.getStore();
		const prevStore = prev instanceof QuadStore ? prev : undefined;
		this.store = new QuadStore(
			prevStore === undefined ? newStoreChain() : prevStore.storeChain(),
			this.storeLevels(),
			() => readDeclarationsOf(world.domains),
			declaredRecordsReader(
				() => world.domains,
				(message) => world.eventLogger.warn(message),
			),
			layer,
		);
		prevStore?.carryNonVariableQuadsTo(this.store);
		const effects = world.runtime.featureEffects;
		if (effects !== undefined) this.store.observeWith(effects);
	}

	/** Records each read and write this store and each named core store make from now on in `effects`, the trace of the feature in flight. */
	observeWith(effects: TFeatureEffects): void {
		this.store.observeWith(effects);
		for (const named of this.store.storeChain().named.values()) if (named instanceof QuadStore) named.observeWith(effects);
	}

	/** Returns the variables of `world` that start from `initial`, once the record of each variable is written. Throws the error of a
	 *  write that fails, so a feature doesn't run its first step without a variable it carries. */
	static async carrying(world: TWorld, initial: { [name: string]: TCarriedVariable }): Promise<FeatureVariables> {
		const variables = new FeatureVariables(world);
		await Promise.all(Object.entries(initial).map(([name, { generatedBy, ...sv }]) => variables.writeRecord(name, sv, generatedBy)));
		return variables;
	}

	private storeLevels() {
		return {
			bound: accessBound,
			asInstance: runReadingAsTheInstance,
			writeBound,
			declared: (label: string) => declaredLevels(persistedDomainOf(this.world.domains, label)),
			stepWrites: writesInFlight,
			currentStep: () => activityInFlight(actualityFeatureOf(this.world.tag)),
			recordTime: () => recordTime(this.world),
			instancePrincipal: () => actingPrincipal(this.world),
			actorOf: (actorBy: string) => callerActor(this.world.runtime.actorResolvers, actorBy),
		};
	}

	/** Creates a `QuadStore` over `layer` scoped to actuality's domains, which no feature's trace observes: the store actuality writes its own
	 *  records of itself to, such as the records its recorder writes from the events of its levels, which no feature wrote. */
	openRecordingStore(layer: IQuadLayer): QuadStore {
		return this.storeOver(layer);
	}

	/** A `QuadStore` scoped to actuality's domains over `layer`, or over memory where `layer` is absent. */
	private storeOver(layer: IQuadLayer | undefined): QuadStore {
		return new QuadStore(
			newStoreChain(),
			this.storeLevels(),
			() => readDeclarationsOf(this.world.domains),
			declaredRecordsReader(
				() => this.world.domains,
				(message) => this.world.eventLogger.warn(message),
			),
			layer,
		);
	}

	/** Creates a `QuadStore` scoped to actuality's domains, which records its reads and writes in the trace of the feature in flight,
	 *  registers it under `name`, and returns it. */
	openNamedStore(name: string, layer?: IQuadLayer): QuadStore {
		const store = this.storeOver(layer);
		const effects = this.world.runtime.featureEffects;
		if (effects !== undefined) store.observeWith(effects);
		this.registerNamedStore(name, store);
		return store;
	}

	/** Registers a named store on this actuality's chain, refusing empty or duplicate names. */
	registerNamedStore(name: string, store: IQuadStore): void {
		if (name.trim() === "") throw new Error("a named store can't be registered under an empty name. Give the store a name.");
		const { named } = this.store.storeChain();
		if (named.has(name)) throw new Error(`a store named "${name}" is already registered. Register this store under another name.`);
		named.set(name, store);
	}

	/** Removes a named store from this actuality's chain. */
	unregisterNamedStore(name: string): void {
		this.store.storeChain().named.delete(name);
	}

	/** Returns the names of registered named stores in sorted order. */
	storeNames(): string[] {
		return [...this.store.storeChain().named.keys()].sort();
	}

	/** The default store as actuality writes its own records to it, whichever store `at store` names. Each record states a secret's value obscured,
	 *  as actuality's events do. */
	defaultStore(): TOwnRecordStore {
		const { store, world } = this;
		const obscured = <Node extends TMergeNode>(node: Node): Node => obscuredNode(node, (label) => persistedDomainOf(world.domains, label)?.topology, this.secretTexts());
		return {
			create: (node) => store.create(obscured(node)),
			merge: (node) => store.merge(obscured(node)),
			writeMany: (units) => store.writeMany(units.map((unit) => ({ ...unit, node: obscured<TUnitWrite["node"]>(unit.node) }) as TUnitWrite)),
			readRecords: (query) => store.readRecords(query),
			clear: (namedGraph) => store.clear(namedGraph),
		};
	}

	/** Returns the default store, or the named store when `name` or `at store` specifies one. */
	getStore(name?: string): IQuadStore {
		const target = name === undefined ? callStoreName() : name;
		if (target === undefined) return this.store;
		const held = this.store.storeChain().named.get(target);
		if (held === undefined) {
			const available = this.storeNames();
			throw new Error(unregisteredStoreRefusal(target, available));
		}
		return held;
	}

	/** The variables as the graph holds them, so a secret's value is obscured. */
	async all(): Promise<{ [name: string]: TStepValue }> {
		return Object.fromEntries((await this.variableRecords()).map((record) => [record[VARIABLE_FIELD.name], variableOf(record)]));
	}

	/** The variables that start a next scope. Each holds its value and the steps that set it, and a secret holds its value
	 *  from `secretValues`. */
	async carried(): Promise<{ [name: string]: TCarriedVariable }> {
		const variables = (await this.variableRecords()).map(variableOf);
		const generatedBy = await this.stepsThatSet(variables.map((variable) => variable.term));
		return Object.fromEntries(variables.map((variable) => [variable.term, { ...variable, value: this.valueOf(variable), generatedBy: stepsOf(generatedBy, variable.term) }]));
	}

	/** Removes every record of this store's own layer but the SeqPath records and the influences they link, and every secret's value. The store then holds
	 *  the records of the actuality and of every feature, scenario and step it ran, and an observation such as a feature's
	 *  requests reads only that feature's records. A backing store holds what persists, so the clear doesn't read it. The clear removes
	 *  the records an engine writes with the rest, as the reset of the actuality's own layer, so it runs on the engine's write path. */
	async clear(): Promise<void> {
		for (const graph of this.store.ownGraphs()) if (graph !== SEQ_PATH_LABEL && graph !== INFLUENCE_LABEL) await runEngineWrite(() => this.store.clear(graph));
		this.secretValues.clear();
	}

	toString() {
		return `tag ${JSON.stringify(this.world.tag)}`;
	}

	async setJSON(label: string, value: object, origin: TOrigin, source: TFeatureStep) {
		await this.set(
			{ term: label, value: JSON.stringify(value), domain: DOMAIN_JSON, origin },
			{ in: source.in, seq: source.seqPath, when: `${source.action.stepperName}.${source.action.actionName}` },
		);
	}

	async setForStepper(stepper: string, sv: TStepValue, provenance: TProvenanceIdentifier) {
		return await this._set({ ...sv, term: `${stepper}.${sv.term}` }, provenance);
	}

	async set(sv: TStepValue, provenance: TProvenanceIdentifier) {
		if (sv.term.match(/.*\..*/)) throw Error(dottedVariableNameRefusal(sv.term));
		// C-DECISION: every caller is refused, whether or not it reads the environment, so a name never has a value of the environment for one reader
		// and a stored value for another. The refusal shows that actuality declares the name, and never its value.
		if (runEnvEntries(this.world).some(([name]) => name === sv.term)) throw Error(environmentVariableRefusal(sv.term));
		return await this._set(sv, provenance);
	}

	/** Writes a variable's record with an edge to the step that set it, and emits the record's quads as the graph holds them. */
	async _set(sv: TStepValue, provenance: TProvenanceIdentifier) {
		const domainKey = normalizeDomainKey(sv.domain);
		const domain = this.world.domains[domainKey];
		if (domain === undefined) throw Error(unregisteredDomainRefusal(sv.term, sv.domain));
		const normalized = { ...sv, domain: domainKey };
		domain.coerce(normalized);
		const setBy = formatRecordName({ actuality: actualityFeatureOf(this.world.tag), path: provenance.seq });
		// A record's write keeps its edges, so only an edge to a step that hadn't set the variable is written.
		const held = stepsOf(await this.stepsThatSet([sv.term]), sv.term);
		await this.writeRecord(sv.term, normalized, held.includes(setBy) ? [] : [setBy]);
		const quads = await this.store.query({ subject: sv.term, namedGraph: SHARED_GRAPH });
		const timestamp = this.world.clock.now();
		for (const observation of quadObservations(`unit-${SHARED_GRAPH}-${sv.term}-${timestamp}`, timestamp, quads)) this.world.eventLogger.emit(observation);
	}

	/** Look up a variable from store or dot-path. Shared by Origin.var, Origin.defined, Origin.quoted. */
	private async lookupVariable(term: string, featureStep: TFeatureStep | undefined): Promise<Partial<TStepValue> | undefined> {
		const entry = await this.getStoredEntry(term);
		if (entry) return { value: entry.value, domain: entry.domain, origin: Origin.var, secret: entry.secret };
		// A path follows the term's base, which for a CURIE ends at its quoted id's closing quote: `FilePath:"a.txt"` names a file.
		if (parseDotPath(term).pathSegments.length > 0) {
			const dot = await this.resolveDotPath(term, featureStep);
			if (dot.found) return { value: dot.value, domain: jsonValueDomain(dot.value), origin: Origin.var, secret: dot.secret };
			return undefined;
		}
		// A CURIE of a source domain whose records actuality doesn't hold, like `BrowserPage:0`, names its value by its id:
		// the property readers read the subject itself, the way a storage reads a `FilePath` by its path.
		const named = recordOfCurie(term);
		const domainKey = named === undefined ? undefined : domainKeyOfLabel(this.world.domains, named.label);
		if (
			named !== undefined &&
			domainKey !== undefined &&
			this.world.domains[domainKey]?.properties !== undefined &&
			persistedDomainOf(this.world.domains, named.label) === undefined
		)
			return { value: statedId(named), domain: domainKey, origin: Origin.var };
		return undefined;
	}

	/** Returns the value of an environment variable actuality declares, read as a confidential record is: undefined where actuality doesn't declare the
	 *  name, and for a call that doesn't read such a record: one whose level doesn't reach it, or one confined to an audience or to types. */
	environmentVariable(name: string): string | undefined {
		return this.readsEnvironment() ? this.world.options.envVariables?.[name] : undefined;
	}

	/** Whether actuality declares the environment variable `name` and the call in progress doesn't read its value. */
	withholdsEnvironmentVariable(name: string): boolean {
		return this.world.options.envVariables?.[name] !== undefined && !this.readsEnvironment();
	}

	/** Whether the call in progress reads an environment variable's value, as it reads a confidential record of any type. */
	private readsEnvironment(): boolean {
		return isReadable(readableBy(accessBound(), AccessQuery.all), { level: Access.confidential }, () => false);
	}

	/** Resolve a term a statement names. A statement's terms are its author's, so they are read at the ceiling the statement
	 *  was stated at, whatever ceiling the step it states narrows its own reads within. */
	resolveVariable(input: { term: string; origin: TOrigin; domain?: string }, featureStep?: TFeatureStep, options?: { secure: boolean }): Promise<TStepValue> {
		return readingAsStated(() => this.resolveTerm(input, featureStep, options));
	}

	/** `template` with each `{name}` given the value `name` resolves to, as a bare term resolves: a runtime argument, an environment variable or a variable, which `writes` writes
	 *  into its place, as text unless it is stated. A name in braces that a value itself holds is text, and so is one after a backslash. Throws for a name that isn't set. */
	async interpolate(template: string, featureStep?: TFeatureStep, writes: TValueWriter = WRITES_VALUE.text): Promise<{ value: string; secret: boolean }> {
		let value = "";
		let secret = false;
		for (const part of templateParts(template)) {
			if ("text" in part) {
				value += part.text;
				continue;
			}
			const resolved = await this.resolveTerm({ term: part.name, origin: Origin.defined }, featureStep, { secure: true });
			if (resolved.value === undefined) throw new Error(placeholderUnsetSaid(part.name));
			// A value built from a secret is a secret.
			const fromSecret = resolved.secret === true || this.isSecret(part.name);
			secret ||= fromSecret;
			value += writes(resolved.value, isWithinQuotes(template, part.at), fromSecret);
		}
		return { value, secret };
	}

	/** The name of what a line reads, with each `{name}` in it filled. Throws where the filled name is an environment variable's, which the line alone names: a stored variable is a record, read at its
	 *  caller's level, and an environment variable belongs to the deployment, so no value chooses which one a line reads. */
	private async filledReadName(name: string, featureStep?: TFeatureStep): Promise<string> {
		const filled = await this.filledName(name, featureStep);
		if (namesInBraces(name).length > 0 && this.world.options.envVariables?.[filled] !== undefined) throw new Error(filledEnvironmentRefusal(name));
		return filled;
	}

	/** A variable's name as a line writes it, with each `{name}` in it filled. */
	private async filledName(name: string, featureStep?: TFeatureStep): Promise<string> {
		return (await this.interpolate(name, featureStep, WRITES_VALUE.name)).value;
	}

	private async resolveTerm(input: { term: string; origin: TOrigin; domain?: string }, featureStep?: TFeatureStep, options?: { secure: boolean }): Promise<TStepValue> {
		const resolved: Partial<TStepValue> & { argued?: true } = { term: input.term, value: undefined };
		// A literal, an environment variable's value and a runtime argument are coerced by the parameter's domain.
		const writtenDomain = domainOfTerm(input.domain);
		const braced = bracedName(input.term);
		const lookupTerm = braced ?? input.term;
		// C-DECISION: a text that is one name in braces is that name's value with its domain, so a page's locator or a record passes as what it is. Any other text is a text.
		const termOrigin = braced !== undefined && input.origin === Origin.quoted ? Origin.defined : input.origin;
		/** The runtime argument `name` holds, such as a binding of a quantifier or a waypoint, which is a variable within the statement it binds. */
		const argument = (name: string) => {
			const bound = featureStep?.runtimeArgs?.[name];
			return bound === undefined ? undefined : ({ value: bound, domain: boundDomain(bound, writtenDomain), origin: Origin.var, argued: true } as const);
		};

		const declared = input.domain === undefined ? undefined : this.world.domains[input.domain];
		// A written domain takes its term as the line writes it, apart from a variable it reads by its backticked name.
		const takesTerm = declared?.written === true && !(declared.readsVariable === true && input.origin === Origin.var);
		if (takesTerm) {
			const unfilled = input.origin === Origin.quoted ? unfilledText(input.term) : input.term;
			resolved.value = declared.filled
				? await (input.domain === DOMAIN_VARIABLE_NAME ? this.filledReadName(input.term, featureStep) : this.filledName(input.term, featureStep))
				: unfilled;
			resolved.domain = input.domain;
		} else if (termOrigin === Origin.env) {
			resolved.value = this.environmentVariable(lookupTerm);
			resolved.domain = writtenDomain;
			resolved.origin = Origin.env;
			resolved.secret = this.isSecret(lookupTerm);
		} else if (termOrigin === Origin.var) {
			const name = await this.filledReadName(input.term, featureStep);
			Object.assign(resolved, argument(name) ?? (await this.lookupVariable(name, featureStep)));
		} else if (termOrigin === Origin.defined) {
			const filled = await this.filledReadName(lookupTerm, featureStep);
			// The words are read before a variable's name, so no variable a line binds takes the place of the time of verification.
			const verified = verificationTimeOf(filled, this.world);
			const argued = argument(filled);
			const fromEnvironment = argued === undefined ? this.environmentVariable(filled) : undefined;
			if (verified !== undefined) {
				resolved.value = verified;
				resolved.domain = DOMAIN_VERIFICATION_TIME;
			} else if (argued !== undefined) {
				Object.assign(resolved, argued);
			} else if (fromEnvironment !== undefined) {
				resolved.value = fromEnvironment;
				resolved.domain = writtenDomain;
				resolved.origin = Origin.env;
				resolved.secret = this.isSecret(filled);
			} else {
				const found = await this.lookupVariable(filled, featureStep);
				if (found) {
					Object.assign(resolved, found);
				} else if (input.domain && namesMember(this.world.domains[input.domain], input.term)) {
					// A bare word naming a value of its parameter's own domain is that value, as `by placeholder` names a way to find.
					resolved.value = input.term;
					resolved.domain = input.domain;
				}
			}
		} else {
			// Every text of a line is a template, which is filled here alone, so each step compares, writes and sends the text its line states. X-DECISION: a parameter's domain states how
			// its text takes a value (`writes`), so a value that holds a character of the text's syntax, as an id that holds `&` in a query, stays the one value its place states.
			Object.assign(resolved, await this.interpolate(input.term, featureStep, declared?.writes ?? (isJsonTemplate(input.term) ? WRITES_VALUE.json : WRITES_VALUE.text)));
			resolved.domain = writtenDomain;
		}

		// A text that is one name in braces is a template too, so it is refused as any other whose name isn't set.
		if (resolved.value === undefined && braced !== undefined && input.origin === Origin.quoted) throw new Error(placeholderUnsetSaid(braced));

		if (resolved.value !== undefined) {
			const named = resolved.origin === Origin.env || resolved.origin === Origin.var;
			const holdsSecret = resolved.secret === true || (named && this.isSecret(lookupTerm));
			// U-DECISION: a call that reads confidential records isn't given a secret: only a step of the instance's own feature takes one. An argument the
			// caller states itself isn't the instance's, and each name a text holds is refused as it is filled. The value isn't coerced before this, since a coercion's refusal can quote it.
			if (holdsSecret && named && resolved.argued === undefined && callAttribution(inCall()).callerKind !== CALLER_KIND.instance) throw secretRefusal(lookupTerm, featureStep);
			const rawDomainKey = domainOfTerm(resolved.domain);
			const parts = domainParts(rawDomainKey)
				.map((s) => s.trim())
				.filter(Boolean)
				.sort();
			const sortedKey = parts.join(DOMAIN_UNION);
			const isUnion = parts.length > 1;
			const domainKey = this.world.domains[sortedKey] ? sortedKey : isUnion ? DOMAIN_STRING : sortedKey;
			const domain = registeredDomain(this.world.domains, domainKey, `variable "${input.term}"`);
			if (holdsSecret) resolved.secret = true;
			resolved.value = domain.coerce({ ...(resolved as TStepValue), domain: domainKey });
			resolved.domain = domainKey;
			if (holdsSecret && options?.secure !== true) resolved.value = OBSCURED_VALUE;
		}

		// A term that resolves to nothing, or to the text it states, keeps the domain it was written with and the origin it states.
		const { domain = writtenDomain, origin = input.origin, argued: _argued, ...found } = resolved;
		return { ...found, term: input.term, domain, origin };
	}

	/** Reads a variable's record, with a secret's value from `secretValues`. */
	private async getStoredEntry(name: string): Promise<(TStepValue & { value: unknown }) | undefined> {
		const record = await this.variableRecord(name);
		if (!record) return undefined;
		const variable = variableOf(record);
		return { ...variable, value: this.valueOf(variable) };
	}

	private variableRecord(name: string) {
		return this.store.readRecord({ label: SHARED_GRAPH, schema: VariableSchema }, name, AccessQuery.all);
	}

	/** A variable's value: the value its record holds, or a secret's value from `secretValues`. */
	private valueOf(variable: TStepValue): unknown {
		if (variable.secret !== true) return variable.value;
		if (!this.secretValues.has(variable.term))
			throw new Error(`the secret variable "${variable.term}" has a record but no secret value in memory, which means this FeatureVariables didn't set it`);
		return this.secretValues.get(variable.term);
	}

	private async variableRecords(): Promise<TVariable[]> {
		return (await readUpTo(this.store, { accessLevel: AccessQuery.all, label: SHARED_GRAPH }, MAX_PAGE_ROWS)).map((record) =>
			parsedRecord(VariableSchema, SHARED_GRAPH, record, false),
		);
	}

	/** Returns the record names of the steps that set each named variable: an empty list for a variable that a step didn't
	 *  set. One name reads that variable's edges alone. */
	private async stepsThatSet(names: readonly string[]): Promise<Map<string, string[]>> {
		const [only] = names;
		const edges = await this.store.query({ ...(names.length === 1 && only !== undefined ? { subject: only } : {}), predicate: EDGE.wasStatedBy, namedGraph: SHARED_GRAPH });
		const bySubject = new Map(names.map((name): [string, string[]] => [name, []]));
		for (const edge of edges) bySubject.get(edge.subject)?.push(String(edge.object));
		return bySubject;
	}

	/** Why `term` doesn't resolve: a variable that isn't set, or a dot path that names a field its value doesn't have,
	 *  with the fields that value has. */
	async unsetReason(term: string, featureStep?: TFeatureStep): Promise<string> {
		const read = await this.resolveDotPath(term, featureStep);
		if (read.found || !("miss" in read)) return `${term} isn't set`;
		const { at, missing, has } = read.miss;
		const where = [parseDotPath(term).baseName, ...at].join(".");
		return fieldMissingSaid(where, missing, has);
	}

	/** Whether `term` is a dot path into a variable that holds fields and names a field it doesn't have. */
	async namesAMissingField(term: string): Promise<boolean> {
		const read = await this.resolveDotPath(term);
		return !read.found && "miss" in read && read.miss.has.length > 0;
	}

	/** Reads a dot path, `base.field`, from the item a quantifier or `for each` binds to the base, a stored variable's value, or the
	 *  record a CURIE names, in that order. */
	private async resolveDotPath(lookupTerm: string, featureStep?: TFeatureStep): Promise<(TNavigateResult & { secret?: boolean }) | { value: undefined; found: false }> {
		const { baseName, pathSegments } = parseDotPath(lookupTerm);
		if (pathSegments.length === 0) return { value: undefined, found: false };
		const item = featureStep?.boundItems?.[baseName];
		if (item !== undefined) return navigateValue(item, pathSegments);
		const baseEntry = await this.getStoredEntry(baseName);
		if (!baseEntry) return await this.curieDotPath(baseName, pathSegments);
		let baseValue = baseEntry.value;
		// A source domain's property is read through its reader, within its byte ceiling, wherever the path leads.
		const property = sourcePropertyOf(this.world.domains, baseEntry.domain, pathSegments[0]);
		if (property !== undefined) return { value: await readSourceProperty(this.world, baseEntry.value, property, pathSegments.slice(1)), found: true, secret: baseEntry.secret };
		if (typeof baseValue === "string") {
			// A base that holds text rather than JSON doesn't have fields.
			const read = fromJsonText(z.json()).safeParse(baseValue);
			if (!read.success) return { value: undefined, found: false };
			baseValue = read.data;
		}
		// A field of a secret is a secret.
		return { ...navigateValue(baseValue, pathSegments), secret: baseEntry.secret };
	}

	/** Reads a path into the value a CURIE names, `Label:id` or `Label:"id"`. For a type a domain persists, the path reads
	 *  the record in the store the statement names; for a source domain whose value actuality doesn't hold, it reads the declared property, and throws where
	 *  the path starts with a field the domain doesn't declare, naming those it declares. */
	private async curieDotPath(base: string, segments: string[]): Promise<TNavigateResult | { value: undefined; found: false }> {
		const named = recordOfCurie(base);
		if (named === undefined) return { value: undefined, found: false };
		const id = statedId(named);
		const persisted = persistedDomainOf(this.world.domains, named.label);
		const field = itemAt(segments, 0);
		if (persisted === undefined) {
			const property = sourcePropertyOf(this.world.domains, domainKeyOfLabel(this.world.domains, named.label), field);
			return property === undefined ? { value: undefined, found: false } : { value: await readSourceProperty(this.world, id, property, segments.slice(1)), found: true };
		}
		const { properties, edges } = persisted.topology;
		const declared = [...Object.keys(properties), ...Object.keys(edges === undefined ? {} : edges), ...READ_STATES];
		if (!declared.includes(field)) throw new Error(`${noPropertyRefusal(named.label, field)}. Its properties are: ${declared.join(", ")}`);
		const record = await this.getStore().readRecord({ label: named.label, schema: persisted.schema }, id, AccessQuery.all);
		if (record === undefined || record === null) return { value: undefined, found: false };
		// A record's staleness, held correction and task states are read states, which a read states beside its fields, to the call in force.
		return navigateValue(isReadState(field) ? await withReadStates(this.world.recordStatesPorts(this.world), { label: named.label, id }, record) : record, segments);
	}

	/**
	 * The members of a domain a quantifier ranges over, each a list's item, as the stages of its statement's list make them: the
	 * members its read returns, which ended by `endedBy`, or else its values as items of their id. The query of the stages' filters,
	 * order, offset and limit reaches a read that takes one, and the store applies it. Throws where the query names a field the
	 * domain doesn't index, or where a stage refuses the list. The members are `partial` where they are records and the caller doesn't
	 * read every record, so a member can exist that they lack. A domain's values are the same for each caller.
	 */
	async getDomainMembers(domainName: string, endedBy: number, stages: readonly TListStage[]): Promise<TList> {
		const named = await this.setNamed(domainName);
		if (isRefusal(named)) throw new Error(named.refused);
		const domain = "domain" in named ? named.domain : undefined;
		const members = domain?.members;
		const persisted = isPersisted(domain?.topology) ? domain.topology : undefined;
		const indexed = members?.indexed;
		const [taken] = indexed === undefined && persisted === undefined ? [] : listQueries(stages);
		const unindexed = taken === undefined || indexed === undefined ? [] : queriedFields(taken.query).filter((field) => !indexed.includes(field));
		if (unindexed.length > 0) throw new Error(unindexedMembersRefusal(domainName, unindexed, indexed ?? []));
		const items =
			members !== undefined
				? await members.read(this.world, endedBy, taken === undefined ? {} : taken.query)
				: persisted !== undefined
					? await this.recordItems(persisted.persistedAs, taken === undefined ? {} : taken.query)
					: await this.valueItems(domainName);
		const partial = (members !== undefined || persisted !== undefined) && !callReadsEveryRecord();
		const list = listed({ items, total: items.length, saturated: false, partial }, stages.slice(taken === undefined ? 0 : taken.stated));
		if ("refused" in list) throw new Error(`the members of ${domainName} couldn't be listed: ${list.refused}`);
		return list;
	}

	/** The store's records of the type a domain persists, each as an item of its fields. The query's filters, order, offset and limit
	 *  reach the store. Throws where a list that states no limit holds more than `MAX_PAGE_ROWS` records, since a quantifier over a part
	 *  of them would prove what a record it didn't read refutes. */
	private async recordItems(persistedAs: string, query: TListQuery): Promise<TListItem[]> {
		const { filters, order, skip, limit } = query;
		const store = this.world.shared.getStore();
		const read = {
			label: persistedAs,
			accessLevel: AccessQuery.all,
			...(filters === undefined ? {} : { filters }),
			...listOrder(order),
			...(skip === undefined ? {} : { offset: skip }),
		};
		return limit === undefined ? await readUpTo(store, read, MAX_PAGE_ROWS) : (await store.readRecords({ ...read, bound: pageBound(limit), skipCount: true })).vertices;
	}

	/** A set's members, each as an item of its id. */
	private async valueItems(name: string): Promise<TListItem[]> {
		const set = await this.setMembers(name);
		if (isRefusal(set)) throw new Error(set.refused);
		return set.members.map((member) => ({ id: typeof member === "number" ? member : String(member) }));
	}

	// C-DECISION: a set is a list a line binds, or a domain declared with its values, and a variable's own domain doesn't add the variable to a set. A reader finds a set's members at the
	// one line that states them.
	/** What `name` names as a set: the value a line binds it to, or the domain registered by it. Refuses a name that is neither, and one that is both. */
	private async setNamed(name: string): Promise<{ bound: TStepValue } | { domain: TRegisteredDomain } | { refused: string }> {
		const bound = await this.resolveVariable({ term: name, origin: Origin.var }, undefined, { secure: true });
		const domain = this.world.domains[normalizeDomainKey(name)];
		if (bound.value === undefined) return domain === undefined ? { refused: unnamedSetRefusal(name) } : { domain };
		return domain === undefined ? { bound } : { refused: twoSetsRefusal(name) };
	}

	/** The members of the set `name` names: the items of a bound list, the one text or number bound to it, or the values of the declared set. A secret isn't a set, so its text isn't given
	 *  to a statement as a member. */
	async setMembers(name: string): Promise<{ members: readonly unknown[] } | { refused: string }> {
		const named = await this.setNamed(name);
		if (isRefusal(named)) return named;
		if ("domain" in named) return named.domain.values === undefined ? { refused: notSetRefusal(name) } : { members: named.domain.values };
		const { value, secret } = named.bound;
		const members = Array.isArray(value) ? value : [value];
		return secret === true || members.some((member) => typeof member === "object") ? { refused: notSetRefusal(name) } : { members };
	}

	/** A variable as the step in progress reads it, within its own ceiling. */
	async get(term: string, secure?: boolean) {
		return (await this.resolveTerm({ term, origin: Origin.defined }, undefined, { secure: secure === true })).value;
	}

	isSecret(name: string): boolean {
		return isSecretName(name);
	}

	/** The value of each secret: each environment variable whose name marks it secret, and each value a set stated as a secret. */
	secretTexts(): string[] {
		const fromEnvironment = runEnvEntries(this.world).flatMap(([name, value]) => (isSecretName(name) ? [String(value)] : []));
		return [...soughtTexts(fromEnvironment), ...this.secretsStated];
	}

	/** States `texts` as secrets, which are obscured from now on. */
	stateSecrets(texts: Iterable<string>): void {
		for (const text of texts) this.secretsStated.add(text);
	}

	/** Returns `text` with the value of each secret obscured, as an event states it, for a text actuality saves or sends, such as
	 *  an artifact or a report. */
	obscured(text: string): string {
		return obscuredText(text, this.secretTexts());
	}

	/**
	 * Writes a variable's record and an edge to each step that set it. A secret's value is held in `secretValues`, and its
	 * record holds the obscured value. A value is secret where its name marks it or where it was built from a secret. Each
	 * write of the in-memory store starts when it is called, so the record is written before this method first waits. The value
	 * changes once the store wrote the record, so a write the store refuses leaves the value as it was.
	 */
	private async writeRecord(name: string, sv: TStepValue, generatedBy: readonly string[]): Promise<void> {
		const secret = sv.secret === true || this.isSecret(name);
		if (secret) this.stateSecrets(textsOfSecret(String(sv.value)));
		const node = {
			"@type": SHARED_GRAPH,
			accessLevel: callLevelOf(VARIABLE_LEVELS),
			[VARIABLE_FIELD.name]: name,
			[VARIABLE_FIELD.domain]: normalizeDomainKey(sv.domain),
			[VARIABLE_FIELD.value]: statedValue(sv.value, secret),
			[VARIABLE_FIELD.origin]: sv.origin,
			[VARIABLE_FIELD.secret]: secret ? true : null,
			[VARIABLE_FIELD.generatedAtTime]: recordTime(this.world),
			[EDGE.wasStatedBy]: generatedBy.map((step) => referenceTo(SEQ_PATH_LABEL, step)),
		};
		await runEngineWrite(() => this.store.merge(node));
		if (secret) this.secretValues.set(name, sv.value);
		else this.secretValues.delete(name);
	}
}
