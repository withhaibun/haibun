/**
 * The hosts a config names as the ones its features read, in one grammar: the entry form of Node's scoped `--allow-net`
 * (nodejs/node#67115). A config's `readsHosts` entries, the value of the flag a run's grant carries where Node scopes it, and the
 * host check of the one egress gate all read this grammar, so a host is stated once and read the same way in all three.
 *
 * An entry is a host name, an IPv4 address, a bracketed IPv6 address, a CIDR range or a `*.` wildcard, each with an optional
 * `:port`. A wildcard holds at any depth below its apex but not at the apex itself (RFC 4592); a port an entry doesn't state is any
 * port; a name is case-insensitive and its trailing dot means nothing (RFC 1035, RFC 4343); an IPv4-mapped IPv6 address is its IPv4.
 */

/** Whether the Node that runs this code narrows `--allow-net` by the entries its value names. Node v26.13.1 doesn't: node(1) and
 *  `node --help` state the flag as a boolean with no value grammar, and its `=value` form is accepted and read as nothing, so
 *  `--allow-net=example.com` holds every host. `permission.integration.test.ts` measures the flag on the Node that runs the suite and fails
 *  where this constant states otherwise, so the day Node scopes the grant the constant flips and the config's entries ride the flag.
 *  The egress gate reads the config's entries itself whatever this constant states, since Node's grant is a second limit that reaches a
 *  process under --permission alone, and so is never a widening of that check. */
export const NET_NARROWS_BY_HOST: boolean = false;

/** The name of this machine's loopback, and the names below it, each of which is this machine's loopback too (RFC 6761, §6.3). */
export const LOCALHOST = "localhost";
const LOCALHOST_NAMES = `*.${LOCALHOST}`;

/** The addresses of this machine alone: where a run reaches the instance it started, the store it keeps and the browser it drives. The
 *  rule the config states is about another host, so the egress gate admits these whatever the config names, and where Node scopes the
 *  grant these ride the flag, so the grant and the check state one list. */
export const LOOPBACK_HOSTS: readonly string[] = ["127.0.0.0/8", "[::1]", LOCALHOST, LOCALHOST_NAMES];

/** A label of a host name: letters, digits and inner hyphens, to 63 characters (RFC 1035). */
const LABEL = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?";
/** A host name, with the trailing dot a resolver appends to an absolute name read as the name itself. */
const NAME = `${LABEL}(?:\\.${LABEL})*\\.?`;
const OCTET = "(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])";
const IPV4 = `(?:${OCTET}\\.){3}${OCTET}`;
const H16 = "[0-9A-Fa-f]{1,4}";
/** A group of an IPv6 address, the last of which may be an embedded IPv4 address. */
const V6_GROUP = `(?:${H16}|${IPV4})`;
/** An IPv6 address, whole or compressed: RFC 4291's alternatives, each holding at most one `::`, which stands for the groups neither
 *  side states. The pattern is the shape; `readAddress` counts the groups and refuses what doesn't fill eight. */
const IPV6 = `(?:${[
	`(?:${H16}:){7}${V6_GROUP}`,
	`(?:${H16}:){1,7}:`,
	...Array.from({ length: 6 }, (_, stated) => `(?:${H16}:){1,${6 - stated}}(?::${V6_GROUP}){1,${stated + 1}}`),
	`:(?::${V6_GROUP}){1,7}`,
	"::",
].join("|")})`;
/** The port an entry may state beside its host, which is every port where the entry states none. */
const PORT = "(?::(?:[1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5]))?";

/** One `readsHosts` entry, as the config states it: the schema of the config holds an entry to this pattern, and the egress gate reads
 *  an entry that doesn't parse as one that names nothing. */
