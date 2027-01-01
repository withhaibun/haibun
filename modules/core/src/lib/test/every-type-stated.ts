/** What a record of each type that core and haibun's modules declare states where the type's schema refines its fields, for `writeEveryType`. */
import { HOLDER_KIND } from "../domains/caveats.js";
import { MEDIA_TYPE } from "../domains/media-types.js";
import { FACT_LABEL, NOTE_LABEL } from "../domains/resources.js";
import { SOFTWARE_AGENT_KIND } from "../domains/principal-record.js";
import { ASSERTION_SET_EDGE, EARL_ASSERTION_EDGE, TEST_CASE_KIND, TEST_SUBJECT_KIND, waypointTestCase } from "../domains/earl.js";
import { VERDICT } from "../domains/protocol.js";
import { ORIGIN_IN } from "../domains/declared-at.js";
import { TEXT_DRAFT_LABEL, TEXT_DRAFT_UPDATE_LABEL } from "../domains/record-labels.js";
import { SAVED_DECLARATION_LABEL } from "../domains/saved-declaration.js";
import { sourcePathOf } from "../domains/source-link.js";
import { calledOf, stepRecordOf } from "../actuality/domains/seq-path.js";
import { bodyDigestOf } from "../records/derivations/bodies.js";
import { DEPLOYMENT_REQUIREMENT_LABEL } from "../records/domains/deployment-requirement.js";
import { featureTestId } from "../records/domains/suite.js";
import { updateWriting } from "./draft-changes.js";
import type { TStatedFields } from "./every-type.js";

/** The principal that writes a record of every type, which the Principal's record is of. */
export const EVERY_TYPE_WRITER = "did:web:principal.example";

/** The text of the Body's record, whose digest the store derives and the anchor that quotes it states. */
const BODY_TEXT = { content: "the text of a Body", mediaType: MEDIA_TYPE.plain, representations: undefined };
/** What a record of a part of a Body's text states of the text: its digest. */
const OF_BODY_TEXT = { sourceDigest: bodyDigestOf(BODY_TEXT) };

/** The id of a draft's update, which names the client that writes its change. */
const DRAFT_UPDATE_ID = "update-every-type";

/** The step the records name, by its record's id. */
export const EVERY_TYPE_STEP = stepRecordOf({ key: "every-type", featureNum: 1 }, [1, 1]);

/** The config a run of features names, by its source, and the path of a feature it runs. */
const [CONFIG, FEATURE_PATH] = ["every-type/tests/config.json", "/features/every-type.feature.ts"];

/** A source file every instance links, since each loads the stepper it declares: the one a record names where its field is a source's address. */
export const EVERY_TYPE_SOURCE = sourcePathOf({ package: "@haibun/core", path: "modules/core/src/steps/haibun-stepper.ts" });

/** The waypoint a feature's record names by its id alone. */
const WAYPOINT = waypointTestCase("Every type is written").id;

export const HAIBUN_STATED: TStatedFields = {
	BackgroundLines: { config: CONFIG },
	[DEPLOYMENT_REQUIREMENT_LABEL]: { validFor: "P1D" },
	FeatureWaypoints: { sourcePath: EVERY_TYPE_SOURCE, uses: [WAYPOINT], defines: [WAYPOINT], establishes: [WAYPOINT] },
	Instance: { site: EVERY_TYPE_WRITER, directory: "/repository" },
	Plan: { owner: EVERY_TYPE_WRITER },
	Reading: { seqPath: EVERY_TYPE_STEP },
	[SAVED_DECLARATION_LABEL]: { origin: { in: ORIGIN_IN.feature, path: FEATURE_PATH, seqPath: EVERY_TYPE_STEP, sourcePath: EVERY_TYPE_SOURCE }, allowedAction: ["Note:write"] },
	// A step's proof reads the step it called and its bindings, and follows its edges to its parts, its premises and its predecessor, which one step record doesn't have.
	SeqPath: {
		id: EVERY_TYPE_STEP,
		path: FEATURE_PATH,
		sourcePath: EVERY_TYPE_SOURCE,
		endedBy: EVERY_TYPE_STEP,
		called: calledOf("Haibun", "feature"),
		bindings: JSON.stringify({ stated: "stated" }),
		isPartOf: undefined,
		precededBy: undefined,
		premises: undefined,
	},
	TestCase: { id: featureTestId({ config: CONFIG, path: FEATURE_PATH, name: "A feature" }), url: undefined, kind: TEST_CASE_KIND.feature, sourcePath: EVERY_TYPE_SOURCE },
	TestSubject: { id: CONFIG, kind: TEST_SUBJECT_KIND.config, url: undefined, sourcePath: EVERY_TYPE_SOURCE },
	[FACT_LABEL]: { domain: "note" },
	Urakata: { targetCollection: [NOTE_LABEL], seqPath: [1, 1], endedBy: EVERY_TYPE_STEP, startedBy: EVERY_TYPE_WRITER },
	Assertion: { [EARL_ASSERTION_EDGE.assertedBy]: undefined },
	AssertionSet: { [ASSERTION_SET_EDGE.attributedTo]: undefined },
	Body: BODY_TEXT,
	EmojiReact: { content: "👍" },
	Note: { name: undefined, seqPath: EVERY_TYPE_STEP },
	PeerSpace: {
		origins: ["https://space.example"],
		ownerKeys: ["did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK"],
		attesterKinds: [HOLDER_KIND.agent],
		agentKeys: ["did:key:z6MkfrQREj6ptzHkmGc9ky7Q5EbYsdYdZ3drC6iXk9gjUJxa"],
		dataDirectory: "/repository/spaces/every-type",
	},
	Principal: { id: EVERY_TYPE_WRITER, controller: EVERY_TYPE_WRITER, kind: SOFTWARE_AGENT_KIND, provenBy: undefined },
	SpecificResource: OF_BODY_TEXT,
	StandingQuery: { verdict: VERDICT.proved, cause: undefined, refused: undefined, remedy: undefined },
	[TEXT_DRAFT_LABEL]: OF_BODY_TEXT,
	[TEXT_DRAFT_UPDATE_LABEL]: { ...OF_BODY_TEXT, nonce: DRAFT_UPDATE_ID, update: updateWriting(DRAFT_UPDATE_ID, "Rye"), digest: undefined, saved: undefined },
};
