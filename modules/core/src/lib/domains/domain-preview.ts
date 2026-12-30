/**
 * A domain's presentation as a domain declares it under `ui`: the component that renders it, its labels, and its preview. A preview
 * is the read a form calls with a term of the domain as a reader writes it, which returns what the term names, such as the records a
 * class expression holds as its members. A form reads at most `PREVIEW_BOUND` items of it, through the `limited to` combinator.
 */
import * as z from "zod";
import { StepMethodSchema } from "../steps/domains/step-method.js";

/** The most items a form reads of a preview. */
export const PREVIEW_BOUND = 10;

/** The read a domain's preview calls: the method of a read step, and the parameter of that step that takes the term. */
export const DomainPreviewSchema = z.object({ method: StepMethodSchema, param: z.string().min(1) }).strict();
export type TDomainPreview = z.infer<typeof DomainPreviewSchema>;

/** The presentation of a view, which names the component a reader opens as a pane and states in one line what it inspects, which the
 *  views picker shows. */
type TViewUi = { component: string; inspects: string; slot?: never };
/** The presentation of a part, which names a component a page mounts in a slot of another view. */
type TPartUi = { component: string; slot: string };
/** A presentation without a component, which states only how a renderer labels the domain's products. */
type TLabelUi = { component?: never };

/** Whether `ui` names a view that doesn't state what it inspects: a component outside a slot without `inspects`. */
const viewUninspected = (ui: { component?: string; slot?: string; inspects?: string }): boolean => ui.component !== undefined && ui.slot === undefined && ui.inspects === undefined;

/**
 * A domain's presentation, in one of three forms: a view, which states what it inspects; a part, mounted in a slot of another view;
 * or a presentation without a component. Each states a preview where it declares one, beside the labels and the other fields a
 * renderer reads.
 */
/** The statement that a view has no ui.inspects line, which the views picker shows. */
export const UNINSPECTED_VIEW_SAID = "a view needs ui.inspects: one line that describes what it inspects, which the views picker shows";

export const DomainUiSchema = z
	.object({
		preview: DomainPreviewSchema.optional(),
		component: z.string().min(1).optional(),
		slot: z.string().min(1).optional(),
		inspects: z.string().min(1).optional(),
		/** The scene the type's records open in, by its name, such as one of `BUILT_IN_SCENE`. */
		scene: z.string().min(1).optional(),
		/** The parameters of the page's address that the view reads, by name. An address a step states for the view states these alone. */
		address: z.array(z.string().min(1)).optional(),
	})
	.catchall(z.unknown())
	.refine((ui) => !viewUninspected(ui), { message: UNINSPECTED_VIEW_SAID, path: ["inspects"] });
export type TDomainUi = z.infer<typeof DomainUiSchema> & (TViewUi | TPartUi | TLabelUi);
