/** The files of the updates of the notes, which each stepper that declares the type names in its concerns. */
import { siblingModule } from "../../workers/domains/worker-task.js";

export const NOTE_UPDATES: readonly string[] = ["note-conversation", "note-name", "note-derivation"].map((update) => siblingModule(import.meta.url, `../updates/${update}`).href);
