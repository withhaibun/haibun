/** The update of the saved declarations, from the shape they had before a save recorded the actions that its lines run under. */
import { isPersisted } from "../../domains/domain-topology.js";
import { savedDeclarationDomainDefinition as declared, SavedDeclarationSchema } from "../../domains/saved-declaration.js";
import type { TRecordUpdate } from "../domains/record-updates.js";

const { topology } = declared;
if (!isPersisted(topology)) throw new Error("the saved declarations are records of a store, and their type declares no topology that one holds");
const { allowedAction: _allowed, linesDigest: _digest, ...properties } = topology.properties;

export const updates: readonly TRecordUpdate[] = [
	{
		outcome: "A saved waypoint runs under the actions its record lists, and one saved before lists none, so none of its lines runs until the same lines are saved again",
		from: { topology: { ...topology, properties }, schema: SavedDeclarationSchema.omit({ allowedAction: true, linesDigest: true }) },
		next: (record) => record,
	},
];
