/**
 * shu-graph-source: the axioms of what a graph view shows, or of the records a proof wrote, in a pane of its own: each frame in Manchester syntax, with its
 * axioms in DL notation, the statement and the record behind it on hover, the summary of the source's kinds, the format it
 * reads, and a copy and a download of its text. A line that states a record or a class links to its pane, the lines that
 * state the record a reader is on light, and the reader's line moves to the frame of each record a reader opens. A reader moves through the lines with the arrow keys, Home and End, and lets the
 * line go with Escape or a second press.
 *
 * The pane shows what `show axioms of {view}` returned, which a graph view's axioms control and an edge chosen in its DL view open it
 * with, the latter at the frame that states it. It holds the view the axioms state, so it reads that view again
 * in another format. A derivation's products open it at the frame of the first goal the proof couldn't prove, and a proof
 * doesn't state a view to read again. A frame that states a value of a record links to each passage of the record's source that
 * quotes the value, which opens the source with the passage selected. A view's explain opens it with the records the view presents,
 * whose axioms it reads at the page's level. A line whose frame carries a claim (`frame-claims.ts`) offers evaluate, which proves the
 * claim and shows its verdict, and why where it didn't hold, in the line.
 */
import { ARIA_PARTS } from "../../../domains/aria.js";
import { labelledAs, controlState } from "../../components/accessible-attributes.js";
import { pageConcern, SHU_CONCERNS } from "../../../domains/concern-targets.js";
import { css, html, nothing, unsafeCSS, type PropertyValues, type TemplateResult } from "lit";
import * as z from "zod";
import { FRAME_KIND, GraphAxiomsSchema, type TFrame } from "@haibun/core/lib/records/domains/axioms.js";
import { LOGIC_VIEW, RPC_METHOD, SHU_EVENT, SHU_TAG } from "../../../domains/elements.js";
import { GraphViewSchema, PresentedRecordsSchema, ViewAxiomsProductsSchema, type TPresentedRecords } from "../../../domains/graph-view.js";
import { defineElement } from "../../controllers/element-controller.js";
import { saveFile } from "../../controllers/file-controller.js";
import { LoadController } from "../../controllers/load-controller.js";
import { getPropertyDefinition, relationOfPredicate, typeShownIn } from "../../controllers/catalog-controller.js";
import { callStep, recordEvidenceRead, recordRead } from "../../controllers/read-controller.js";
import { findStep } from "../../controllers/registry-controller.js";
import type { TCallOutcome } from "../../pipelines/call-step.js";
import { refusalAmong } from "../../domains/refusal.js";
import { curieOf } from "@haibun/core/lib/records/domains/unit.js";
import { SubjectController } from "../../controllers/subject-controller.js";
import { ShuElement, type TLinkedData } from "../../components/shu-element.js";
import {
	disclosure,
	iconToggle,
	listWith,
	shuBaseStyles,
	shuIconButtonStyles,
	SHU_ACCENT_CSS,
	SHU_BOUNDED_PARTS_CSS,
	SHU_METADATA_CSS,
	SHU_VIEWPORT_CSS,
} from "../../components/styles.js";
import { revealInDocument } from "../../components/reveal.js";
import { linkTpl } from "../../components/ref-navigation.js";
import { paneHref } from "../../derivations/pane-kinds.js";
import { domainRef, recordRef, relationRef, stepRef } from "../../components/shu-ref.js";
import { emptyState } from "../../components/empty-state.js";
import { StepMethodSchema } from "@haibun/core/lib/steps/domains/step-method.js";
import { passageTpl } from "../../components/passage-link.js";
import type { TEvidence } from "../../domains/claims.js";
import { loadTpl, refusalTpl } from "../../components/load-renders.js";
import { SOURCE_FORMATS, SOURCE_FORMAT_IDS, sourceFormat, type TSourceFormat } from "../domains/sources.js";
import { frameOfNode, LITERAL_SHOWN_MAX, lineParts, linesOf, provenanceOf, statusOf, summaryOf } from "../derivations/source-lines.js";
import { classOfFrame, frameClaim, type TFrameClaim } from "../derivations/frame-claims.js";
import { stateBadgeTpl } from "../../components/state-badge.js";
import { callTrees, type TCallTree } from "../derivations/derivation-calls.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { DerivationCallSchema } from "@haibun/logic/domains/logic.js";
import { stepDerivation, type TBadgeDerivation } from "@haibun/core/lib/domains/state-badge.js";
import { IndividualAddressSchema, individualRemedy, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { REMEDY } from "@haibun/core/lib/rpc-wire.js";
import { VERDICT, type TVerdict } from "@haibun/core/lib/domains/protocol.js";
import { AS_DOCUMENT } from "@haibun/core/lib/domains/vocabularies.js";
import { DomainKeySchema } from "@haibun/core/lib/domains/domains.js";
import type { TGraphEdgeChosen } from "../domains/graph-types.js";
import { AnnounceController } from "../../controllers/announce-controller.js";
import { POLITENESS } from "../../../domains/announcement.js";
import { RefusalSchema, refusalReason } from "@haibun/logic/domains/readings.js";
import type { TCopied } from "../../ports.js";
import { optionTpl } from "../../components/option.js";
import { SHU_SYMBOLS } from "../../../domains/symbols.js";

/** The axioms the pane shows, and the view they state where they state one. */
const PaneAxiomsSchema = z.object({ ...GraphAxiomsSchema.shape, graphView: GraphViewSchema.optional() });
type TPaneAxioms = z.output<typeof PaneAxiomsSchema>;
/** The axioms the pane is given, the view they state, and the frame it opens at first. A step's products carry hypermedia markers
 *  and the fields of their own domain beside them, which the pane doesn't read. */
const GivenAxiomsSchema = PaneAxiomsSchema.extend({
	line: z.string().optional(),
	calls: z.array(DerivationCallSchema).optional(),
	selection: z.object({ key: z.string(), predicate: z.string(), declaredBy: DomainKeySchema }).optional(),
});
/** What a call of a derivation states where its record holds no verdict, as of a call whose proof didn't end. */
export const NO_CALL_VERDICT = "no verdict recorded";
/** The accessible name of the list of a derivation's calls. */
const CALLS_LABEL = "the calls of the derivation, each beneath the call that made it";
/** What the pane is given: axioms, the id of a step's record, whose derivation the pane reads, a test requirement's record, whose
 *  verdict's derivation the pane reads, or the records a view presents, whose axioms the pane reads at every level its reader reads. */
const GraphSourcePaneSchema = z.union([GivenAxiomsSchema, z.object({ step: z.string() }), z.object({ requirement: IndividualAddressSchema }).strict(), PresentedRecordsSchema]);
export type TGraphSourcePane = z.input<typeof GraphSourcePaneSchema>;

/** What a pane that has no axioms to show says in place of them. */
export const NO_AXIOMS_SHOWN = "This pane has no axioms to show yet.";

/** The source format a reader chose, and the frames whose reason a claim didn't hold they keep open. */
const GraphSourceStateSchema = z.object({ format: z.enum(SOURCE_FORMAT_IDS), openReasons: z.array(z.string()) });

/** A claim's verdict, and why the claim didn't hold, naming its witness, where it didn't. */
type TEvaluated = { verdict: TVerdict; reason?: string };
/** What a line states while its claim is evaluated. */
const EVALUATING = "Evaluating the claim";
/** The readings a claim that doesn't hold is proved under, in order, each with the verdict of the claim where the reading holds. */
const UNHELD_READINGS = [
	{ method: RPC_METHOD.NOT_THAT, verdict: VERDICT.refuted },
	{ method: RPC_METHOD.UNKNOWN_WHETHER, verdict: VERDICT.unknown },
] as const;

/** A link to the pane a frame's term opens: an individual's record, or a class's type. A property doesn't have a pane of its own. */
function termRef({ kind, assertedBy, name }: TFrame): TemplateResult | typeof nothing {
	if (kind === FRAME_KIND.individual && assertedBy !== undefined)
		return linkTpl(paneHref({ paneType: "entity", ...assertedBy }), SHU_SYMBOLS.open.glyph, { title: `open ${assertedBy.persistedAs} ${assertedBy.id}` });
	const type = classOfFrame(name);
	return kind === FRAME_KIND.class ? linkTpl(paneHref({ paneType: "type", persistedAs: type }), SHU_SYMBOLS.open.glyph, { title: `open the type ${type}` }) : nothing;
}

/** A frame's Manchester text, where each literal longer than a line shows is a reference to the record whose field holds it, named
 *  by the literal's start, as written. Copy reads the axioms' text, which states each literal whole. */
function lineTpl({ manchester, assertedBy }: TFrame): (TemplateResult | string)[] {
	return lineParts(manchester).map((part) => {
		if (typeof part === "string") return part;
		const shown = `${part.value.slice(0, LITERAL_SHOWN_MAX)}…`;
		return assertedBy === undefined
			? `${part.property} ${JSON.stringify(part.value)}`
			: html`${part.property} ${recordRef(assertedBy, shown, pageConcern("graph-source-long-literal"))}`;
	});
}

/** The record whose fact a frame states. */
type TFactRecord = NonNullable<TFrame["fact"]>["of"];
/** The CURIE of the record a fact is of. */
const factCurie = ({ of }: NonNullable<TFrame["fact"]>): string => curieOf({ label: of.persistedAs, id: of.id });

/** Returns the passages the record `of` cites as evidence of its values, or the refusal of its read. */
async function passagesOf({ persistedAs, id }: TFactRecord): Promise<TCallOutcome<TEvidence[]>> {
	const read = await recordRead(persistedAs, id);
	return read.ok ? recordEvidenceRead(persistedAs, read.value.edges) : read;
}

class ShuGraphSource extends ShuElement<typeof GraphSourceStateSchema> {
	static persistFields = ["format", "openReasons"] as const;

	/** The axioms a reader reads, as the pane holds them now. */
	summarizeForContext(): TLinkedData | null {
		const axioms = this.#axioms.page;
		return axioms === undefined
			? null
			: { "@id": "view:logic-view", "@type": AS_DOCUMENT, name: "the axioms of what a graph view shows, in Manchester syntax", content: axioms.text };
	}

	/** The line's status and an evaluation under way, announced politely as they change. */
	readonly #status = new AnnounceController(this, POLITENESS.polite);
	/** The axioms shown: those the pane was given, the derivation of the step it was given, those of the records it was given, or
	 *  those it read again in another format. */
	readonly #axioms: LoadController<TPaneAxioms> = new LoadController<TPaneAxioms>(
		this,
		async (signal): Promise<TCallOutcome<TPaneAxioms>> => {
			const read = this.derivationRead();
			if (read !== undefined) {
				const derived = await callStep(read.method, read.args, read.what, GivenAxiomsSchema, signal);
				return derived.ok ? { ok: true, value: this.opened(derived.value) } : derived;
			}
			const presented = this.#presented;
			if (presented !== undefined) return await callStep(RPC_METHOD.SHOW_AXIOMS, { view: presented }, "the axioms of the records a view presents", PaneAxiomsSchema, signal);
			const view = this.#axioms.page?.graphView;
			if (view === undefined) throw new Error("the axioms pane has nothing to read again: it was given neither a graph view nor a view's records");
			const format = sourceFormat(this.state.format);
			return await callStep(format.step, { view }, `the graph as ${format.label}`, ViewAxiomsProductsSchema, signal);
		},
		(read) => {
			if (!read.ok || this.derivationRead() === undefined) return;
			this.dispatchEvent(new CustomEvent(SHU_EVENT.PROOF_READ, { detail: read.value.frames, bubbles: true, composed: true }));
			void this.#passages.run();
		},
	);
	/** The passages each record the shown derivation states a fact of cites as evidence of its values, by the record's CURIE, or the refusal of
	 *  that record's read, so one refused record leaves the others' passages shown. */
	readonly #passages = new LoadController<ReadonlyMap<string, TCallOutcome<TEvidence[]>>>(this, async () => {
		const records = new Map((this.#axioms.page?.frames ?? []).flatMap(({ fact }) => (fact === undefined ? [] : [[factCurie(fact), fact.of] as const])));
		return { ok: true, value: new Map(await Promise.all([...records].map(async ([curie, record]) => [curie, await passagesOf(record)] as const))) };
	});
	/** The step whose derivation the pane reads, where it was given one. */
	#step: string | undefined = undefined;
	/** The test requirement whose verdict's derivation the pane reads, where it was given one. */
	#requirement: TIndividualAddress | undefined = undefined;
	/** The records whose axioms the pane reads, where it was given them. */
	#presented: TPresentedRecords | undefined = undefined;
	/** The evaluation of each line's claim the reader evaluated, by the frame's name. */
	readonly #evaluations = new Map<string, LoadController<TEvaluated>>();
	/** The reader's line. */
	#line: string | null = null;
	/** The edge the scene opened this pane for, if any. */
	#selection: TGraphEdgeChosen | undefined;
	/** The calls of the derivation the pane shows, as trees, each beneath the call that made it; none where it shows no derivation. */
	#calls: readonly TCallTree[] = [];
	/** The lines that state the page's active record. */
	#lit: ReadonlySet<string> = new Set();
	/** Whether the reader's line or the lit lines moved since the last render, to bring them into view. */
	#moved = false;
	readonly #subject = new SubjectController(this, (record) => this.follow(record === null ? undefined : record.id, this.#axioms.page));

	constructor() {
		super(GraphSourceStateSchema, { format: SOURCE_FORMATS[0].id, openReasons: [] });
	}

	override copied(): Promise<TCopied | null> {
		const text = this.#axioms.page?.text;
		return Promise.resolve(text === undefined ? null : { text });
	}

	protected override get copyable(): boolean {
		return this.#axioms.page !== undefined;
	}

	/** The axioms a pane request carries, and the frame it opens at first. */
	set products(data: Record<string, unknown>) {
		this.show(this.productsAs(GraphSourcePaneSchema, data));
	}

	/** The axioms a step's products carry, as an embedded product view gives them. */
	openProducts(products: Record<string, unknown>): void {
		this.products = products;
	}

	private show(given: z.output<typeof GraphSourcePaneSchema>): void {
		for (const evaluation of this.#evaluations.values()) evaluation.end();
		this.#evaluations.clear();
		this.#passages.hold(new Map());
		if ("frames" in given) return this.#axioms.hold(this.opened(given));
		this.#selection = undefined;
		this.#calls = [];
		this.#step = "step" in given ? given.step : undefined;
		this.#requirement = "requirement" in given ? given.requirement : undefined;
		this.#presented = "records" in given ? given : undefined;
		void this.#axioms.run();
	}

	/** The read of the derivation the pane was given: the derivation actuality recorded for a step, or the derivation of a requirement's
	 *  verdict; undefined where the pane was given neither. */
	private derivationRead(): { method: string; args: Record<string, unknown>; what: string } | undefined {
		const [step, requirement] = [this.#step, this.#requirement];
		if (step !== undefined)
			return { method: RPC_METHOD.RECORDED_DERIVATION, args: { step: { persistedAs: typeShownIn(SHU_TAG.STEP_DETAIL), id: step } }, what: `the derivation of ${step}` };
		if (requirement !== undefined) return { method: RPC_METHOD.REQUIREMENT_DERIVATION, args: { requirement }, what: `the derivation of the requirement ${requirement.id}` };
		return undefined;
	}

	/** Opens the pane at the line given axioms name, lights the lines of the reader's active record, and returns the axioms. */
	private opened({ line, selection, calls, ...axioms }: z.output<typeof GivenAxiomsSchema>): TPaneAxioms {
		this.#line = line === undefined ? null : line;
		this.#selection = selection;
		this.#calls = callTrees(calls ?? []);
		const record = this.#subject.record;
		this.light(record === null ? [] : [record.id], axioms);
		return axioms;
	}

	/** Moves the reader to the line that states the page's active record, where `axioms` state it, and lights the lines that state it. */
	private follow(id: string | undefined, axioms: TPaneAxioms | undefined): void {
		const frame = id === undefined || axioms === undefined ? undefined : frameOfNode(axioms, id);
		if (frame !== undefined) this.#line = frame;
		this.light(id === undefined ? [] : [id], axioms);
	}

	/** The refusal of the first read of a record's passages that was refused, whose remedy reads the passages again. */
	private passagesRefusalTpl(): TemplateResult | typeof nothing {
		const refused = refusalAmong(this.#passages.page?.values() ?? [], () => void this.#passages.refresh());
		return refused === undefined ? nothing : refusalTpl(refused);
	}

	/** The links from a frame to each passage that quotes the value it states, named by where the passage is and the step that
	 *  extracted it. A frame whose passages the pane hasn't read links to an empty list. */
	private passageLinks({ name, fact }: TFrame): TemplateResult[] {
		const cited = fact === undefined ? undefined : this.#passages.page?.get(factCurie(fact));
		if (fact === undefined || cited?.ok !== true) return [];
		const concerns = { link: pageConcern("graph-source-passage"), stale: pageConcern("graph-source-passage-stale") };
		return cited.value.filter(({ quote }) => quote.exact === fact.value).map((evidence) => html` ${passageTpl(evidence, `the value ${name} states`, concerns)}`);
	}

	/** Lights the lines of `axioms` that state `nodes`. */
	private light(nodes: string[], axioms: TPaneAxioms | undefined): void {
		this.#lit = new Set(axioms === undefined ? [] : linesOf(axioms, nodes));
		this.#moved = true;
		this.requestUpdate();
	}

	static styles = [
		shuBaseStyles,
		shuIconButtonStyles,
		css`
			:host { ${unsafeCSS(SHU_VIEWPORT_CSS)} background: var(--shu-bg); }
			${unsafeCSS(SHU_BOUNDED_PARTS_CSS)}
			.head { display: flex; align-items: center; flex-wrap: wrap; gap: var(--shu-space-3); padding: var(--shu-space-1) var(--shu-space-3); ${unsafeCSS(SHU_METADATA_CSS)} }
			.status { flex: 1 1 auto; }
			p { margin: 0; padding: var(--shu-space-2) var(--shu-space-3); color: var(--shu-fg-muted); }
			ol { margin: 0; padding: var(--shu-space-1) 0; list-style: none; outline-offset: -2px; }
			li { white-space: pre-wrap; padding: 0 var(--shu-space-3); cursor: pointer; }
			li:hover { background: var(--shu-bg-hover); }
			li.lit { background: var(--shu-accent-soft); }
			li[aria-selected="true"] { ${unsafeCSS(SHU_ACCENT_CSS)} }
			li + li { margin-top: var(--shu-space-1); }
			ol.calls { border-top: 1px solid var(--shu-border); }
			ol.calls ol { padding-left: var(--shu-space-4); }
		`,
	];

	override render(): TemplateResult {
		return loadTpl(this.#axioms, html`Reading the graph as ${sourceFormat(this.state.format).label}`, (axioms) => this.renderAxioms(axioms), {
			// U-DECISION: an empty source pane states its state and links the step that reads a view's axioms, in place of a sentence
			// that names the step as code.
			pending: () =>
				emptyState({
					message: NO_AXIOMS_SHOWN,
					next: html`${stepRef(StepMethodSchema.parse(RPC_METHOD.SHOW_AXIOMS))} shows a graph view's axioms here, as the view's ${SHU_SYMBOLS.axioms.glyph} control does. A step's why shows its proof here.`,
				}),
		});
	}

	private renderAxioms(axioms: TPaneAxioms): TemplateResult {
		const format = sourceFormat(this.state.format);
		const line = this.#line;
		const file = `graph.${format.extension}`;
		return html`<div class="head bounded-head">
				${axioms.graphView === undefined ? nothing : this.renderFormats(format.id)}
				<span>${summaryOf(axioms.summary)}</span>
				<span class="status">${this.#status.holds(
					statusOf(
						axioms.frames.find(({ name }) => name === line),
						this.#lit,
					),
				)}</span>
				${iconToggle({ symbol: SHU_SYMBOLS.download, title: `download the ${format.label} text as ${file}`, press: () => saveFile(axioms.text, file) })}
			</div>
			${this.#selection ? html`<p data-concern=${SHU_CONCERNS["graph-source-edge-declaration"]}>${this.renderEdgeDeclaration(this.#selection)}</p>` : nothing}
			${this.passagesRefusalTpl()}
			<ol class="bounded-body" data-concern=${SHU_CONCERNS["graph-source-lines"]} ${labelledAs(`${LOGIC_VIEW.name}: the axioms in ${format.label}`)} @keydown=${this.onKey} @click=${this.onPress} @focusin=${this.onFocus}>
				${axioms.frames.map(
					(frame) =>
						html`<li tabindex="-1" data-concern=${SHU_CONCERNS["graph-source-line"]} data-concern-key=${frame.name} data-name=${frame.name} ${controlState(ARIA_PARTS.current, frame.name === line)} class=${this.#lit.has(frame.name) ? "lit" : ""} title=${provenanceOf(frame)}>${lineTpl(frame)} ${termRef(frame)}${this.passageLinks(frame)}${this.renderEvaluation(frame)}</li>`,
				)}
			</ol>
			${this.renderCalls()}`;
	}

	/** The calls of the derivation the pane shows, each beneath the call that made it: its verdict, which opens its own derivation, and its
	 *  line, which links its step's record. */
	private renderCalls(): TemplateResult | typeof nothing {
		if (this.#calls.length === 0) return nothing;
		const callTpl = ({ path, line, verdict, error, made }: TCallTree): TemplateResult => {
			const record = { persistedAs: SEQ_PATH_LABEL, id: path };
			const state =
				verdict === undefined
					? html`<span class="status">${NO_CALL_VERDICT}</span>`
					: stateBadgeTpl({
							badge: { state: verdict, derivation: stepDerivation(path) },
							concern: pageConcern("graph-source-call-state", path),
							sentence: error ?? `${line} is ${verdict}`,
							about: record,
						});
			return html`<li data-concern=${SHU_CONCERNS["graph-source-call"]} data-concern-key=${path}>${state} ${recordRef(record, line)}${made.length === 0 ? nothing : html`<ol>${made.map(callTpl)}</ol>`}</li>`;
		};
		return html`<ol class="calls bounded-details" data-concern=${SHU_CONCERNS["graph-source-calls"]} ${labelledAs(CALLS_LABEL)}>${this.#calls.map(callTpl)}</ol>`;
	}

	private renderEdgeDeclaration({ predicate, declaredBy }: TGraphEdgeChosen): TemplateResult {
		const relation = relationOfPredicate(predicate, declaredBy);
		if (getPropertyDefinition(relation) === undefined) throw new Error(`the catalog doesn't declare a vocabulary term for ${declaredBy}.${predicate} (${relation})`);
		return html`Selected edge: ${relationRef(relation, pageConcern("graph-source-edge-relation"))} declared by ${domainRef(DomainKeySchema.parse(declaredBy), pageConcern("graph-source-edge-type"))}`;
	}

	/** A line's evaluate control where its frame carries a claim that actuality holds the steps to evaluate, and the claim's verdict
	 *  once the reader evaluated it. */
	private renderEvaluation(frame: TFrame): TemplateResult | typeof nothing {
		const claim = frameClaim(frame);
		if (claim === undefined || [claim.method, ...UNHELD_READINGS.map(({ method }) => method)].some((method) => findStep(method)?.callable !== true)) return nothing;
		const evaluation = this.#evaluations.get(frame.name);
		if (evaluation === undefined)
			return html` <button type="button" data-concern=${SHU_CONCERNS["graph-source-evaluate"]} title=${`${LOGIC_VIEW.evaluate} the claim of ${frame.name}`} @click=${() => this.evaluate(frame.name, claim)}>${LOGIC_VIEW.evaluate}</button>`;
		if (evaluation.running) this.#status.holds(EVALUATING);
		return html` ${loadTpl(evaluation, html`${EVALUATING}`, (evaluated) => this.evaluatedTpl(frame, claim, evaluated), { inLine: true })}`;
	}

	/** The verdict of the claim of `frame`, and why the claim didn't hold, where it didn't. */
	private evaluatedTpl(frame: TFrame, claim: TFrameClaim, { verdict, reason }: TEvaluated): TemplateResult {
		const badge = {
			badge: { state: verdict, derivation: this.derivationOf(frame, claim) },
			concern: pageConcern("graph-source-verdict"),
			about: frame.fact?.of ?? frame.assertedBy ?? null,
		};
		if (reason === undefined) return stateBadgeTpl({ ...badge, sentence: `the claim of ${frame.name} holds` });
		const open = this.state.openReasons.includes(frame.name);
		const onToggle = (next: boolean) => this.setState({ openReasons: listWith(this.state.openReasons, frame.name, next) });
		return html`${stateBadgeTpl({ ...badge, sentence: reason })}${disclosure("Why", html`${reason}`, open, { onToggle, concern: pageConcern("graph-source-reason") })}`;
	}

	// X-DECISION: an evaluation of a claim states its verdict without the record of its step, so a claim's badge opens the record that
	// asserted the frame, the derivation of the step the pane reads, or the claim's step in the step caller, the first that applies.
	/** The derivation of the verdict of the claim `claim` of `frame`. */
	private derivationOf(frame: TFrame, claim: TFrameClaim): TBadgeDerivation {
		if (frame.assertedBy !== undefined) return individualRemedy(frame.assertedBy);
		return this.#step === undefined ? { do: REMEDY.call, step: claim.method } : stepDerivation(this.#step);
	}

	/** Evaluates the claim of the frame `name` under the reader's authority through its own step, and where it doesn't hold, through
	 *  `not that` and then `unknown whether`, so the line shows its verdict and why. Where each of them refuses the claim, the line shows the claim's own refusal. */
	private evaluate(name: string, claim: TFrameClaim): void {
		const why = `the claim of ${name}`;
		const evaluation = new LoadController<TEvaluated>(this, async (signal) => {
			const held = await callStep(claim.method, claim.params, why, z.unknown(), signal);
			return held.ok ? { ok: true, value: { verdict: VERDICT.proved } } : await this.unheld(claim, why, held, signal);
		});
		this.#evaluations.set(name, evaluation);
		void evaluation.run();
	}

	/** The verdict of a claim that doesn't hold: the first reading that holds over it, with why the claim didn't hold, or the claim's
	 *  own refusal where each reading refuses it. */
	private async unheld(claim: TFrameClaim, why: string, refused: Extract<TCallOutcome<unknown>, { ok: false }>, signal: AbortSignal): Promise<TCallOutcome<TEvaluated>> {
		for (const { method, verdict } of UNHELD_READINGS) {
			const read = await callStep(method, { statements: claim }, why, RefusalSchema, signal);
			if (read.ok) return { ok: true, value: { verdict, reason: refusalReason(read.value) } };
		}
		return refused;
	}

	/** The formats a view's axioms read as, which a reader chooses between. */
	private renderFormats(chosen: TSourceFormat["id"]): TemplateResult {
		return html`<select ${labelledAs("source format")} @change=${(e: Event) => this.chooseFormat((e.target as HTMLSelectElement).value)}>
			${SOURCE_FORMATS.map(({ id, label }) => optionTpl(id, chosen, label))}
		</select>`;
	}

	/** The reader chose the format the axioms read as: the pane reads its view again in it. */
	private chooseFormat(id: string): void {
		this.setState({ format: sourceFormat(id).id });
		void this.#axioms.refresh();
	}

	/** Moves the reader to a line, or lets the line go. */
	private chooseLine(line: string | null): void {
		this.#line = line;
		this.#moved = true;
		this.requestUpdate();
	}

	/** A press on a line moves the reader to it, and a press on the reader's own line lets it go. A press on a link or a control
	 *  in a line follows the link or works the control. */
	private onPress = (e: Event): void => {
		const target = e.target as Element;
		if (target.closest("a, button, details") !== null) return;
		const name = target.closest("li")?.getAttribute("data-name");
		if (name) this.chooseLine(name === this.#line ? null : name);
	};

	/** Escape lets the reader's line go; where a line isn't chosen, it stays with the column strip, which closes the newest column. The
	 *  strip moves the reader through the lines. */
	private onKey = (e: KeyboardEvent): void => {
		if (e.key !== "Escape" || this.#line === null) return;
		e.preventDefault();
		this.chooseLine(null);
	};

	/** A line the keys reach is the reader's line. */
	private onFocus = (e: FocusEvent): void => {
		const name = e.target instanceof HTMLElement ? e.target.dataset.name : undefined;
		if (name !== undefined && name !== this.#line) this.chooseLine(name);
	};

	/** The lines, each a column item. */
	override items(): readonly HTMLElement[] {
		return [...this.renderRoot.querySelectorAll<HTMLElement>("li[data-name]")];
	}

	/** The reader's line, or the first lit line, stays in view as it changes. */
	protected override updated(changed: PropertyValues<this>): void {
		super.updated(changed);
		if (!this.#moved) return;
		this.#moved = false;
		const shown = this.renderRoot.querySelector(this.#line === null ? "li.lit" : 'li[aria-selected="true"]');
		if (shown !== null) revealInDocument(shown, { block: "nearest", inline: "nearest", behavior: "auto" });
	}
}

defineElement(SHU_TAG.GRAPH_SOURCE, ShuGraphSource);
