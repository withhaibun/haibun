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

/** A domain's presentation: its preview, where it declares one, beside the component, the labels and the other fields a renderer reads. */
export const DomainUiSchema = z.object({ preview: DomainPreviewSchema.optional() }).catchall(z.unknown());
export type TDomainUi = z.infer<typeof DomainUiSchema>;
