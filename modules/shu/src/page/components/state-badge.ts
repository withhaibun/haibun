/**
 * A state badge as a view shows it: the badge's mark and its state's word on a control that opens the badge's derivation, and the
 * Discuss control that opens the ask about the badge's record and its derivation. The mark is hidden from assistive technology, which
 * reads the control's label, the state and the sentence that states why, so colour and a symbol aren't the only signal of a state.
 * A badge inside a turn of a conversation discusses as a reply to that turn, which starts a branch there. A badge whose state rests on
 * an assertion, as a held correction's does, states the assertion to its discussion, which offers the hypothesis of its other outcome.
 */
import { html, nothing, type TemplateResult } from "lit";
import { REQUIREMENT_DERIVATION, STEP_DERIVATION, type TBadgeDerivation, type TBadgeState, type TStateBadge } from "@haibun/core/lib/domains/state-badge.js";
import { openDeclaration } from "../controllers/file-controller.js";
import { chooseRemedyCall } from "../controllers/step-choice.js";
import { OPEN_DECLARATION, REMEDY } from "@haibun/core/lib/rpc-wire.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { SHU_CONCERNS, type TPageConcern } from "../../domains/concern-targets.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { decorative, labelledAs } from "./accessible-attributes.js";
import { openRequirementDerivation, openStepDerivation } from "./why.js";
import { openRef } from "./ref-navigation.js";
import { offersAsk } from "../controllers/registry-controller.js";
import { refOf } from "../derivations/markdown.js";
import { correctionBadge, discussionOf, modelDerivedBadge, stalenessBadge } from "../derivations/state-badge.js";
import type { TCorrectionRead, TModelDerivation, TStaleness } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import type { TBadgeAssertion } from "../../domains/schemas.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

/** A badge a view shows: the badge, its page target, the sentence that states why it holds its state, the record it is about, null
 *  where it is about a statement alone, and the assertion its state rests on, where it rests on one. */
export type TBadgeShown = {
	readonly badge: TStateBadge;
	readonly concern: TPageConcern;
	readonly sentence: string;
	readonly about: TIndividualAddress | null;
	readonly assertion?: TBadgeAssertion;
};

/** An element that shows a turn of a conversation: a message, which states its turn by its question's record. */
type TTurnShown = Element & { readonly turn?: string };

/** Opens `derivation` from the control `e` pressed: a step's or a requirement's derivation in the axioms pane, a reference's pane, a declaration's source,
 *  or the step caller of the step a reader calls next. */
function openDerivation(e: Event, derivation: TBadgeDerivation): void {
	if (derivation.do === STEP_DERIVATION) return openStepDerivation(e, derivation.step);
	if (derivation.do === REQUIREMENT_DERIVATION) return openRequirementDerivation(e, derivation.requirement);
	if (derivation.do === OPEN_DECLARATION) return openDeclaration(e, derivation.source);
	if (derivation.do === REMEDY.call) return chooseRemedyCall(e.target ?? document, derivation);
	const ref = refOf(derivation.ref.kind, derivation.ref.target);
	if (ref === undefined) throw new Error(`a badge can't open its reference: the target it was given isn't a valid target for a reference of the kind ${derivation.ref.kind}`);
	openRef(e, ref);
}

/** The turn of the message whose element holds the control `e` pressed, or undefined where the control isn't inside a turn. */
const turnAround = (e: Event): string | undefined =>
	e.composedPath().find((target): target is TTurnShown => target instanceof Element && target.localName === SHU_TAG.CHAT_MESSAGE)?.turn;

/** The page target of a badge's Discuss control: the badge's target and its key. */
const discussKey = ({ concern, key }: TPageConcern): string => (key === undefined ? concern : `${concern}/${key}`);

/** What a badge states as text, which its tooltip shows and a copy of it takes: its mark, its state and why it holds it, such as
 *  `⊠ refuted: the feature's run failed`. */
export const badgeSaid = (state: TBadgeState, sentence: string): string => `${SYMBOLS[state].glyph} ${state}: ${sentence}`;

/** The badge `shown` describes, with the control `beside` it: a control that states the state and opens its derivation, as a chip or, where `look` is the text's, as its mark and word alone. */
function badgeTpl({ badge: { state, derivation }, concern, sentence }: TBadgeShown, beside: TemplateResult | typeof nothing, look: "badge" | "text" = "badge"): TemplateResult {
	const said = badgeSaid(state, sentence);
	// A row, a card or a line that holds a badge selects on a press, so a press on the badge's controls stops at them.
	const open = (e: Event) => {
		e.stopPropagation();
		openDerivation(e, derivation);
	};
	return html`<span class="state-badge badge-${state}"
		><button type="button" class=${look} data-state=${state} data-concern=${concern.concern} data-concern-key=${concern.key ?? nothing} data-copy=${said} title=${said} ${labelledAs(`${state}: ${sentence}`)} @click=${open}
			><span ${decorative()}>${SYMBOLS[state].glyph}</span> ${state}</button
		>${beside}</span
	>`;
}

/** Returns the badge of an entry in a list, whose mark and word stand without a chip, since each row has one, and which leaves the Discuss control to the entry's own view, so the list doesn't repeat it on each entry. */
export const listedBadgeTpl = (shown: TBadgeShown): TemplateResult => badgeTpl(shown, nothing, "text");

/** Returns the badge `shown` describes, with its Discuss control where actuality offers the step that sends a turn. */
export function stateBadgeTpl(shown: TBadgeShown): TemplateResult {
	if (!offersAsk()) return badgeTpl(shown, nothing);
	const { badge, concern, sentence, about, assertion } = shown;
	const discuss = (e: Event) => {
		e.stopPropagation();
		document.dispatchEvent(new CustomEvent(SHU_EVENT.DISCUSS, { detail: discussionOf(about, badge.derivation, turnAround(e), assertion) }));
	};
	return badgeTpl(
		shown,
		html` <button type="button" class="badge-discuss" data-concern=${SHU_CONCERNS["state-badge-discuss"]} data-concern-key=${discussKey(concern)} ${labelledAs(`Discuss ${badge.state}: ${sentence}`)} @click=${discuss}
			>Discuss</button
		>`,
	);
}

/** The badge of `record`'s staleness `staleness` under `concern`, or nothing where the record reads as current. */
export function stalenessBadgeTpl(staleness: TStaleness, record: TIndividualAddress, concern: TPageConcern, of?: string): TemplateResult | typeof nothing {
	const shown = stalenessBadge(staleness, record, of);
	return shown === undefined ? nothing : html` ${stateBadgeTpl({ ...shown, concern, about: record })}`;
}

/** The refuted badge of `record`'s held correction `corrected` under `concern`, or nothing where no correction holds or the read didn't
 *  read one. */
export function correctionBadgeTpl(corrected: TCorrectionRead, record: TIndividualAddress, concern: TPageConcern): TemplateResult | typeof nothing {
	const shown = correctionBadge(corrected);
	return shown === undefined ? nothing : html` ${stateBadgeTpl({ ...shown, concern, about: record })}`;
}

/** The badge that states whether a model took part in `record`, as its read `derivation` states it, under `concern`, or nothing where none did. */
export function modelDerivedBadgeTpl(derivation: TModelDerivation, record: TIndividualAddress, concern: TPageConcern): TemplateResult | typeof nothing {
	const shown = modelDerivedBadge(derivation, record);
	return shown === undefined ? nothing : html` ${stateBadgeTpl({ ...shown, concern, about: record })}`;
}
