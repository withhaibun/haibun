/**
 * <shu-step-detail>: one step of a run, as its own record states it.
 *
 * A step is a record: what was requested, what ran, how it went and why it failed, how long it took, where it ran, and
 * what it had to hold to run. This reads that record and the variables whose records link the step, so the pane is a
 * read of the graph rather than a second account of the same act. Its why opens the proof actuality recorded for the step.
 * The read is a load controller's, so opening another step ends the earlier read without showing it, and a refused read
 * shows the refusal and its remedy.
 */
import { callAgain } from "@haibun/core/lib/rpc-wire.js";
import { instructed } from "@haibun/core/lib/domains/refusal-terms.js";
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { PROV_ACTIVITY } from "@haibun/core/lib/domains/vocabularies.js";
import { recordJson } from "./json-disclosure.js";
import { html, css, type TemplateResult } from "lit";
import * as z from "zod";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { SHU_EVENT, SHU_TAG, SHU_ATTR } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { shuBaseStyles } from "./styles.js";
import { subscribeBatchedEvents } from "../controllers/event-stream-controller.js";
import { variablesOf, type TVariableSet } from "../derivations/step-variables.js";
import { anIndividual, type TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { calledMethod, calledParts, CONTRACT_STATE, formatSeqPath, parseRecordName, SEQ_PATH_FIELD, stepLine, type TStepLine } from "@haibun/core/lib/seq-path.js";
import { statusSymbol, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { stepDerivation } from "@haibun/core/lib/domains/state-badge.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { stateBadgeTpl } from "./state-badge.js";
import { actionRef, calledRef, originLink, recordRef } from "./shu-ref.js";
import { whyTpl } from "./why.js";
import { appAccessLevel } from "../controllers/view-query-controller.js";
import { catalog } from "../controllers/catalog-controller.js";
import { recordRead, variablesSetByRead } from "../controllers/read-controller.js";
import { LoadController } from "../controllers/load-controller.js";
import { loadTpl, refusalTpl } from "./load-renders.js";
import { emptyState, waitingTpl } from "./empty-state.js";
import { actualityStepsNext } from "./actuality-states.js";

/** The verdict whether a step's contract held states, which its badge shows. */
const CONTRACT_VERDICT = { [CONTRACT_STATE.holds]: VERDICT.proved, [CONTRACT_STATE.refused]: VERDICT.refuted } as const;

/** The most variables of a step the pane lists. */
const LISTED_VARIABLES = 200;

/** The title of a step, naming it by its key. */
export const stepTitle = (key: string): string => `Step [${key}]`;

/** The message a step the page can't read shows in place of its record. */
export const stepNotReadMessage = (key: string): string => `${stepTitle(key)} wasn't read.`;

/** The label that counts the `count` variables a step set, of which the pane lists the first `listed`. */
export const dataSetLabel = (count: number, listed = count): string => `Data set (${listed < count ? `the first ${listed} of ${count}` : count}):`;

/** The refusal for a pane that opens a step detail at a record of a type it doesn't show. */
export const recordTypeNotShownRefusal = (shown: string, persistedAs: string): string =>
	`<${SHU_TAG.STEP_DETAIL}> shows only ${shown} records, and was opened with a record of the type ${persistedAs}`;

/** The record of the step the view shows, its type and its id, or undefined before a pane opens it. */
const StateSchema = z.object({ record: z.object({ persistedAs: z.string(), id: z.string() }).optional() });

/** The step's record, the variables of it the pane lists, and how many it set. */
type TStepData = { step?: Record<string, unknown>; variablesSet: TVariableSet[]; variableCount: number };

/** The remedy of a step that failed and whose record states no method to call again. */
const WITHOUT_METHOD = instructed("run the feature that holds the step again");

export class ShuStepDetail extends ShuElement<typeof StateSchema> {
	/** One step as a prov:Activity: its record, and the variables it set. */
	summarizeForContext(): TLinkedData | null {
		const data = this.#load.page;
		if (!data?.step) return null;
		return {
			"@id": `view:step-${this.state.record?.id}`,
			"@type": PROV_ACTIVITY,
			name: "a step's detail",
			step: data.step,
			...(data.variablesSet.length ? { variablesSet: data.variablesSet } : {}),
		};
	}

	static styles = [
		shuBaseStyles,
		css`
			:host { display: block; font-size: var(--shu-font-md); }
			.step-detail { padding: var(--shu-space-4); }
			.step-detail h4 { margin: 0 0 var(--shu-space-4); font-size: var(--shu-font-lg); }
			.step-detail .field { margin-bottom: var(--shu-space-3); }
			.step-detail .label { font-weight: 600; color: var(--shu-fg-muted); }
			.step-detail .value { margin-left: var(--shu-space-2); }
			.step-detail pre { background: var(--shu-bg-elevated); padding: var(--shu-space-3); border-radius: var(--shu-radius); font-size: var(--shu-font-md); white-space: pre-wrap; word-break: break-all; margin: var(--shu-space-2) 0; }
			.step-detail .section { border-top: var(--shu-border-w) solid var(--shu-border); padding-top: var(--shu-space-3); margin-top: var(--shu-space-4); }
			.step-detail .var-row { display: flex; gap: var(--shu-space-4); padding: var(--shu-space-1) 0; }
		`,
	];

	constructor() {
		super(StateSchema, {});
	}

	/** The step's record and the first `LISTED_VARIABLES` variables it set. */
	readonly #load = new LoadController<TStepData>(this, async (signal) => {
		const { record } = this.state;
		if (record === undefined) return { ok: true, value: { variablesSet: [], variableCount: 0 } };
		// One record, read by the name it carries: a step is a record a reader opens, not a query they run.
		const [read, set] = await Promise.all([recordRead(record.persistedAs, record.id, signal), variablesSetByRead(record.persistedAs, record.id, LISTED_VARIABLES, signal)]);
		if (!read.ok) return read;
		if (!set.ok) return set;
		return { ok: true, value: { step: read.value.vertex, variablesSet: variablesOf(set.value.vertices), variableCount: set.value.total } };
	});

	/** The step this pane reads, as the record it is. */
	override paneSubject(): TContextPattern[] | null {
		const { record } = this.state;
		return record === undefined ? null : [anIndividual(record.persistedAs, record.id)];
	}

	override presents(): readonly TRecordName[] {
		const { record } = this.state;
		return record === undefined ? [] : [{ label: record.persistedAs, id: record.id }];
	}

	override subjectRecord(): Readonly<Record<string, unknown>> | undefined {
		return this.#load.page?.step;
	}

	/** Opens the step record `id` as a record's view opens its record, which re-keys the read. Resolves once the read
	 *  settles, so a pane's attach ends after the data arrives; a failed read shows in the view. Throws for a record of a
	 *  type whose declaration doesn't name this view. */
	async open(id: string, persistedAs: string): Promise<void> {
		const shown = catalog().typeShownIn(SHU_TAG.STEP_DETAIL);
		if (persistedAs !== shown) throw new Error(recordTypeNotShownRefusal(shown, persistedAs));
		this.setState({ record: { persistedAs, id } });
		// Opening a step is a reader's move to it, stated as a record column states its record. The load below runs again
		// whenever the actuality being read moves on, which isn't a move of the reader's, so it doesn't state the subject.
		const patterns = this.paneSubject();
		if (patterns)
			this.dispatchEvent(new CustomEvent(SHU_EVENT.CONTEXT_CHANGE, { detail: { patterns, readLevel: appAccessLevel(), label: persistedAs }, bubbles: true, composed: true }));
		await this.updateComplete;
		await this.#load.run();
	}

	protected override onConnected(): void {
		// A step still running reaches its end while this pane is open, and its record then shows it. A step that has
		// ended will not change again, so it is read once: a pane that re-read on every announcement would never settle,
		// since reading actuality is itself something actuality announces. In snapshot mode actuality doesn't change.
		if (this.hasAttribute(SHU_ATTR.SNAPSHOT_TIME)) return;
		const readUntilEnded = (): void => {
			if (!this.#load.pending && !this.#ended()) this.#load.reread();
		};
		this.autoTeardown(subscribeBatchedEvents({ onBatch: readUntilEnded, onReconnect: readUntilEnded }));
	}

	/** Whether the step this pane shows has ended, which is when its record stops changing. */
	#ended(): boolean {
		const step = this.#load.page?.step;
		return step !== undefined && stepLine(step).ended !== undefined;
	}

	/** A variable the step set, as a link to its record. */
	private variableRef({ name, graph }: TVariableSet): TemplateResult {
		return recordRef({ persistedAs: graph, id: name }, name);
	}

	render(): TemplateResult {
		const { record } = this.state;
		if (record === undefined) return waitingTpl(html`Reading the step…`);
		const name = parseRecordName(record.id);
		const key = name === undefined ? record.id : formatSeqPath(name.path);
		return loadTpl(this.#load, html`Reading step [${key}]`, (data) => this.renderContent(key, data, record), {
			failed: (refusal) => emptyState({ message: stepNotReadMessage(key), next: refusalTpl(refusal) }),
		});
	}

	/** A step's words, its action and how it ended, whether its contract held, where and how long it ran, and the action its call
	 *  presented or that it was allowed within its call, with the held action that allowed it. The why beside the step opens the
	 *  proof of its contract. The glyph of how it ended is the one the log and the rail use. */
	private renderLine(line: TStepLine, level: string, record: TIndividualAddress): TemplateResult {
		const { dispatch, action } = line;
		const outcome = statusSymbol({ status: line.status, level, id: record.id, ...(line.called === undefined ? {} : calledParts(line.called)) });
		return html`
			<div class="field"><span class="label">Step:</span> <span class="value">${line.text}</span></div>
			<div class="field"><span class="label">Action:</span> <span class="value"><span title=${outcome.title}>${outcome.glyph}</span> ${line.called === undefined ? "" : calledRef(line.called)}</span></div>
			${line.error === undefined ? "" : html`<div class="field"><span class="label">Error:</span> ${refusalTpl({ error: line.error, remedy: line.called === undefined ? WITHOUT_METHOD : callAgain(calledMethod(line.called)) })}</div>`}
			${line.contract === undefined ? "" : html`<div class="field" data-concern=${SHU_CONCERNS["step-contract"]}><span class="label">Contract:</span> <span class="value">${this.contractTpl(line.contract, record)} contract ${line.contract}</span></div>`}
			<div class="section"><span class="label">Ran:</span> <span class="value">${dispatch === undefined ? "" : dispatch.via}${dispatch?.on === undefined ? "" : html` ${originLink(dispatch.on)}`}${line.tookMs === undefined ? "" : ` ${line.tookMs}ms`}</span></div>
			${action === undefined ? "" : html`<div class="field"><span class="label">Capability:</span> <span class="value">${action.presented === undefined ? "allowed within its call" : html`presented ${actionRef(action.presented)}`}${action.allowed === undefined ? "" : html` allowed by ${actionRef(action.allowed)}`}</span></div>`}`;
	}

	/** The badge of whether the contract of the step whose record is `record` held, which opens the step's derivation. */
	private contractTpl(contract: keyof typeof CONTRACT_VERDICT, record: TIndividualAddress): TemplateResult {
		const badge = { state: CONTRACT_VERDICT[contract], derivation: stepDerivation(record.id) };
		return stateBadgeTpl({ badge, concern: pageConcern("step-contract-status"), sentence: `the step's contract ${contract}`, about: record });
	}

	private renderContent(key: string, data: TStepData, record: TIndividualAddress): TemplateResult {
		const { id } = record;
		const { step, variablesSet, variableCount } = data;
		if (!step && variablesSet.length === 0) return emptyState({ message: `Actuality has no record of step [${key}].`, next: actualityStepsNext() });
		const line = step === undefined ? undefined : stepLine(step);
		return html`<div class="step-detail">
			<h4>${stepTitle(key)} ${line === undefined ? "" : whyTpl(id)}</h4>
			${line === undefined ? "" : this.renderLine(line, String(step?.[SEQ_PATH_FIELD.level]), record)}
			${
				variablesSet.length > 0
					? html`
				<div class="section"><span class="label">${dataSetLabel(variableCount, variablesSet.length)}</span>
					${variablesSet.map((v) => html`<div class="var-row"><span style="color:var(--shu-fg-faded);font-size:var(--shu-font-sm)">${v.graph}</span> ${this.variableRef(v)}</div>`)}
				</div>
			`
					: ""
			}
			${step ? recordJson(step, true) : ""}
		</div>`;
	}
}

defineElement(SHU_TAG.STEP_DETAIL, ShuStepDetail);
