/**
 * Secret values and non-loopback deployment addresses stated by a run's `.env` file, which are obscured before persisted outcomes or
 * diagnostics write them. Loopback addresses stay readable so local test failures preserve their cause.
 */
import { isSecretName } from "@haibun/core/lib/steps/domains/secrets.js";

const SECRET_ENV_NAME = /(_pass$|^pass$|token|key)/i;
const REDACTED_SCHEMES: ReadonlySet<string> = new Set(["http:", "https:", "ws:", "wss:", "postgres:", "postgresql:"]);
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const ADDRESS_PREFIX = /^[a-z][a-z0-9+.-]*:\/\//i;

/** Returns each secret credential and non-loopback address (token, origin, and hostname) held in `entries`. */
export function dotenvRedactions(entries: Readonly<Record<string, string | undefined>>): string[] {
	const found = new Set<string>();
	for (const [name, raw] of Object.entries(entries)) {
		if (raw === undefined) continue;
		const trimmed = raw.trim();
		if (trimmed === "") continue;
		if (isSecretName(name) || SECRET_ENV_NAME.test(name)) found.add(trimmed);
		for (const token of trimmed.split(/[\s,]+/)) {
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
