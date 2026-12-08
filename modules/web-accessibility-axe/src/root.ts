/** The accessibility check's composition root: axe run in the browser's page. */
import type { TClock } from "@haibun/core/lib/actuality/ports.js";
import { axeBrowser } from "./adapters/axe.js";
import type { TAxe, TEarlPorts } from "./ports.js";

/** The ports of a check that writes its assertions to `store`, dated by `clock`. */
export const axePorts = (store: TEarlPorts["store"], clock: TClock): TEarlPorts & { axe: TAxe } => ({ store, clock, axe: axeBrowser });
