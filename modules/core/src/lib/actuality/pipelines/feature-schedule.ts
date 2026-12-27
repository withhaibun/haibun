/**
 * The features an actuality executes, one after another. Where the caller plans the features to run from their last traces
 * (`featuresToRun`), actuality executes those, in the planned order, and asks for the plan again after each: a feature whose generators ran again and wrote the same
 * content stays unrun. Each change of what runs is stated. A file whose kireji export holds several features is one path, so its features run or stay together.
 *
 * A failed feature leaves the verdict of each later feature that may read its output open, so that feature doesn't run, and a feature
 * whose last trace shows it doesn't read that output runs (L5). Without a plan's traces each later feature may read it.
 */
import type { TFeatureResult } from "../../domains/protocol.js";
import type { TResolvedFeature } from "../../steps/domains/stepper.js";
import { readsOutputOf } from "../derivations/feature-currency.js";
import { CAUSE, type TRan, type TRerun } from "../domains/feature-trace.js";
import type { TWorld } from "../domains/world.js";

export class FeatureSchedule {
	readonly #world: TWorld;
	readonly #features: readonly TResolvedFeature[];
	readonly #continueAfterError: boolean;
	#plan: readonly TRerun[] | undefined;
	readonly #ran: TRan[] = [];
	readonly #ended = new Map<TResolvedFeature, TFeatureResult>();
	readonly #failed: TFeatureResult[] = [];
	readonly #heldBack = new Set<TResolvedFeature>();
	/** The features planned as the actuality starts, in order. */
	readonly planned: readonly TResolvedFeature[];

	constructor(features: readonly TResolvedFeature[], world: TWorld, continueAfterError: boolean) {
		[this.#world, this.#features, this.#continueAfterError] = [world, features, continueAfterError];
		this.#plan = world.runtime.featuresToRun?.([]);
		this.planned = this.#waiting();
		const left = [...new Set(features.filter((feature) => !this.planned.includes(feature)).map(({ path }) => path))];
		if (left.length > 0) world.eventLogger.info(`these features stay unrun, since what each read holds as it read it: ${left.join(", ")}`);
	}

	/** The features yet to end, in the planned order, or as listed where no plan is stated. */
	#waiting(): TResolvedFeature[] {
		const planned = this.#plan === undefined ? this.#features : this.#plan.flatMap(({ path }) => this.#features.filter((feature) => feature.path === path));
		return planned.filter((feature) => !this.#ended.has(feature));
	}

	/** Returns the next feature that runs, or undefined where none is left, and states each feature a failed one holds back before it. */
	next(): TResolvedFeature | undefined {
		for (const feature of this.#waiting()) {
			const cause = this.#holding(feature);
			if (cause === undefined) return feature;
			if (!this.#heldBack.has(feature)) this.#world.eventLogger.info(`${feature.path} doesn't run: it may read what ${cause.path} wrote, and ${cause.path} failed`);
			this.#heldBack.add(feature);
		}
		return undefined;
	}

	/** Returns the failed feature whose output `feature` may read, or undefined where none holds it back. */
	#holding(feature: TResolvedFeature): TFeatureResult | undefined {
		const last = this.#world.runtime.featureTraces?.find(({ path }) => path === feature.path);
		return this.#continueAfterError ? undefined : this.#failed.find(({ path, trace }) => readsOutputOf(trace, path, last));
	}

	/** Takes the result of `feature`, which has ended, and plans the rest from it. Returns whether it was the last, and whether another runs after it as it ended. */
	end(feature: TResolvedFeature, result: TFeatureResult): { isLast: boolean; continues: boolean } {
		this.#ended.set(feature, result);
		const ofPath = this.#features.filter(({ path }) => path === feature.path);
		if (ofPath.every((each) => this.#ended.has(each))) {
			this.#ran.push({ path: feature.path, generated: Object.assign({}, ...ofPath.map((each) => this.#ended.get(each)?.trace?.generated)) });
			this.#replan();
		}
		const isLast = this.next() === undefined;
		if (!result.ok) this.#failed.push(result);
		return { isLast, continues: this.next() !== undefined };
	}

	/** Plans the features again from those that ran, and states each feature that no longer runs, and each that does now, with why. */
	#replan(): void {
		const { runtime, eventLogger } = this.#world;
		const [was, now] = [this.#plan, runtime.featuresToRun?.(this.#ran)];
		if (was === undefined || now === undefined) return;
		this.#plan = now;
		const without = (some: readonly TRerun[], others: readonly TRerun[]) => some.filter(({ path }) => ![...others, ...this.#ran].some((other) => other.path === path));
		const [current, added] = [without(was, now), without(now, was)];
		for (const { path } of current) eventLogger.info(`${path} stays unrun: each feature it read ran again and wrote what it read`);
		for (const { path } of added) eventLogger.info(`${path} runs too: a feature that ran again wrote what it reads`);
		runtime.featureCauses = {
			...runtime.featureCauses,
			...Object.fromEntries([
				...now.map(({ path, cause }) => [path, cause] as const),
				...current.map(({ path, cause }) => [path, { kind: CAUSE.unchanged, age: cause.age }] as const),
			]),
		};
	}
}
