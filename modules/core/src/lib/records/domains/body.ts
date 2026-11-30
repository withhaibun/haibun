/** The start of a Body's id, a Body as a record names it, and a Body with the text of each of its forms. */
import * as z from "zod";
import { BODY_DIGEST, RepresentationSchema } from "../../domains/resources.js";

/** The start of every Body id. */
export const BODY_ID_PREFIX = "body-";

/** A form of a Body as a record names it: its media type, and its text where the read carries it. */
const LinkedFormSchema = RepresentationSchema.partial({ content: true });

/** A Body as a record names it: its id, the media type of its text, and the media type of each other form, each with its
 *  text where the read carries it. */
export const LinkedBodySchema = LinkedFormSchema.extend({
	id: z.string(),
	representations: z.array(LinkedFormSchema).optional(),
	/** The digest of the Body's forms, which a stored Body states and a step's products that carry their own text don't. */
	[BODY_DIGEST]: z.string().optional(),
}).loose();
export type TLinkedBody = z.infer<typeof LinkedBodySchema>;

/** A Body with the text of each of its forms: its text in the form preferred, and each other form as a representation. */
export const BodyTextSchema = RepresentationSchema.extend({ representations: z.array(RepresentationSchema).optional() });
export type TBodyText = z.infer<typeof BodyTextSchema>;
