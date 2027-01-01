/**
 * The addresses of other hosts that a `.env` file and its options that state hosts, READS_HOSTS and OPERATOR_HOSTS, state, which a persisted outcome leaves out beside the secrets of the settings (`settingSecrets`). A loopback address stays readable, so the record of a local failure
 * preserves its cause.
 */
import { BASE_PREFIX, OPERATOR_HOSTS, READS_HOSTS } from "@haibun/core/lib/domains/protocol.js";
import { addressesNamed, LOOPBACK_HOSTS, namesHost, readHost } from "@haibun/core/lib/domains/read-hosts.js";
import { obscuredText } from "@haibun/core/lib/steps/derivations/obscured.js";

const REDACTED_SCHEMES: ReadonlySet<string> = new Set(["http:", "https:", "ws:", "wss:", "postgres:", "postgresql:"]);
const ADDRESS_PREFIX = /^[a-z][a-z0-9+.-]*:\/\//i;

/** Returns each non-loopback address held in `entries`, with its origin and its host name, and each host its READS_HOSTS and its OPERATOR_HOSTS state, as `readHost` reads it. A wildcard is
 *  left out as the name its hosts end with. A range is returned as its entry too, by which `outcomeWithout` finds the addresses within it. */
export function dotenvAddresses(entries: Readonly<Record<string, string | undefined>>): string[] {
	const hosts = [READS_HOSTS, OPERATOR_HOSTS]
		.flatMap((option) => (entries[`${BASE_PREFIX}${option}`] ?? "").split(","))
		.map((entry) => entry.trim().replace(/:\d+$/, ""))
		.flatMap((entry) => [readHost(entry.replace(/^\*\./, "")), ...(entry.includes("/") ? [entry] : [])]);
	const found = new Set<string>(hosts.filter((host) => host !== "" && !namesHost(LOOPBACK_HOSTS, host)));
	for (const raw of Object.values(entries)) {
		if (raw === undefined) continue;
		for (const token of raw.trim().split(/[\s,]+/)) {
			if (!ADDRESS_PREFIX.test(token)) continue;
			let parsed: URL;
			try {
				parsed = new URL(token);
			} catch {
				continue;
			}
			if (!REDACTED_SCHEMES.has(parsed.protocol) || parsed.hostname === "") continue;
			if (namesHost(LOOPBACK_HOSTS, parsed.hostname)) continue;
			found.add(token);
			found.add(parsed.origin);
			found.add(readHost(parsed.hostname));
		}
	}
	return [...found];
}

/** Returns `text`, which an outcome persists, with each of `secrets` and of `addresses` obscured, and each address within a range that `addresses` state. */
export const outcomeWithout = (secrets: readonly string[], addresses: readonly string[], text: string): string =>
	obscuredText(text, [...new Set([...secrets, ...addresses, ...addressesNamed(addresses, text)])]);
