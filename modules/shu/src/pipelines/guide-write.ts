/** Writes the guide's record, so a person opens it in a pane, annotates it and discusses it as any other record. */
import { AccessQuery } from "@haibun/core/lib/domains/access-levels.js";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { recordTime } from "@haibun/core/lib/actuality/domains/record-time.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { NODE_KEY } from "@haibun/core/lib/records/domains/unit.js";
import { recordOf } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { guideText } from "../derivations/guide-text.js";
import { SHU_TAG } from "../domains/elements.js";
import { GUIDE_ID, GUIDE_LABEL, GUIDE_LEVEL } from "../domains/guide-record.js";
import { GUIDE_TITLE } from "../domains/guide.js";
import { hashWithColumns } from "../page/derivations/address.js";

/** Writes the guide to the store of `world` where the store doesn't hold it as this build states it. `signsIn` is whether the instance has a sign-in page. A pane shows the guide beside the access panel,
 *  which holds the link to sign in and the browser's key, so the guide's deeds lead there. */
export async function writeGuide(world: TWorld, signsIn: boolean): Promise<void> {
	const store = world.shared.getStore();
	const panel = hashWithColumns([SHU_TAG.PERMISSIONS]);
	const [name, body] = [GUIDE_TITLE, guideText({ ...(signsIn ? { signIn: panel } : {}), askForAccess: panel })];
	const held = await recordOf(store, GUIDE_LABEL, GUIDE_ID, AccessQuery.all);
	if (held?.name === name && held.body === body) return;
	await store.merge({
		[NODE_KEY.type]: GUIDE_LABEL,
		id: GUIDE_ID,
		name,
		body,
		[LinkRelations.GENERATED_AT_TIME.rel]: recordTime(world),
		[LinkRelations.ACCESS_LEVEL.rel]: GUIDE_LEVEL,
	});
}
