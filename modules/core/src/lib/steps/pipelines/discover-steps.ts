/**
 * What actuality declares to a caller: every step, with whether the caller may call it, the domains, the concern catalog, the
 * predicates of the registry, and the steppers of the steps. The declarations are derived once for each version of the
 * registry's steps and set of registered domains.
 */
import * as z from "zod";
import { jsonSchemaFor } from "../../domains/json-schema-of.js";
import { keptEntries, listOf, type TListItem } from "../../domains/lists.js";
import { phraseParts } from "../domains/phrase.js";
import { runSteppers, type TWorld } from "../../actuality/domains/world.js";
import { TypeCatalogSchema, buildConcernCatalog, counted } from "../../domains/hypermedia.js";
import { HYPERMEDIA } from "../../domains/protocol.js";
import { contentHash } from "../../domains/content-address.js";
import { isPersisted, type TRegisteredDomain } from "../../domains/resources.js";
import {
	type TDomainDiscoveryInfo,
	type TResultSchemas,
	type TStepDefinitions,
	type TStepDescriptor,
	type TStepSummaries,
	type TStepperSummary,
} from "../domains/step-discovery.js";
import { hostOfMethodName, hostScopedMethodName } from "../domains/step-method.js";
import {
	ResultSchemasSchema,
	StepDefinitionsSchema,
	StepSummariesSchema,
	declaredCount,
	domainSummary,
	stepDefinition,
	stepSummary,
	stepperStepsLink,
} from "../domains/step-discovery.js";
import { heldPerEntries, recordEntries, sameEntries } from "../derivations/held-per-entries.js";
import type { StepRegistry } from "./step-registry.js";
import type { TSourceLink } from "../../domains/source-link.js";
import { constructorName } from "../../domains/constructor-name.js";
import { declaredTargets, type AStepper } from "../domains/stepper.js";
import type { TSteppers } from "../domains/steppers.js";
import { isRead, mayCall } from "../../domains/actions.js";
import { predicatesOf } from "../derivations/predicate-registry.js";
import { StepContractSchema, productDomains } from "../domains/contract.js";

/** The concern catalog of actuality: its registered domains and the page targets its steppers declare. It is built again only where
 *  a domain or a target is added or replaced. */
export const concernCatalogOf = heldPerEntries(
	(world: TWorld) => [...recordEntries(world.domains), ...runSteppers(world).flatMap(declaredTargets)],
	(world: TWorld) => buildConcernCatalog(world.domains, runSteppers(world).flatMap(declaredTargets)),
);

/** Each stepper that the steps name, in the order the steps name them. Each entry holds the stepper's description, the
 *  number of its steps in `steps` and the link that reads the summaries of its steps. A stepper that another host declares
 *  is named with that host's prefix. steppersOf returns every stepper of actuality when it reads every step of a
 *  registry. `DeclaredSteps` returns this list with the steps. */
export function steppersOf(steps: TStepDescriptor[]): TStepperSummary[] {
	const byStepper = new Map<string, TStepperSummary>();
	for (const step of steps) {
		const host = hostOfMethodName(step.method);
		const stepper = host === undefined ? step.stepperName : hostScopedMethodName(host, step.stepperName);
		const entry = byStepper.get(stepper);
		if (entry) entry.steps += 1;
		else byStepper.set(stepper, { stepper, description: step.stepperDescription, steps: 1, [HYPERMEDIA.LINKS]: { steps: stepperStepsLink(stepper) } });
	}
	return [...byStepper.values()];
}

/** What actuality declares to every caller, apart from whether the caller may call each step: each step, the steppers of the
 *  steps and every domain, as summaries and as definitions, with the types and the predicates that no step's definition states, and the version of it all. */
type TDeclarations = {
	version: string;
	steps: TStepDescriptor[];
	steppers: TStepperSummary[];
	summaryDomains: TStepSummaries["domains"];
	definitionDomains: TStepDefinitions["domains"];
	concerns: TStepDefinitions["concerns"];
	predicates: TStepDefinitions["predicates"];
};

/** The declarations of a registry, held for one version of its steps and one set of registered domains. */
const heldDeclarations = new WeakMap<StepRegistry, { version: number; domains: readonly unknown[]; declarations: TDeclarations }>();

/** The entries of the registered domains that the declarations read: each domain, and the component it advertises, which a
 *  stepper sets and withdraws in place as it serves and stops serving the component's assets. */
const declaredDomainEntries = (domains: Readonly<Record<string, TRegisteredDomain>>): readonly unknown[] =>
	Object.entries(domains).flatMap(([key, domain]) => [key, domain, domain.ui]);

