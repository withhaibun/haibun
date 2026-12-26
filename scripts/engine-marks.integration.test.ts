/** Core's stores, in memory, in SQLite and served by another instance, refuse each write of what the declarations of core's, the reasoner's, the web server's and the browser's steppers mark as written by the engine alone. */
import { persistedDomainOf } from "@haibun/core/lib/domains.js";
import { declaredLevels, PRINCIPAL_LABEL } from "@haibun/core/lib/resources.js";
import { newStoreChain, QuadStore } from "@haibun/core/lib/quad-store.js";
import { SqliteQuadLayer } from "@haibun/core/lib/records/adapters/sqlite-quad-layer.js";
import { readDeclarationsOf } from "@haibun/core/lib/records/derivations/read-records.js";
import { declarationsOf } from "@haibun/core/lib/test/built-declarations.js";
import { TEST_LEVELS } from "@haibun/core/lib/test/declared-types.js";
import { describeEngineMarks } from "@haibun/core/lib/test/engine-marks-conformance.js";
import { HAIBUN_STATED } from "@haibun/core/lib/test/every-type-stated.js";
import { servedElsewhere } from "@haibun/core/lib/test/served-elsewhere.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import UrakataStepper from "@haibun/core/steps/urakata-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import WebPlaywright from "@haibun/web-playwright/web-playwright.js";
import WebServerStepper from "@haibun/web-server-hono/web-server-stepper.js";

const STEPPERS = [AuthorityStepper, LogicStepper, ResourcesStepper, UrakataStepper, WayfareStepper, WebPlaywright, WebServerStepper];
const { domains } = declarationsOf(STEPPERS.map((Stepper) => new Stepper()));
const levels = { ...TEST_LEVELS, declared: (label: string) => declaredLevels(persistedDomainOf(domains, label)) };
const EVERY_TYPE = { anyType: PRINCIPAL_LABEL, stated: HAIBUN_STATED };

const over = (layer?: SqliteQuadLayer) => () => new QuadStore(newStoreChain(), levels, () => readDeclarationsOf(domains), undefined, layer);

for (const [name, make] of [
	["in memory", over()],
	["SQLite", over(new SqliteQuadLayer({ path: ":memory:", wal: false, disposable: false, bound: 100_000, shapes: {} }))],
	["served by another instance", () => servedElsewhere(domains, levels)],
] as const)
	describeEngineMarks(name, make, domains, EVERY_TYPE);
