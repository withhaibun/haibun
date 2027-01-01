/** What a call that a page may not make needs, in words, as the Unification view states it of a goal and of an outcome that steps lead to. */
import { LACK, type TLack } from "@haibun/core/lib/domains/lacks.js";

/** Returns the names joined as a sentence lists them. */
export const listed = (names: readonly string[]): string => (names.length < 2 ? names.join() : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
/** What a call's access needs: the permissions its caller lacks, and a granted change request where a quorum decides the call. */
export function accessNeeded(lacks: readonly TLack[]): string {
	const actions = lacks.flatMap((lack) => (lack.kind === LACK.action ? [lack.action] : []));
	const attested = lacks.some(({ kind }) => kind === LACK.attestations);
	return `needs ${listed([...(actions.length === 0 ? [] : [`the permission ${listed(actions)}`]), ...(attested ? ["a change request that is granted"] : [])])}`;
}
