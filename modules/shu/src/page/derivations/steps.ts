/**
 * The steps the page reads of actuality, as a view and a call look one up: by its friendly name or its method, the steps
 * that join a domain, the steps an action allows, the types whose records a step concerns, and the domain options a selector offers.
 */
import { domainParts, TYPE_NAMING_DOMAINS } from "@haibun/core/lib/domains/domains.js";
import { DOMAIN_INDIVIDUAL_ADDRESS } from "@haibun/core/lib/domains/references.js";
import { parseSeqPath } from "@haibun/core/lib/seq-path.js";
import { actionsRequired, mayCall, requestsRead, type TRequirements } from "@haibun/core/lib/domains/actions.js";
import type { TConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import type { TDomainDiscoveryInfo, TPredicate, TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import { contractProducts, productDomains } from "@haibun/core/lib/contract.js";
import { stepsByName } from "@haibun/core/lib/steps/derivations/step-names.js";
import type { TStepList } from "../machines/registry.js";
import { acts, reads, type TLink } from "../domains/links.js";

/** The index of each list's steps by both names of each step, made once per list. */
const indexes = new WeakMap<TStepList, Map<string, TStepDefinition>>();

/** Returns the index of every step `list` declares by name (`stepsByName`), whether or not the page may call it. */
function indexOf(list: TStepList): Map<string, TStepDefinition> {
	const held = indexes.get(list);
	if (held !== undefined) return held;
	const byName = stepsByName(list.steps);
	indexes.set(list, byName);
	return byName;
}

/** Returns the step `name` names, by its friendly name or its method, or undefined where `list` doesn't declare one. */
export const stepNamed = (list: TStepList, name: string): TStepDefinition | undefined => indexOf(list).get(name);

/** Whether `list` declares the step `name` names and the page may call it. */
export function mayCallNamed(list: TStepList, name: string): boolean {
	const step = stepNamed(list, name);
	return step !== undefined && list.mayCall(step);
}

/** Returns the definition of the step `name` names. Throws where `list` doesn't hold one. */
export function definitionOf(list: TStepList, name: string): TStepDefinition {
	const step = stepNamed(list, name);
	if (step === undefined) throw new Error(`actuality's steps don't hold a step named "${name}"`);
	return step;
}

/** Returns the method of the step `name` names. Throws where `list` doesn't hold one. */
export const methodOf = (list: TStepList, name: string): string => definitionOf(list, name).method;

/** Returns a link to the step `method` names: a read where a call of the step requests one (`requestsRead`), and an act otherwise, as
 *  for a method the steps don't hold. A call of a ViewAction acts, so the view it opens leaves its record. */
export function linkOf(list: TStepList, method: string, params: Record<string, unknown> | undefined, summary: string | undefined): TLink {
	const step = stepNamed(list, method);
	return step !== undefined && requestsRead(step) ? reads(method, params, summary) : acts(method, params, summary);
}

/** Returns the steps the page may call that take a domain and that return it, the domain named by its key or by the type it persists
 *  as. A step that takes a union takes each of its parts. */
export function stepsJoining(list: TStepList, name: string): { taking: TStepDefinition[]; returning: TStepDefinition[] } {
	const keys = new Set(Object.entries(list.domains).flatMap(([key, info]) => (key === name || info.persistedAs === name ? [key] : [])));
	return {
		taking: list.steps.filter((step) => Object.values(step.paramDomains).some((domain) => domainParts(domain).some((part) => keys.has(part))) && list.mayCall(step)),
		returning: list.steps.filter((step) => {
			const { domain } = contractProducts(step);
			return domain !== undefined && keys.has(domain) && list.mayCall(step);
		}),
	};
}

/** Returns every step `list` declares that returns the concern `domain`, whose pane it opens, whether or not the page may call it. A type whose records
 *  are persisted has none: a step that returns one reads or writes a record, and doesn't open its pane. */
export const stepsOpening = (list: TStepList, domain: string): TStepDefinition[] =>
	list.domains[domain]?.persistedAs === undefined ? list.steps.filter((step) => contractProducts(step).domain === domain) : [];

/** Returns the type a step's products persist as, or undefined where `list` doesn't declare the step or its products aren't a persisted type. */
export function typeProducedBy(list: TStepList, method: string): string | undefined {
	const step = stepNamed(list, method);
	const domain = step === undefined ? undefined : contractProducts(step).domain;
	return domain === undefined ? undefined : list.domains[domain]?.persistedAs;
}

/** Returns the steps that require an action `action` allows, among all a call of them requires, by the reading every gate on a call uses. */
export const stepsAllowedBy = <T extends TRequirements>(steps: readonly T[], action: string): T[] =>
	steps.filter((step) => actionsRequired(step).some((required) => mayCall(action, { capability: required })));

/** What an offer of a step or of a waypoint states of the records a call of it concerns: the domains of its values, and the types whose records it changes. */
export type TConcerning = { readonly domains: readonly string[]; readonly changes?: readonly string[] | undefined };
export const concerningOfStep = (step: TStepDefinition): TConcerning => ({
	domains: [...Object.values(step.paramDomains), ...productDomains(step)],
	changes: step.contract?.changes,
});
export const concerningOfPredicate = ({ parts }: TPredicate): TConcerning => ({ domains: parts.map(({ domain }) => domain) });

/** The domains whose values name a type or a record of any type. */
const ANY_TYPE_DOMAINS: readonly string[] = [...TYPE_NAMING_DOMAINS, DOMAIN_INDIVIDUAL_ADDRESS];

/** The types of the records a call concerns: `types`, each the type of a record one of its values holds or names, or of the records it changes, and `any`,
 *  whether one of its values names a type or a record of any type. */
export type TConcernedTypes = { readonly types: readonly string[]; readonly any: boolean };

/** Returns the types of the records a call concerns, by what `list` declares of each domain it states. */
export function concernedTypes(list: Pick<TStepList, "domains" | "concerns">, { domains, changes = [] }: TConcerning): TConcernedTypes {
	const parts = domains.flatMap(domainParts);
	const named = parts.flatMap((part) => list.domains[part]?.persistedAs ?? list.concerns.references[part]?.targetPersistedAs ?? []);
	return { types: [...new Set([...named, ...changes])], any: parts.some((part) => ANY_TYPE_DOMAINS.includes(part)) };
}

/** A domain a selector offers: its key, the type it queries, its description and stepper, and the group it shows under. */
export type TDomainOption = { key: string; queryLabel: string; description: string | undefined; stepperName: string | undefined; selectable: true; group: string };

/** The groups of the type selector: the types a feature declares (`declare type … by …`), each stepper's name, and a fallback for a type
 *  whose domain discovery doesn't name a stepper. */
const DOMAIN_GROUP = { declared: "Declared", builtIn: "Built-in" } as const;

/** The order of two type-selector groups: Declared first, each stepper's name in alphabetical order, and Built-in last. */
function groupRank(group: string): number {
	return group === DOMAIN_GROUP.declared ? 0 : group === DOMAIN_GROUP.builtIn ? 2 : 1;
}

/** Returns the domain options of the persisted types `catalog` declares: the declared ones first, then grouped and sorted by the
 *  stepper that declares each, and sorted by label within each group. Throws for a concern whose label reads as a stringified list. */
export function domainOptions(catalog: TConcernCatalog, domains: Record<string, TDomainDiscoveryInfo>): TDomainOption[] {
	const options = Object.values(catalog.persisted).map((concern): TDomainOption => {
		if (/^\s*\[.*\]\s*$/.test(concern.label)) throw new Error(`the concern label of domain ${concern.domainKey} reads as a stringified list: ${concern.label}`);
		const info = domains[concern.domainKey];
		return {
			key: concern.domainKey,
			queryLabel: concern.label,
			description: info?.description,
			stepperName: info?.stepperName,
			selectable: true,
			group: concern.declared ? DOMAIN_GROUP.declared : (info?.stepperName ?? DOMAIN_GROUP.builtIn),
		};
	});
	return options.sort((a, b) => groupRank(a.group) - groupRank(b.group) || a.group.localeCompare(b.group) || a.queryLabel.localeCompare(b.queryLabel));
}

/** Returns a step's key, as a feature's selectors read it, from its pattern or its qualified method: without its
 *  placeholders and its stepper's prefix, in kebab case. The keys of the step caller's page targets use the same key. */
export function normalizeStepKey(input: string): string {
	let s = input.replace(/\{[^}]*\}/g, "");
	if (/^[A-Z]\w+-/.test(s)) s = s.replace(/^[A-Z]\w+-/, "");
	s = s.replace(/([a-z0-9])([A-Z])/g, "$1-$2");
	return s.toLowerCase().replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
}

/** A step's label: its pattern, or its stepper and step names where it doesn't state a pattern. */
export const stepLabelOf = (step: { gwta?: string; stepperName: string; stepName: string }): string =>
	step.gwta === undefined ? `${step.stepperName}.${step.stepName}` : step.gwta;

/** Returns the path of the step an event of actuality names: the path it carries, or the path its id states. */
export function stepPathOfEvent(event: Record<string, unknown>): number[] | undefined {
	const carried = event.seqPath;
	if (Array.isArray(carried) && carried.every((n) => typeof n === "number")) return carried;
	if (carried !== undefined) throw new Error(`an event names its step's path as ${JSON.stringify(carried)}, not numbers`);
	return typeof event.id === "string" ? (parseSeqPath(event.id) ?? undefined) : undefined;
}