/** Returns what actuality declares to every caller. It is derived again where the registry's steps changed since the last
 *  derivation, which emits STEPS_CHANGED, or where a domain was declared, or its component advertised or withdrawn, since. */
function declarationsOf(world: TWorld, registry: StepRegistry): TDeclarations {
	const domains = declaredDomainEntries(world.domains);
	const held = heldDeclarations.get(registry);
	if (held !== undefined && held.version === registry.version && sameEntries(held.domains, domains)) return held.declarations;
	const steps = registry.descriptors();
	const entries = Object.entries(world.domains);
	const { persisted, references } = concernCatalogOf(world);
	const declared = {
		steps,
		steppers: steppersOf(steps),
		summaryDomains: Object.fromEntries(entries.map(([key, { description }]) => [key, domainSummary(key, description)])),
		definitionDomains: Object.fromEntries(entries.map(([key, domain]) => [key, domainDiscoveryInfo(key, domain, world.runtime.declaredSources?.domain(domain), steps)])),
		concerns: { persisted, references },
		// A step another host runs proves that host's predicates.
		predicates: predicatesOf(
			steps.flatMap(({ method, stepperName, stepName }) => {
				const { stepDef } = registry.named(method);
				return stepDef === undefined ? [] : [{ stepperName, actionName: stepName, step: stepDef }];
			}),
		).filter(({ name, method }) => name !== method),
	};
	const declarations = { ...declared, version: contentHash(JSON.stringify(declared)) };
	heldDeclarations.set(registry, { version: registry.version, domains, declarations });
	return declarations;
}

/** Whether a caller holding `held` may call each step of the declarations. */
const callableTo = (steps: readonly TStepDescriptor[], held: string | string[] | undefined): boolean[] => steps.map((step) => mayCall(held, step));

/** The reads of what actuality declares: its steps as summaries and as definitions, and the schemas of their results. The registry is actuality's, which holds the steps a
 *  transport injected. Each read lists every step: one that its caller can't call is listed, so a link to it leads to the action it requires, and a caller narrows the
 *  list with the list combinators. */
export class DeclaredSteps {
	constructor(
		private readonly world: TWorld,
		private readonly registry: StepRegistry,
	) {}

	/** The summaries, each with whether a caller holding `held` may call it, with the steppers of the steps and every domain, as a counted list of steps. */
	summaries(held: string | string[] | undefined): TStepSummaries {
		const { steps, steppers, summaryDomains } = declarationsOf(this.world, this.registry);
		const callable = callableTo(steps, held);
		return { steppers, steps: steps.map((step, at) => stepSummary(step, callable[at] === true)), domains: summaryDomains, ...counted(steps.length) };
	}

	/** The definitions, each with whether a caller holding `held` may call it and the source that declares it where actuality's runtime holds the declared
	 *  sources, with the steppers of the steps, every domain, the types and the predicates that no definition states, as a counted list of steps. */
	definitions(held: string | string[] | undefined): TStepDefinitions {
		const { version, steps, steppers, definitionDomains, concerns, predicates } = declarationsOf(this.world, this.registry);
		const callable = callableTo(steps, held);
		const sources = this.world.runtime.declaredSources;
		return {
			version,
			steppers,
			steps: steps.map((step, at) => stepDefinition(step, callable[at] === true, sources?.step(step))),
			domains: definitionDomains,
			concerns,
			predicates,
			...counted(steps.length),
		};
	}

	/** The schema of the result of each step that declares its products, as a counted list. */
	resultSchemas(): TResultSchemas {
		const steps = declarationsOf(this.world, this.registry).steps.flatMap(({ method, outputSchema }) => (outputSchema === undefined ? [] : [{ method, outputSchema }]));
		return { steps, ...counted(steps.length) };
	}
}

/** The fields of a listed step that name what it names: its method, its pattern, and, at the definition detail, the domain
 *  of each parameter and of its products. */
const NamingStepSchema = z.object({ method: z.string(), pattern: z.string(), paramDomains: z.record(z.string(), z.string()).optional(), contract: StepContractSchema.optional() });
const namingSteps = (items: readonly TListItem[]) => items.map((item) => NamingStepSchema.parse(item));
/** The keys of the domains the steps name: each part of its pattern, and the domains its definition states. */
const namedDomains = (items: readonly TListItem[]): Set<string> =>
	new Set(
		namingSteps(items).flatMap((step) => [
			...phraseParts(step.pattern).map(({ domain }) => domain),
			...(step.paramDomains === undefined ? [] : Object.values(step.paramDomains)),
			...productDomains(step),
		]),
	);

