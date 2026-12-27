/** The update of the test cases of features, whose ids named the feature's config and its file and not the feature. */
import * as z from "zod";
import { EARL_LABEL, earlDomainDefinitions, TestCaseSchema } from "../../domains/earl.js";
import { nameOfFeatureFile } from "../../domains/features.js";
import { LinkRelations } from "../../domains/link-relations.js";
import type { TNode } from "../domains/unit.js";
import type { TRecordUpdate } from "../domains/record-updates.js";
import { FEATURE_TEST_SEPARATOR, featureTestId, type TFeatureTest } from "../domains/suite.js";

const declared = earlDomainDefinitions.find(({ topology }) => topology?.persistedAs === EARL_LABEL.testCase);
if (declared === undefined) throw new Error(`the EARL records declare no ${EARL_LABEL.testCase}`);
const NAME = LinkRelations.NAME.rel;

/** Returns the feature that `record` tests, or undefined where it is another kind of test case. A run that skipped the feature named it by its path, in place of the name that a run of it records.
 *  X-DECISION: a file that states its features' names keeps no name in such a record, so that record takes the name of its file until a run states the features. */
function featureTested(record: TNode): TFeatureTest | undefined {
	const [config = "", path, ...more] = String(record.id).split(FEATURE_TEST_SEPARATOR);
	if (path?.startsWith("/") !== true || more.length > 0) return undefined;
	const name = String(record[NAME]);
	return { config, path, name: name === path ? nameOfFeatureFile(path) : name };
}

export const updates: readonly TRecordUpdate[] = [
	{
		outcome: "A feature's test case is named by its config, its file and its name",
		from: { topology: declared.topology, schema: TestCaseSchema.extend({ id: z.string() }) },
		next: (record) => ({ ...record, [NAME]: featureTested(record)?.name ?? record[NAME] }),
		named: (record) => {
			const feature = featureTested(record);
			return feature === undefined ? String(record.id) : featureTestId(feature);
		},
	},
];