export const READ_HOST_ENTRY = new RegExp(
	`^(?:\\*\\.(?<wildcard>${NAME})|\\[(?<v6net>${IPV6}/(?:12[0-8]|1[01][0-9]|[1-9]?[0-9])\\])|\\[(?<v6>${IPV6})\\]|(?<v4net>${IPV4}/(?:3[0-2]|[12]?[0-9]))|(?<v4>${IPV4})|(?<name>${NAME}))(?<port>${PORT})?$`,
);
/** What a config states in `readsHosts`, in the words its refusal states too. */
export const READ_HOST_GRAMMAR = "a host is named by its name, its IPv4 address, a bracketed IPv6 address, a CIDR range or a *. wildcard, each with an optional :port";

/** One entry of a config's `readsHosts`, as the matcher reads it: the hosts it holds and the port it holds them at. */
export type THostEntry = { port?: number } & (
	| { kind: "host"; host: string }
	| { kind: "wildcard"; apex: string }
	/** An address range: a lone address is one with every bit of its family in the prefix. */
	| { kind: "network"; address: bigint; width: number; bits: number }
);

/** An IPv6 address with its zone, which follows a percent sign (RFC 4007). A name may hold a percent sign too, and isn't the name before it. */
const ZONED = /^([^%]*:[^%]*)%.*$/;
/** A host as the matcher reads it: lower case, without its brackets, an IPv6 address's zone, its trailing dot, and an IPv4-mapped IPv6 address
 *  as the IPv4 address it is. */
export const readHost = (host: string): string => {
	const bare = host
		.replace(/^\[|\]$/g, "")
		.replace(ZONED, "$1")
		.trim()
		.toLowerCase()
		.replace(/\.$/, "");
	const mapped = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(bare);
	return mapped?.[1] ?? bare;
};

/** Four dotted groups, which an IPv6 address may also hold at its end as its last two groups. */
const QUAD = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** The address `stated` as a number and the width of its family, or undefined where it is neither an IPv4 nor an IPv6 address. */
function readAddress(stated: string): { address: bigint; width: number } | undefined {
	const host = readHost(stated);
	const quad = QUAD.exec(host);
	if (quad !== null) {
		const octets = quad.slice(1).map(Number);
		if (octets.some((octet) => octet > 255)) return undefined;
		return { address: octets.reduce((each, octet) => (each << 8n) | BigInt(octet), 0n), width: 32 };
	}
	// An IPv6 address holds hex digits, colons and at most one dotted quad; a name holds more than these and is no address.
	if (!/^[0-9A-Fa-f:.]+$/.test(host)) return undefined;
	const halves = host.split("::");
	if (halves.length > 2) return undefined;
	const [head = "", tail = ""] = halves;
	const statedHead = readGroups(head);
	const statedTail = readGroups(tail);
	if (statedHead === undefined || statedTail === undefined) return undefined;
	const whole = [...statedHead, ...statedTail];
	// Where the address states no `::`, it states all eight groups; where it does, `::` stands for at least one group of zeros.
	const zeros = halves.length === 1 ? (whole.length === 8 ? 0 : -1) : 8 - whole.length;
	if (zeros < 0) return undefined;
	const groups = [...statedHead, ...Array<bigint>(zeros).fill(0n), ...statedTail];
	return { address: groups.reduce((each, group) => (each << 16n) | group, 0n), width: 128 };
}

/** The groups one side of an IPv6 address's `::` states, with an embedded IPv4 address as its two groups, or undefined where the side
 *  isn't groups of hex digits. */
function readGroups(side: string): bigint[] | undefined {
	if (side === "") return [];
	const groups: bigint[] = [];
	for (const piece of side.split(":")) {
		if (QUAD.test(piece)) {
			const four = readAddress(piece);
			if (four === undefined) return undefined;
			groups.push(four.address >> 16n, four.address & 0xffffn);
			continue;
		}
		if (!/^[0-9A-Fa-f]{1,4}$/.test(piece)) return undefined;
		groups.push(BigInt(`0x${piece}`));
	}
	return groups;
}

