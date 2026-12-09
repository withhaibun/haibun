/** The page's custom element registry, and the load of a component's script. */
import type { TElements } from "../ports.js";
import { viewScriptAt } from "../domains/view-script.js";
import { scriptLoaded } from "./loaded-on-first-use.js";

/** Returns the elements `registry` defines. */
export function browserElements(registry: CustomElementRegistry): TElements {
	return {
		define: (tag, element) => {
			if (!registry.get(tag)) registry.define(tag, element);
		},
		isDefined: (tag) => registry.get(tag) !== undefined,
		load: async (tag, script) => {
			await scriptLoaded(viewScriptAt(script, location.href));
			if (!registry.get(tag)) throw new Error(`${script} loaded, and it didn't define <${tag}>. The script defines its element with customElements.define("${tag}", …)`);
		},
	};
}