/** Each stepper of the kept steps, with how many of them it declares. */
const keptSteppers = (items: readonly TListItem[], products: Readonly<Record<string, unknown>>): TStepperSummary[] => {
	const methods = namingSteps(items).map(({ method }) => method);
	return StepSummariesSchema.shape.steppers.parse(products.steppers).flatMap((entry) => {
		const steps = declaredCount(entry, methods);
		return steps === 0 ? [] : [{ ...entry, steps }];
	});
};
const keptDomains = (items: readonly TListItem[], products: Readonly<Record<string, unknown>>) =>
	keptEntries(z.record(z.string(), z.unknown()).parse(products.domains), namedDomains(items));

/** The list of a read of the step summaries: its steps, with the steppers and the domains they name. */
export const STEP_SUMMARIES_LIST = listOf(StepSummariesSchema, "steps", { narrows: { steppers: keptSteppers, domains: keptDomains } });
/** The list of a read of the step definitions: its steps, with the steppers, the domains, the concerns and the predicates they name. */
export const STEP_DEFINITIONS_LIST = listOf(StepDefinitionsSchema, "steps", {
	narrows: {
		steppers: keptSteppers,
		domains: keptDomains,
		concerns: (items, products, matched) => {
			const named = namedDomains(items);
			const domains = StepDefinitionsSchema.shape.domains.parse(products.domains);
			const { persisted, references } = TypeCatalogSchema.parse(products.concerns);
			const kept = keptEntries(references, named);
			const types = new Set(
				[...[...named].map((key) => domains[key]?.persistedAs), ...Object.values(kept).map(({ targetPersistedAs }) => targetPersistedAs)].filter((type) => type !== undefined),
			);
			// A caller that matches a persisted type's label reads that type's concern, whether or not a kept step names the type.
			for (const type of Object.keys(persisted)) if (matched.some((text) => text.toLowerCase() === type.toLowerCase())) types.add(type);
			return { persisted: Object.fromEntries(Object.entries(persisted).filter(([type]) => types.has(type))), references: kept };
		},
		predicates: (items, products) => {
			const methods = new Set(namingSteps(items).map(({ method }) => method));
			return StepDefinitionsSchema.shape.predicates.parse(products.predicates).filter(({ method }) => method !== undefined && methods.has(method));
		},
	},
});

/** The list of a read of the schemas of results: its steps. */
export const RESULT_SCHEMAS_LIST = listOf(ResultSchemasSchema, "steps");

/** The refusal of a domain whose preview names a step that isn't a read of a parameter the domain takes. */
export const previewNotReadRefusal = (key: string, method: string, param: string): string =>
	`the domain ${key} states the preview ${method} {${param}}, which isn't a read whose parameter ${param} takes ${key}`;

/** The values a domain lists: its declared values, or the enum its schema states. A domain of open values doesn't list values. */
function valuesOf(key: string, domain: TRegisteredDomain): string[] | undefined {
	if (domain.values !== undefined) return domain.values;
	const enumerated = jsonSchemaFor(`domain "${key}"`, domain.schema, "input").enum;
	return Array.isArray(enumerated) ? enumerated.map(String) : undefined;
}

/** A registered domain as a read of actuality's declarations states it. It holds the domain's enum values where its schema
 *  states them. Throws for a preview that doesn't name a read among `steps` whose parameter takes the domain. */
function domainDiscoveryInfo(key: string, domain: TRegisteredDomain, source: TSourceLink | undefined, steps: readonly TStepDescriptor[]): TDomainDiscoveryInfo {
	const { ui } = domain;
	const preview = ui?.preview;
	if (preview !== undefined) {
		const read = steps.find(({ method }) => method === preview.method);
		if (read === undefined || !isRead(read) || read.paramDomains[preview.param] !== key) throw new Error(previewNotReadRefusal(key, preview.method, preview.param));
	}
	return {
		description: domain.description,
		...(domain.descriptionMedia === undefined ? {} : { descriptionMedia: domain.descriptionMedia }),
		values: valuesOf(key, domain),
		stepperName: domain.stepperName,
		persistedAs: isPersisted(domain.topology) ? domain.topology.persistedAs : undefined,
		ui,
		...(source === undefined ? {} : { [HYPERMEDIA.LINKS]: { source } }),
	};
}

/** Each stepper, with what it does and each of its steps as its key and its pattern, or its key alone where it doesn't have one: what
 *  the CLI's `--show-steppers` prints. */
export function listedSteppers(steppers: AStepper[]): TSteppers {
	const listed = steppers.map((stepper) => ({
		stepper: constructorName(stepper),
		description: stepper.description,
		// A step without a pattern, such as prose, is listed by its key.
		steps: Object.entries(stepper.steps).map(([key, step]) => {
			const pattern = step.gwta ?? step.exact;
			return pattern === undefined ? key : `${key}: ${pattern}`;
		}),
	}));
	return { steppers: listed, ...counted(listed.length) };
}
