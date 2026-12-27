/**
 * The features an actuality executes, one after another. Where the caller plans the features to run from their last traces
 * (`featuresToRun`), actuality executes those, in the planned order, and asks for the plan again after each: a feature whose generators ran again and wrote the same
 * content stays unrun. Each change of what runs is stated. A file whose kireji export holds several features is one path, so its features run or stay together.
 *
 * A changed feature may read what a feature that stays unrun writes. That feature then runs, and the changed one again after it, whose first run has no verdict.
 *
 * A failed feature leaves the verdict of each later feature that may read its output open, so that feature doesn't run, and neither does a feature that may read what
 * a feature held back so writes. One whose last trace shows it reads neither runs (L5). Without a plan's traces each later feature may read it.
 */
import type { TFeatureResult } from "../../domains/protocol.js";
import type { TResolvedFeature } from "../../steps/domains/stepper.js";
import { lackedBy, readsOutputOf } from "../derivations/feature-currency.js";
import { CAUSE, type TFeatureTrace, type TRan, type TRerun, type TTried } from "../domains/feature-trace.js";
import type { TWorld } from "../domains/world.js";

export class FeatureSchedule {
	readonly #world: TWorld;
	readonly #features: readonly TResolvedFeature[];
	readonly #continueAfterError: boolean;
	#plan: readonly TRerun[] | undefined;
	readonly #ran: TRan[] = [];
	readonly #tried = new Map<string, TTried>();
	readonly #ended = new Map<TResolvedFeature, TFeatureResult>();
	readonly #failed: TFeatureResult[] = [];
	readonly #heldBack = new Set<TResolvedFeature>();
	/** The features planned as the actuality starts, in order. */
	readonly planned: readonly TResolvedFeature[];

	constructor(features: readonly TResolvedFeature[], world: TWorld, continueAfterError: boolean) {
		[this.#world, this.#features, this.#continueAfterError] = [world, features, continueAfterError];
		this.#plan = world.runtime.featuresToRun?.([], []);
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
			if (!this.#heldBack.has(feature))
				this.#world.eventLogger.info(
					`${feature.path} doesn't run: it may read what ${cause} writes, and ${cause} ${this.#failed.some(({ path }) => path === cause) ? "failed" : "didn't run"}`,
				);
			this.#heldBack.add(feature);
		}
		return undefined;
	}

	#traceOf = (path: string): TFeatureTrace | undefined => this.#world.runtime.featureTraces?.find((one) => one.path === path);

	/** Returns the path of the feature that failed, or was held back, whose output `feature` may read, or undefined where none holds it back. */
	#holding(feature: TResolvedFeature): string | undefined {
		if (this.#continueAfterError) return undefined;
		const [last, tried] = [this.#traceOf(feature.path), this.#tried.get(feature.path)];
		const reader = last === undefined || tried === undefined ? last : { ...last, passed: true, used: tried.used };
		const writers = [...this.#failed, ...[...this.#heldBack].filter((held) => held !== feature).map(({ path }) => ({ path, trace: this.#traceOf(path) }))];
		return writers.find(({ path, trace }) => readsOutputOf(trace, path, reader))?.path;
	}

	/** Returns the first feature that has yet to run and writes what `feature` read as it ran to `result`, which then isn't its verdict, or undefined where it lacked none. */
	lacked({ path }: TResolvedFeature, { trace }: TFeatureResult): string | undefined {
		if (this.#plan === undefined || trace === undefined) return undefined;
		return lackedBy([...new Set(this.#features.map((feature) => feature.path))], this.#world.runtime.featureTraces ?? [], this.#ran, { path, used: trace.used })[0];
	}

	/** Leaves `feature` without a verdict, since `result` read what `lacked` writes before that one had written it: each such writer runs, and the feature again after it. */
	again({ path }: TResolvedFeature, { trace }: TFeatureResult, lacked: string): void {
		this.#world.eventLogger.info(`${path} runs again after ${lacked}, which writes what it read, so it has no verdict yet`);
		this.#tried.set(path, { path, used: trace?.used ?? {}, lacked });
		this.#replan();
	}

	/** Takes the result of `feature`, which has ended, and plans the rest from it. Returns whether it was the last, and whether another runs after it as it ended. */
	end(feature: TResolvedFeature, result: TFeatureResult): { isLast: boolean; continues: boolean } {
		this.#ended.set(feature, result);
		const ofPath = this.#features.filter(({ path }) => path === feature.path);
		if (ofPath.every((each) => this.#ended.has(each))) {
			this.#tried.delete(feature.path);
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
		const [was, now] = [this.#plan, runtime.featuresToRun?.(this.#ran, [...this.#tried.values()])];
		if (was === undefined || now === undefined) return;
		this.#plan = now;
		const without = (some: readonly TRerun[], others: readonly TRerun[]) => some.filter(({ path }) => ![...others, ...this.#ran].some((other) => other.path === path));
		const [current, added] = [without(was, now), without(now, was)];
		for (const { path } of current) eventLogger.info(`${path} stays unrun: each feature it read ran again and wrote what it read`);
		for (const { path, cause } of added)
			eventLogger.info(`${path} runs too: ${cause.kind === CAUSE.provides ? `${cause.of} reads what it writes` : "a feature that ran again wrote what it reads"}`);
		runtime.featureCauses = {
			...runtime.featureCauses,
			...Object.fromEntries([
				...now.map(({ path, cause }) => [path, cause] as const),
				...current.map(({ path, cause }) => [path, { kind: CAUSE.unchanged, age: cause.age }] as const),
			]),
		};
	}
}
