/** A feature's end: its video recorded as an artifact, then its downloads removed and its context closed. */
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import type { TResolvedFeature } from "@haibun/core/lib/astepper.js";
import { artifactPathOf } from "@haibun/core/lib/domains/capture-locator.js";
import { featureAsData } from "@haibun/core/lib/domains/features.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { VideoArtifact } from "@haibun/core/lib/domains/protocol.js";
import type { AStorage } from "@haibun/domain-storage/domains/storage.js";
import type { TFiles } from "../ports.js";
import type { BrowserSession } from "./browser-session.js";

/** Writes the feature as it resolved, as a JSON artifact of the feature's position. */
export async function writeFeatureArtifact(storage: AStorage, index: number, feature: TResolvedFeature): Promise<void> {
	await storage.saveArtifact(`feature-${index}.json`, JSON.stringify([featureAsData(feature)], null, 2), "json");
}

/** Records the video of the feature's page as an artifact, where the feature opened a page. The browser completes the file as the page closes. */
export async function recordVideo(session: BrowserSession, world: TWorld): Promise<void> {
	if (session.pages === undefined) return;
	const video = (await session.page()).video();
	if (!video) throw new Error("this feature captures video, but this page has no video recording");
	const path = artifactPathOf(world.options, await video.path());
	const { featureNum } = world.tag;
	const artifact = VideoArtifact.parse({
		id: `feat-${featureNum}.video`,
		timestamp: Date.now(),
		kind: "artifact",
		artifactType: "video",
		path,
		mimetype: MEDIA_TYPE.webm,
		isTimeLined: true,
	});
	world.eventLogger.artifact(artifact);
}

/** Ends the feature's browsing: removes its downloads and closes the context, leaving the browser for the next feature. */
export async function endBrowsing(session: BrowserSession, world: TWorld, files: TFiles): Promise<void> {
	for (const file of session.downloaded) {
		world.eventLogger.debug(`removing ${JSON.stringify(file)}`);
		files.remove(file);
	}
	session.downloaded = [];
	if (session.pages !== undefined) await session.close();
}