/** The entry `stated` as the matcher reads it, or undefined where it isn't one of the grammar's entries. */
export function readHostEntry(stated: string): THostEntry | undefined {
	const parts = READ_HOST_ENTRY.exec(stated.trim());
	if (parts?.groups === undefined) return undefined;
	const { wildcard, v6net, v6, v4net, v4, name, port } = parts.groups as Record<string, string | undefined>;
	// Four groups of digits that don't make an address aren't a host name either: the grammar reads them as an address, and a name
	// that reads as a mistyped address holds no host at all.
	if (name !== undefined && /^\d{1,3}(?:\.\d{1,3}){3}$/.test(name)) return undefined;
	const withPort = <T extends THostEntry>(entry: T): T => (port === undefined ? entry : { ...entry, port: Number(port.slice(1)) });
	if (wildcard !== undefined) return withPort({ kind: "wildcard", apex: readHost(wildcard) });
	if (name !== undefined) return withPort({ kind: "host", host: readHost(name) });
	const range = v6net ?? v4net;
	const only = v6 ?? v4;
	if (range === undefined && only === undefined) return undefined;
	const [address = "", prefix] = (range ?? only ?? "").replace(/^\[|\]$/g, "").split("/");
	const read = readAddress(address);
	if (read === undefined) return undefined;
	// An address stated alone is one address: every bit of its family is in the prefix.
	return withPort({ kind: "network", address: read.address, width: read.width, bits: prefix === undefined ? read.width : Number(prefix) });
}

/** Whether `address` is one of the range `entry` holds. */
function inRange(stated: string, entry: { address: bigint; width: number; bits: number }): boolean {
	const read = readAddress(stated);
	if (read === undefined || read.width !== entry.width) return false;
	const beyond = BigInt(entry.width - entry.bits);
	return read.address >> beyond === entry.address >> beyond;
}

/** Whether the entries a config names hold `host`, reached at `port` where one is stated. A name entry holds a name and an address
 *  entry an address, since a host's name and the addresses it resolves to are separate entries of the grammar (nodejs/node#67115);
 *  the egress gate ties a name to the addresses its own lookup resolved. An entry the matcher can't read holds nothing. */
export function namesHost(entries: readonly string[], host: string, port?: number): boolean {
	const named = readHost(host);
	return entries.some((stated) => {
		const entry = readHostEntry(stated);
		// A lookup states no port, so its name is held by an entry that states one, whose port the connect then checks.
		if (entry === undefined || (port !== undefined && entry.port !== undefined && entry.port !== port)) return false;
		switch (entry.kind) {
			case "host":
				return entry.host === named;
			case "wildcard":
				return named.endsWith(`.${entry.apex}`) && named.length > entry.apex.length + 1;
			case "network":
				return inRange(named, entry);
		}
	});
}

/** An IP address within a text, apart from the digits and the letters around it. An IPv4 address may stand between a label's colon and a port's. */
const ADDRESS_IN_TEXT = new RegExp(`(?<![0-9A-Za-z:.])${IPV6}(?![0-9A-Za-z:])|(?<![0-9A-Za-z.])${IPV4}(?![0-9A-Za-z]|\\.[0-9])`, "g");
/** Returns each IP address of another host that `text` states and that `entries` name, such as an address within a range, once each. */
export const addressesNamed = (entries: readonly string[], text: string): string[] =>
	[...new Set(text.match(ADDRESS_IN_TEXT))].filter((address) => namesHost(entries, address) && !namesHost(LOOPBACK_HOSTS, address));

/** The name a lookup of `host` asks the resolver for: `localhost` for a name below it, and otherwise the name itself. */
// C-DECISION: RFC 6761 (§6.3) has a name resolution API return the loopback address for each name below `localhost` without a query. The C library that Node looks a name up through leaves
// that to the host's configuration, so an instance reached at such a name works on every host only where the lookup itself states the rule.
export const lookedUpAs = (host: string): string => (namesHost([LOCALHOST_NAMES], host) ? LOCALHOST : host);
