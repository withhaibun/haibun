/** The language server's composition root: the editor's connection over the process's standard input and output, the workspaces on disk, the
 *  clock, and the store of the running instance at `instance` a link's completion searches, as this process's authority signs its calls. */
import type { TWorld } from "@haibun/core/lib/world.js";
import { getAuthority, requestSigner } from "@haibun/core/lib/domains/session-authority.js";
import { requestInCall } from "@haibun/core/lib/domains/capability-context.js";
import { linkVocabularyFor } from "@haibun/core/lib/domains.js";
import { stdioConnection } from "./adapters/connection.js";
import { systemClock } from "./adapters/clock.js";
import { diskWorkspaces } from "./adapters/workspaces.js";
import { instanceLinkTargets } from "./adapters/link-targets.js";
import { kirejiLines } from "./adapters/kireji-lines.js";
import type { TLspPorts } from "./ports.js";

export const lspPorts = (world: TWorld, instance: { base: string | undefined; remedy: string }): TLspPorts => ({
	connection: stdioConnection(),
	workspaces: diskWorkspaces,
	clock: systemClock,
	kirejiLines,
	searchLinkTargets: instanceLinkTargets(
		instance.base,
		instance.remedy,
		() => (getAuthority(world.runtime) === undefined ? undefined : requestSigner(world.runtime, requestInCall)),
		() => linkVocabularyFor(world.domains),
	),
});
