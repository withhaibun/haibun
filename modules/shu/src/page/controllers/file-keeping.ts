/** Keeps a file a person adds in the page, chosen or dropped, through the step that keeps one. */
import { FILE_PARAM } from "@haibun/core/lib/conversation/domains/conversation-names.js";
import { IndividualAddressSchema, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { readAsDataUrl } from "../browser/controllers/file-controller.js";
import { acts } from "../domains/links.js";
import { conduit } from "./conduit-controller.js";

/** Calls the step `method` to keep `file`, and returns the address of the record it is kept as. */
export async function keepFileBy(method: string, file: File): Promise<TIndividualAddress> {
	const params = { [FILE_PARAM.file]: await readAsDataUrl(file), [FILE_PARAM.name]: file.name };
	return await conduit().follow(acts(method, params), "keep a file the reader added", IndividualAddressSchema);
}
