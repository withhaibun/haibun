/** The workspaces on disk, as core's workspace discovery reads them. */
import nodeFS from "fs";
import { dirname, relative, sep } from "path";
import { countFeatures, findHaibunWorkspace, loadBackgroundsFromPath } from "@haibun/core/lib/adapters/workspace-discovery.js";
import { checkoutOf } from "@haibun/core/lib/adapters/source-files.js";
import type { TWorkspaces } from "../ports.js";

export const diskWorkspaces: TWorkspaces = {
	find: (path) => findHaibunWorkspace(path, nodeFS) ?? undefined,
	backgrounds: (backgroundsPath) => loadBackgroundsFromPath(backgroundsPath, nodeFS),
	countFeatures: (base) => countFeatures(base, nodeFS),
	pathInCheckout: (file) => {
		const top = checkoutOf(dirname(file));
		return top === undefined ? undefined : relative(top, file).split(sep).join("/");
	},
};
