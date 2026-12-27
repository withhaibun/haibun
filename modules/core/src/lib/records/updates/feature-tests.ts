/** The update of the test cases of features, whose ids named the feature's config and its file and not the feature. */
import * as z from "zod";
import { EARL_LABEL, earlDomainDefinitions, TestCaseSchema } from "../../domains/earl.js";
import { LinkRelations } from "../../domains/link-relations.js";
import type { TRecordUpdate } from "../domains/record-updates.js";
import { FEATURE_TEST_SEPARATOR, featureTestId } from "../domains/suite.js";

const declared = earlDomainDefinitions.find(({ topology }) => topology?.persistedAs === EARL_LABEL.testCase);
if (declared === undefined) throw new Error(`the EARL records declare no ${EARL_LABEL.testCase}`);

export const updates: readonly TRecordUpdate[] = [
	{
		outcome: "A feature's test case is named by its config, its file and its name",
		from: { topology: declared.topology, schema: TestCaseSchema.extend({ id: z.string() }) },
		next: (record) => record,
		named: (record) => {
			const id = String(record.id);
			const [config = "", path, ...more] = id.split(FEATURE_TEST_SEPARATOR);
			return path?.startsWith("/") && more.length === 0 ? featureTestId({ config, path, name: String(record[LinkRelations.NAME.rel]) }) : id;
		},
	},
];
