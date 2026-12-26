/**
 * The addresses of other hosts that a `.env` file states, which a persisted outcome leaves out beside the secrets of the settings (`settingSecrets`). A loopback address stays readable, so the record of a local failure
 * preserves its cause.
 */
const REDACTED_SCHEMES: ReadonlySet<string> = new Set(["http:", "https:", "ws:", "wss:", "postgres:", "postgresql:"]);
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const ADDRESS_PREFIX = /^[a-z][a-z0-9+.-]*:\/\//i;

/** Returns each non-loopback address held in `entries`, with its origin and its host name. */
export function dotenvAddresses(entries: Readonly<Record<string, string | undefined>>): string[] {
	const found = new Set<string>();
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
			if (LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) continue;
			found.add(token);
			found.add(parsed.origin);
			found.add(parsed.hostname);
		}
	}
	return [...found];
}
