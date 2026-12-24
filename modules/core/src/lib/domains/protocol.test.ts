import { describe, it, expect } from "vitest";
import { EventFormatter, HaibunEvent, LOG_LEVEL_INFO, type THaibunEvent, type THaibunLogLevel } from "./protocol.js";
import { BaseOptionsSchema } from "../actuality/domains/world.js";

describe("Haibun Event Schemas", () => {
	it("validates a correct LifecycleEvent", () => {
		const raw = {
			id: "1.2.3",
			timestamp: 1234567890,
			kind: "lifecycle",
			type: "step",
			stage: "start",
			in: "test a call",
			stepperName: "TestStepper",
			actionName: "act",
			status: "running",
		};
		const parsed = HaibunEvent.parse(raw);
		expect(parsed).toEqual(expect.objectContaining(raw));
		expect(parsed.kind).toBe("lifecycle");
	});

	it("validates a correct LogEvent with attributes", () => {
		const raw = { id: "1.2.3", timestamp: 1234567890, kind: "log", level: "info", message: "Processing started", attributes: { variable: "foo", value: 123 } };
		const parsed = HaibunEvent.parse(raw);
		expect(parsed).toEqual(expect.objectContaining(raw));
		if (parsed.kind === "log") {
			expect(parsed.attributes).toEqual({ variable: "foo", value: 123 });
		} else {
			throw new Error("Expected log event");
		}
	});

	it("validates a Time-Lined ArtifactEvent", () => {
		const raw = { id: "1.2.3", timestamp: 1234567890, kind: "artifact", artifactType: "video", mimetype: "video/mp4", path: "/tmp/video.mp4", isTimeLined: true, duration: 5000 };
		const parsed = HaibunEvent.parse(raw);
		expect(parsed).toEqual(expect.objectContaining(raw));
	});

	it("fails on invalid discriminator", () => {
		const raw = {
			id: "1",
			timestamp: 1,
			kind: "unknown_kind", // Invalid
		};
		expect(() => HaibunEvent.parse(raw)).toThrow();
	});

	it("fails on missing required fields", () => {
		const raw = {
			id: "1",
			// timestamp missing
			kind: "log",
			level: "info",
			message: "foo",
		};
		expect(() => HaibunEvent.parse(raw)).toThrow();
	});
});

describe("the minimum level of the events a monitor shows", () => {
	const logged = (level: THaibunLogLevel): THaibunEvent => HaibunEvent.parse({ id: `log-${level}`, timestamp: 1, kind: "log", level, message: level });

	it("is actuality's LOG_LEVEL option, which actuality's options require, and a monitor shows each event at or above it", () => {
		expect(BaseOptionsSchema.shape.LOG_LEVEL.safeParse(undefined).success, "actuality's options require it").toBe(false);
		expect(EventFormatter.shouldDisplay(logged("warn"), LOG_LEVEL_INFO)).toBe(true);
		expect(EventFormatter.shouldDisplay(logged("debug"), LOG_LEVEL_INFO)).toBe(false);
	});

	it("a monitor set to `none` doesn't show an event, and actuality's options reject an unlisted level", () => {
		expect(EventFormatter.shouldDisplay(logged("error"), "none")).toBe(false);
		expect(BaseOptionsSchema.shape.LOG_LEVEL.safeParse("inof").success, "actuality's options reject it").toBe(false);
	});
});
