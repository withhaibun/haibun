import { describe, expect, it } from "vitest";
import { QuadGraphModel } from "@haibun/core/lib/derivations/quad-graph-model.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { servedTypes } from "@haibun/core/lib/test/declared-types.js";
import { stepsShown } from "../../../test/setup.js";
import { DeviceGraph } from "../../client-cache/pipelines/device-graph.js";
import { MemoryQuads } from "../../client-cache/pipelines/memory-quads.js";
import { SnapshotStore } from "../machines/snapshot-store.js";
import { CLUSTERED_READ } from "../domains/snapshot.js";
import { readSnapshot, type TSnapshotScope } from "./snapshot.js";

/** A sample the site drew of one Artifact: its generated time, without the kind and the level its type requires of a whole record. */
const DRAWN: TQuad[] = [{ subject: "a-1", predicate: "generatedAtTime", object: "2026-12-15T00:00:00.000Z", namedGraph: "Artifact", accessLevel: Access.private, timestamp: 1 }];

/** The site's steps: the clustered read the graph calls. */
const SITE_STEPS = stepsShown([{ method: `GraphSource-${CLUSTERED_READ}`, stepperName: "GraphSource", stepName: CLUSTERED_READ, pattern: CLUSTERED_READ }]);

/** What the site serves for the clustered read: the drawn sample, no clusters, and no task states. */
const SERVED = { quads: DRAWN, clusters: [], taskStates: { tasks: [] } };
/** The site's conduit: the clustered read returns `SERVED`. */
const SITE = { follow: (_link, _why, schema) => Promise.resolve(schema.parse(SERVED)) } as ReturnType<TSnapshotScope["conduit"]>;
/** A type the model reads no declaration of. */
const UNDECLARED = (): undefined => undefined;

/** A scope whose site serves `DRAWN` as its clustered sample, over a page that holds `device`. */
const scopeOver = (device: DeviceGraph): TSnapshotScope => ({
	steps: () => Promise.resolve({ ...SITE_STEPS, declared: SITE_STEPS.steps }),
	conduit: () => SITE,
	carried: () => undefined,
	held: () => device,
	model: (perTypeLimit) => new QuadGraphModel(perTypeLimit, UNDECLARED, UNDECLARED, () => new Set()),
	accessLevel: Access.private,
	heldSelected: () => Promise.resolve({}),
});

describe("a graph snapshot the site serves", () => {
	it("draws the site's sample and doesn't keep it on the device, which holds records only as a read stated them whole", async () => {
		const device = new DeviceGraph(new MemoryQuads("snapshot-test", 1000), () => servedTypes({ Artifact: {} }));
		const snapshot = await readSnapshot(scopeOver(device), new SnapshotStore(() => undefined), { scope: "graph", perTypeLimit: 10, types: undefined, queries: {}, again: true });
		expect(snapshot.quads.map(({ subject }) => subject)).toEqual(["a-1"]);
		expect(await device.all()).toEqual([]);
	});
});
