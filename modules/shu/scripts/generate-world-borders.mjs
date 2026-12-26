#!/usr/bin/env node
/**
 * Reproducibly generates `src/page/graph/domains/world-borders.ts` from `world-atlas@2.0.2`
 * (`countries-110m.json`, Natural Earth 1:110m Cultural & Physical Vectors, Public Domain / CC0).
 *
 * Usage:
 *   npm exec --yes --package=world-atlas@2.0.2 --package=topojson-client@3.1.0 -- node modules/shu/scripts/generate-world-borders.mjs
 *
 * Quantizes vertex coordinates to integer tenths of a degree (`SCALE = 10`) so the bundled
 * coastline and country boundary arcs stay small, offline, and free of runtime fetches.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const SOURCE_PACKAGE = "world-atlas@2.0.2";
const SOURCE_FILE = "countries-110m.json";
const SCALE = 10;
const ATTRIBUTION = "Natural Earth 1:110m Cultural & Physical Vectors (Public Domain, world-atlas@2.0.2)";
const OUT_PATH = join(import.meta.dirname, "..", "src", "page", "graph", "domains", "world-borders.ts");

function decodeArc(topology, arc) {
	const [sx, sy] = topology.transform?.scale ?? [1, 1];
	const [tx, ty] = topology.transform?.translate ?? [0, 0];
	let x = 0;
	let y = 0;
	const out = [];
	for (const [dx = 0, dy = 0] of arc) {
		x += dx;
		y += dy;
		const lon = Math.round((x * sx + tx) * SCALE);
		const lat = Math.round((y * sy + ty) * SCALE);
		out.push(lon, lat);
	}
	return out;
}

const require = createRequire(import.meta.url);
const atlasPath = require.resolve(`world-atlas/${SOURCE_FILE}`);
const topology = JSON.parse(readFileSync(atlasPath, "utf8"));
const arcs = topology.arcs.map((arc) => decodeArc(topology, arc));
const totalShorts = arcs.reduce((sum, arc) => sum + 1 + arc.length, 0);
const packed = new Int16Array(totalShorts);
let offset = 0;
for (const arc of arcs) {
	const count = arc.length / 2;
	if (count > 32767) throw new Error(`arc has ${count} points, exceeding Int16 max`);
	packed[offset++] = count;
	for (const val of arc) {
		if (val < -32768 || val > 32767) throw new Error(`coordinate ${val} exceeds Int16 range`);
		packed[offset++] = val;
	}
}
const b64 = Buffer.from(packed.buffer, packed.byteOffset, packed.byteLength).toString("base64");

const body = [
	"/**",
	" * Bundled Natural Earth 1:110m coastlines and country boundaries (public domain, CC0),",
	` * generated from \`${SOURCE_PACKAGE}\` (\`${SOURCE_FILE}\`) by \`modules/shu/scripts/generate-world-borders.mjs\`.`,
	" * Quantized to integer tenths of a degree (`WORLD_BORDERS_SCALE`). Zero runtime network fetches.",
	" */",
	"",
	`export const WORLD_BORDERS_SCALE = ${SCALE} as const;`,
	`export const WORLD_BORDERS_ATTRIBUTION = "${ATTRIBUTION}" as const;`,
	"/** Little-endian `Int16Array` records `[pointCount, lon10_0, lat10_0, ...]` encoded as base64. */",
	`export const WORLD_BORDERS_ARCS_B64 = "${b64}" as const;`,
	"",
].join("\n");

writeFileSync(OUT_PATH, body, "utf8");
console.log(`wrote ${arcs.length} arcs from ${SOURCE_PACKAGE}/${SOURCE_FILE} to ${OUT_PATH}`);
