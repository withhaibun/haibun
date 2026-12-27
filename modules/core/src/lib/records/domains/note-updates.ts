/** The files of the updates of the notes, which each stepper that declares the type names in its concerns. */
import { siblingModule } from "../../workers/domains/worker-task.js";

export const NOTE_UPDATES: readonly string[] = [siblingModule(import.meta.url, "../updates/note-conversation").href];
