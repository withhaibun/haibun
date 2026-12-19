/**
 * Recording a blip, which a run does inside a step: the occurrence names the step in which it happened. Declaring a blip is
 * shared with the page, which declares what it records; recording reads the step in flight, which only a run has.
 */
import { BlipEvent } from "../domains/protocol.js";
import type { TWorld } from "../actuality/domains/world.js";
import { inCall } from "../domains/capability-context.js";
import { blipDeclared } from "../domains/blips.js";

/**
 * Record an occurrence onto the event bus. Where a subscriber doesn't watch this name, this is one check and a return:
 * the reason a hot path can record unconditionally. With a matching subscriber, the name must be declared and the
 * attributes must match the declared shape.
 */
/** The refusal of a blip recorded under a name no declaration holds, which says to declare it before recording it. */
export const undeclaredBlipRefusal = (name: string): string => `the blip "${name}" isn't declared. Declare it with declareBlips before recording it.`;

export function recordBlip(world: TWorld, name: string, value?: number, attributes?: Record<string, unknown>): void {
	if (!world.eventLogger.hasSubscribers("blip", name)) return;
	const declared = blipDeclared(name);
	if (!declared) throw new Error(undeclaredBlipRefusal(name));
	// What the declaration validated is what is emitted, so a key it does not name cannot ride along to an exporter, and
	// omitting attributes a declaration requires is caught here rather than downstream.
	const declaredAttributes = declared.attributes ? declared.attributes.parse(attributes ?? {}) : attributes;
	const timestamp = world.clock.now();
	const seqPath = inCall()?.step?.seqPath;
	// emitter is set here so emit() never walks a stack for a per-frame recording.
	world.eventLogger.emit(
		BlipEvent.parse({
			id: seqPath ? `${seqPath}.blip.${timestamp}` : `blip.${timestamp}`,
			timestamp,
			kind: "blip",
			level: "trace",
			emitter: "blips.recordBlip",
			name,
			seqPath,
			value,
			attributes: declaredAttributes,
		}),
	);
}
