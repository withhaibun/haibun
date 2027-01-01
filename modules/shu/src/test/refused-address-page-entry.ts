/** The entry of the page a page-layout integration test serves: the page as it opened, in the document a server serves, at an address it refuses, since the
 *  access level the address states doesn't exist. */
import "../page/components/shu-actions-bar.js";
import { ShuPage } from "../page/components/shu-page.js";
import { PAGE_OPENING } from "../page/domains/page-opening.js";
import { SHU_CONCERNS } from "../domains/concern-targets.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { declareSpec } from "./catalog-fixture.js";
import { arriveAt, setupShuTest } from "./setup.js";

setupShuTest({ dispatch: () => ({}) });
declareSpec({ types: ["Note"] });
arriveAt("#?access=Confidential");
document.querySelector(concernSelector({ concern: SHU_CONCERNS.main }))?.replaceChildren(Object.assign(new ShuPage(), { opening: { status: PAGE_OPENING.opened, shown: [] } }));
