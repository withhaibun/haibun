import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import { ZCAP_ROOT_PREFIX } from "@haibun/core/lib/domains/actions.js";
import { RPC_ROUTE, remedySaid, requestRemedy } from "@haibun/core/lib/rpc-wire.js";
import { configuredServiceHost } from "@haibun/shu/test/step-ui.js";
import { VISITORS_READ, visitorsCanRead } from "@haibun/web-server-hono/domains/web-server.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const { feature, scenario } = withAction(new Haibun());
const { is } = withAction(new VariablesStepper());
const ORIGIN = configuredServiceHost();
const RPC = `${ORIGIN}${RPC_ROUTE}`;
/** A capability delegated from the root of its target, as a document that doesn't carry its parent is. */
const capability = (id: string, allowedAction: string[], more: { invocationTarget?: string; expires?: string } = {}) => {
	const { invocationTarget = ORIGIN } = more;
	const parentCapability = `${ZCAP_ROOT_PREFIX}${encodeURIComponent(invocationTarget)}`;
	return JSON.stringify({ id, parentCapability, controller: "ranger", invocationTarget, allowedAction, ...more, proof: { type: "stand-in" } });
};
const CAPABILITY = capability("urn:capability:ranger-sets", ["VariablesStepper:given", `Read:${Access.confidential}`]);
const NESTING = capability("urn:capability:ranger-nests", ["AuthorityStepper:holdingCapability", "VariablesStepper:given", `Read:${Access.confidential}`]);
const SETS_ONLY = capability("urn:capability:ranger-sets-only", ["VariablesStepper:given", `Read:${Access.unrestricted}`]);
const ELSEWHERE = capability("urn:capability:ranger-elsewhere", ["VariablesStepper:given", `Read:${Access.confidential}`], { invocationTarget: "https://elsewhere.example" });
const EXPIRED = capability("urn:capability:ranger-expired", ["VariablesStepper:given", `Read:${Access.confidential}`], { expires: "2020-01-01T00:00:00.000Z" });
const OVER = `over "${ORIGIN}"`;

export const features: TKirejiExport = {
	"Capabilities authorize every call": [
		feature({ feature: "Capabilities authorize every call" }),
		`A call is provable only under a capability that grants its action, and its record names that capability. One gate checks authority for a call, whether a feature line, an RPC or MCP call, a page, a model's tool call or a call within a built-in call.`,

		scenario({ scenario: "A statement holds less than its caller, and never more" }),
		"A step that reads a variable requires the read action at its level, so a statement that holds only a write action is refused the read.",
		`holding only "VariablesStepper:given,Read:${Access.confidential}", given narrowed as "yes"`,
		'given narrowedRefusal as unknown whether holding only "VariablesStepper:given", variable narrowed is "yes"',
		`variable narrowedRefusal.action is "Read:${Access.confidential}"`,

		scenario({ scenario: "A signed call holds only what its proof grants, and a refusal names the action to request" }),
		'webserver is listening for "requirements"',
		'accept authority from "ranger" for "TestServer:protected"',
		`rpc call "TestServer-protectedRpcPing" to "${RPC}" is refused as "unproven"`,
		`rpc call "TestServer-protectedRpcPing" to "${RPC}" signed by "ranger" for "TestServer:protected"`,
		`rpc call "TestServer-protectedAdminRpcPing" to "${RPC}" signed by "ranger" for "TestServer:protected" is refused lacking "TestServer:admin"`,

		scenario({ scenario: "A visitor without an identity reads nothing until the site's owner states that visitors can" }),
		"The setting has two values, so a site can't let a visitor do anything beyond reading its unrestricted records. A step states it, and requires every action, so the record of the actuality shows who opened the site and when.",
		`rpc call "TestServer-rpcPing" to "${RPC}" is refused as "unproven"`,
		visitorsCanRead(VISITORS_READ.unrestricted),
		`rpc call "TestServer-rpcPing" to "${RPC}"`,
		`rpc call "TestServer-protectedRpcPing" to "${RPC}" is refused as "unproven"`,
		visitorsCanRead(VISITORS_READ.none),
		`rpc call "TestServer-rpcPing" to "${RPC}" is refused as "unproven"`,

		scenario({ scenario: "A presented capability allows only the actions it delegates" }),
		"The verifier checks the presenter against the document's controller.",
		`accept authority from "ranger" for "VariablesStepper:given,Read:${Access.confidential}"`,
		`holding capability ${CAPABILITY} ${OVER}, given presented as "yes"`,
		'variable presented is "yes"',
		`given presentedRefusal as unknown whether holding capability ${SETS_ONLY} ${OVER}, variable presented is "yes"`,
		`variable presentedRefusal.action is "Read:${Access.confidential}"`,

		scenario({ scenario: "A presented capability covers only its target, until it expires" }),
		"The reasoner proves the use at its target and time contained in the capability, as ODRL reads it, and a refusal names what exceeds it.",
		`accept authority from "ranger" for "VariablesStepper:given,Read:${Access.confidential}"`,
		`given elsewhere as unknown whether holding capability ${ELSEWHERE} ${OVER}, given reached as "yes"`,
		is({ what: "elsewhere.bound", value: '"target"' }),
		is({ what: "elsewhere.stated", value: `"${ORIGIN}"` }),
		`given expired as unknown whether holding capability ${EXPIRED} ${OVER}, given extended as "yes"`,
		is({ what: "expired.bound", value: '"expires"' }),

		scenario({ scenario: "A capability presented inside another parses one way and holds only what it delegates" }),
		"Each quoted term ends at its own closing quote, so the outer target doesn't take the inner capability.",
		`accept authority from "ranger" for "AuthorityStepper:holdingCapability,VariablesStepper:given,Read:${Access.confidential}"`,
		`holding capability ${NESTING} ${OVER}, holding capability ${SETS_ONLY} ${OVER}, given nested as "yes"`,
		'variable nested is "yes"',
		`given nestedRefusal as unknown whether holding capability ${NESTING} ${OVER}, holding capability ${SETS_ONLY} ${OVER}, variable nested is "yes"`,
		`variable nestedRefusal.action is "Read:${Access.confidential}"`,

		scenario({ scenario: "A source read above the held capability is refused with the read to request" }),
		"A quantifier reads its observation source under what its statement holds, and a statement that doesn't hold a read action doesn't read records.",
		'given observed as show derivation of holding only "LogicStepper:every,VariablesStepper:matches", every step in steps is matches {step} with "*"',
		'variable observed.verdict is "unknown"',
		`matches observed.reason with "*(${remedySaid(requestRemedy(`Read:${Access.unrestricted}`))})"`,

		scenario({ scenario: "A proof names the capability that allowed each call" }),
		'given allowed as show derivation of holding only "VariablesStepper:given", given narrowed as "yes"',
		'variable allowed.calls.0.allowedAction is "VariablesStepper:given"',
	],
};
