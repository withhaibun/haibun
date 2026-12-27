/** The file of the update of the saved declarations, which each stepper that declares their type names in its concerns. */
import { siblingModule } from "../../workers/domains/worker-task.js";

export const SAVED_DECLARATION_UPDATES: readonly string[] = [siblingModule(import.meta.url, "../updates/saved-lines").href];
