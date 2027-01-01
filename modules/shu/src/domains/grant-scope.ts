/** What a grant to an agent is for, as a reader chooses it when they allow a step: the words that state each choice, and how long it lasts where it ends by time. */
const MINUTE_MS = 60_000;

/** Each scope of a grant in the order it is offered, the narrowest that outlasts a turn first. */
export const GRANT_SCOPES = {
	conversation: { said: "in this conversation" },
	turn: { said: "in this turn" },
	quarterHour: { said: "in any conversation, for 15 minutes", lastsMs: 15 * MINUTE_MS },
	hour: { said: "in any conversation, for 1 hour", lastsMs: 60 * MINUTE_MS },
	day: { said: "in any conversation, for 24 hours", lastsMs: 24 * 60 * MINUTE_MS },
	standing: { said: "in any conversation, until withdrawn" },
} as const satisfies Record<string, { said: string; lastsMs?: number }>;
export type TGrantScopeName = keyof typeof GRANT_SCOPES;
export const GRANT_SCOPE_NAMES = Object.keys(GRANT_SCOPES) as readonly TGrantScopeName[];

/** How long a grant of the scope `name` lasts, or undefined where it ends with what the page was given. */
export const grantLasts = (name: TGrantScopeName): number | undefined => {
	const scope = GRANT_SCOPES[name];
	return "lastsMs" in scope ? scope.lastsMs : undefined;
};

/** The scopes offered now: this turn only while it runs, and no period that outlasts what the page was given, which ends at `endsAt`. */
export const scopesOffered = ({ running, endsAt, now }: { running: boolean; endsAt: number; now: number }): TGrantScopeName[] =>
	GRANT_SCOPE_NAMES.filter((name) => (name === "turn" ? running : now + (grantLasts(name) ?? 0) <= endsAt));
