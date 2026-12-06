/**
 * The JSON Schema of each schema haibun's hosts send or read across a process boundary, held in wire-schemas.json, which a reviewer
 * reads: an RPC call, the handshake, a refusal, an event of actuality's stream, the concerns a server serves, and a record with its
 * edges and its staleness, which a page reads. A change to one of them, a `.default()` added to a field among them, changes the file,
 * which `vitest -u` writes again for review.
 */
import { describe, expect, it } from "vitest";
import { wireSchemasText } from "../../test/wire-schemas.js";
import { ActualityIdSchema, HandshakeSchema, RpcRefusalSchema, rpcRequestSchema } from "./rpc-wire.js";
import { HaibunEvent } from "../../domains/protocol.js";
import { ConcernCatalogSchema } from "../../domains/hypermedia.js";
import { IndividualWithEdgesSchema } from "../../records/domains/individual-with-edges.js";

describe("haibun's wire schemas", () => {
	it("hold the JSON Schemas wire-schemas.json records", async () => {
		const schemas = {
			RpcCall: rpcRequestSchema(ActualityIdSchema),
			Handshake: HandshakeSchema,
			RpcRefusal: RpcRefusalSchema,
			HaibunEvent,
			ConcernCatalog: ConcernCatalogSchema,
			IndividualWithEdges: IndividualWithEdgesSchema,
		};
		await expect(wireSchemasText(schemas)).toMatchFileSnapshot("./wire-schemas.json");
	});
});
