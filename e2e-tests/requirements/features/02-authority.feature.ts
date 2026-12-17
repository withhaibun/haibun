import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import { RPC_ROUTE } from "@haibun/core/lib/rpc-wire.js";
import { configuredServiceHost } from "@haibun/shu/test/step-ui.js";

const { feature, scenario } = withAction(new Haibun());
const { is } = withAction(new VariablesStepper());
const ORIGIN = configuredServiceHost();
const RPC = `${ORIGIN}${RPC_ROUTE}`;
const capability = (id: string, allowedAction: string[], more: Record<string, string> = {}) =>
	JSON.stringify({ id, controller: "ranger", invocationTarget: ORIGIN, allowedAction, ...more, proof: { type: "stand-in" } });
const CAPABILITY = capability("urn:capability:ranger-sets", ["VariablesStepper:set", "Read:private"]);
const NESTING = capability("urn:capability:ranger-nests", ["AuthorityStepper:holdingCapability", "VariablesStepper:set", "Read:private"]);
const SETS_ONLY = capability("urn:capability:ranger-sets-only", ["VariablesStepper:set", "Read:public"]);
const ELSEWHERE = capability("urn:capability:ranger-elsewhere", ["VariablesStepper:set", "Read:private"], { invocationTarget: "https://elsewhere.example" });
const EXPIRED = capability("urn:capability:ranger-expired", ["VariablesStepper:set", "Read:private"], { expires: "2020-01-01T00:00:00.000Z" });
const OVER = `over "${ORIGIN}"`;

export const features: TKirejiExport = {
	"Capabilities authorize every call": [
		feature({ feature: "Capabilities authorize every call" }),
		`A call is provable only under a capability that grants its action, and its record names that capability. Authority is checked in the gate of step dispatch (gate.ts:158, step-dispatch.ts:149), the call context (capability-context.ts:40), the session authority (session-authority.ts:26), the request verifier (capability-verifier.ts:26), and the remote store's signer (haibun-stepper.ts:137).
		Accidental, and replaced by the one gate inside a built-in call: the second gate in dispatch-call.ts:125, the dispatch depth of 50 and the halt of every later call after it (step-dispatch.ts:27, step-dispatch.ts:118).`,

		scenario({ scenario: "A statement holds less than its caller, and never more" }),
		"Essential, for every surface. A step that reads a variable requires the read action at its level, so a statement that holds only a write action is refused the read. Source: requiredAction in actions.ts and mayRun in capability-context.ts.",
		'holding only "VariablesStepper:set,Read:private", set narrowed to "yes"',
		'set narrowedRefusal from unknown whether holding only "VariablesStepper:set", variable narrowed is "yes"',
		'variable narrowedRefusal.action is "Read:private"',

		scenario({ scenario: "A signed call holds only what its proof grants, and a refusal names the action to request" }),
		"Essential, for RPC and MCP. Source: gate.ts:153 and identity-and-capability.feature.ts.",
		'webserver is listening for "requirements"',
		'accept authority from "ranger" for "TestServer:protected"',
		`rpc call to "${RPC}TestServer-protectedRpcPing" with method "TestServer-protectedRpcPing" without a capability invocation returns its refusal`,
		`rpc call to "${RPC}TestServer-protectedRpcPing" with method "TestServer-protectedRpcPing" succeeds when signed by "ranger" for "TestServer:protected"`,
		`rpc call to "${RPC}TestServer-protectedAdminRpcPing" with method "TestServer-protectedAdminRpcPing" is denied for capability "TestServer:admin" when signed by "ranger" for "TestServer:protected"`,

		scenario({ scenario: "A presented capability allows only the actions it delegates" }),
		"Essential, for a page and another instance that present a capability. The verifier checks the presenter against the document's controller. Source: authority-stepper.ts, holdingCapability.",
		'accept authority from "ranger" for "VariablesStepper:set,Read:private"',
		`holding capability ${CAPABILITY} ${OVER}, set presented to "yes"`,
		'variable presented is "yes"',
		`set presentedRefusal from unknown whether holding capability ${SETS_ONLY} ${OVER}, variable presented is "yes"`,
		'variable presentedRefusal.action is "Read:private"',

		scenario({ scenario: "A presented capability covers only its target, until it expires" }),
		"Essential, for a page and another instance that present a capability. The reasoner proves the use at its target and time contained in the capability, as ODRL reads it, and a refusal names what exceeds it. Source: authority-stepper.ts, holdingCapability, and logic's containment.ts.",
		'accept authority from "ranger" for "VariablesStepper:set,Read:private"',
		`set elsewhere from unknown whether holding capability ${ELSEWHERE} ${OVER}, set elsewhere to "yes"`,
		is({ what: "elsewhere.bound", value: '"target"' }),
		is({ what: "elsewhere.stated", value: `"${ORIGIN}"` }),
		`set expired from unknown whether holding capability ${EXPIRED} ${OVER}, set expired to "yes"`,
		is({ what: "expired.bound", value: '"expires"' }),

		scenario({ scenario: "A capability presented inside another parses one way and holds only what it delegates" }),
		"Essential, for a page that presents a capability within a statement another capability allows. Each quoted term ends at its own closing quote, so the outer target doesn't take the inner capability. Source: named-vars.ts, quotedGroup.",
		'accept authority from "ranger" for "AuthorityStepper:holdingCapability,VariablesStepper:set,Read:private"',
		`holding capability ${NESTING} ${OVER}, holding capability ${SETS_ONLY} ${OVER}, set nested to "yes"`,
		'variable nested is "yes"',
		`set nestedRefusal from unknown whether holding capability ${NESTING} ${OVER}, holding capability ${SETS_ONLY} ${OVER}, variable nested is "yes"`,
		'variable nestedRefusal.action is "Read:private"',

		scenario({ scenario: "A source read above the held capability is refused with the read to request" }),
		"Essential, for every surface. A quantifier reads its observation source under what its statement holds, and a statement that doesn't hold a read action doesn't read records. Source: prove.ts, members, and capability-context.ts, WITHOUT_READ.",
		'set observed from show derivation of "holding only \\"LogicStepper:every,VariablesStepper:matches\\", every step in steps is matches {step} with \\"*\\""',
		'variable observed.verdict is "unknown"',
		'matches observed.reason with "*(request Read:public from a key that delegates it)"',

		scenario({ scenario: "A proof names the capability that allowed each call" }),
		"Essential, for every surface. Source: step-records.ts, the fields capabilityAction and allowedAction.",
		'set allowed from show derivation of "holding only \\"VariablesStepper:set\\", set narrowed to \\"yes\\""',
		'variable allowed.calls.0.allowedAction is "VariablesStepper:set"',
	],
};
