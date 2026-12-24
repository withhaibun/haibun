/** A screenshot of the page, saved into actuality's storage as an image artifact of the step it shows. */
import type { TImageReference } from "@haibun/core/lib/domains/media-object.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { artifactAddress } from "@haibun/core/lib/domains/run-artifact.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import type { TStepResult } from "@haibun/core/lib/domains/protocol.js";
import type { AStorage } from "@haibun/domain-storage/domains/storage.js";
import { saveStepArtifact } from "@haibun/domain-storage/pipelines/step-artifact.js";
import type { BrowserSession } from "./browser-session.js";

/** The media type of a saved screenshot. */
const SCREENSHOT_FORMAT = MEDIA_TYPE.png;

/** Screenshots the page, as the step whose position names the artifact, into actuality's storage, and returns the address actuality serves it at, logging where it was saved. */
export async function captureScreenshot(session: BrowserSession, world: TWorld, storage: AStorage, event: string, step: Pick<TStepResult, "seqPath">): Promise<TImageReference> {
	const filename = `event-${step.seqPath.join(".")}.png`;
	const buffer = await session.withPage((page) => page.screenshot());
	const { path } = await saveStepArtifact(world, storage, step.seqPath, { artifactType: "image", filename, contents: buffer, mimetype: SCREENSHOT_FORMAT });
	const contentUrl = artifactAddress(path);
	world.eventLogger.debug(`${event} screenshot at ${contentUrl}`);
	return { contentUrl, encodingFormat: SCREENSHOT_FORMAT };
}
