import type { TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import { withAction } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { RPC_ROUTE } from "@haibun/core/lib/rpc-wire.js";
import { localOrigin } from "@haibun/core/lib/domains/local-origin.js";
import { requiredModuleOption } from "@haibun/core/lib/held-module-options.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { WRITE_FILES_ACTION } from "@haibun/core/lib/domains/storage-port.js";
import { OBSCURED_VALUE } from "@haibun/core/lib/steps/domains/secrets.js";
import { dataTerm } from "@haibun/core/lib/steps/derivations/named-vars.js";
import { quotedTerm } from "@haibun/core/lib/steps/domains/quoted-term.js";
import { WEB_SERVER } from "../../tests/backgrounds/int/web-server.feature.ts";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const { feature, scenario } = withAction(new Haibun());

const RPC = `${WEB_SERVER}${RPC_ROUTE}`;
const MCP = `${localOrigin(Number(requiredModuleOption("HAIBUN_O_MCPSTEPPER_PORT")))}/mcp`;

/** The parameters of a call that matches `value` with `pattern`, each stated as data, so this feature fills no name in braces that one holds. */
const matching = (value: string, pattern: string) => dataTerm({ value, pattern }, undefined);
/** The parameters of a call that compares the variable `what` with `value`. */
const comparing = (what: string, value: string) => JSON.stringify({ what, value });

/** The parameters of a call that writes a note holding `text` on a domain's record. */
const noteSaying = (text: string) => JSON.stringify({ label: "Domain", id: "string", text });

export const features: TKirejiExport = {
	"Identity and capability authorization": [
		feature({ feature: "Identity and capability authorization" }),
		`Every running instance has an identity. The instance takes the identity did:site:<id> when it starts. The identity is a decentralized identifier. A decentralized identifier is an unrestricted, verifiable name for a person or service, and a central registry doesn't own it. An operator can override the identity with a named site key. Everything the instance authors is attributed to that identity.

		Reaching an endpoint doesn't allow an action. One gate checks every invocation. Invocations include running a feature, an in-process call, a remote call and a tool call. The gate checks that the caller holds the capability the action requires. The gate refuses the action before it runs when the caller doesn't hold that capability. Every step requires an action. A step requires the action it declares. A read step that doesn't declare an action requires a read at the level it states, or a confidential read where it doesn't state one. Any other step that doesn't declare an action requires its own name as its action, so the gate refuses a step that its author didn't protect to every caller that doesn't hold that name. The list of steps requires an action too. The list shows a caller only the steps whose actions the caller holds, so a caller reads only the steps it may call. A capability is a narrow, revocable permission to perform a named action. It follows the shape of authorization capabilities for linked data. One identity delegates a specific action to another identity.

		A caller holds a capability by presenting a proof of it with the request. The proof is a signature over the request. The signature uses a key that a delegation names. The core doesn't verify that proof. A single verifier that a consumer registers verifies signatures, resolves identifiers to keys and validates delegation chains, so the core doesn't hold a key. A request that doesn't present a proof doesn't hold a capability. The gate refuses a request whose proof fails. The request's step doesn't run. A stand-in verifier replaces the consumer's verifier in this feature. The stand-in accepts a request from a named holder for the actions the feature grants that holder. The stand-in checks the request's body against the digest the holder sent. The consumer's ZCAP and delegation features exercise the real signatures and chains.`,

		scenario({ scenario: "A statement can hold less than actuality, and never more" }),
		`A feature runs with actuality's authority. A statement narrowed to some actions holds only those actions. A feature's lines can state a caller that holds one action and doesn't hold another. The protected step runs under a statement narrowed to the protected action. The gate refuses the admin step under the same narrowing.`,
		'holding only "TestServer:protected", protected rpc ping',
		'given adminRefusal as unknown whether holding only "TestServer:protected", protected admin rpc ping',
		'variable adminRefusal.action is "TestServer:admin"',

		scenario({ scenario: "A caller's proof is verified over RPC, and grants only what it proves" }),
		`The gate refuses the protected step before it runs when a request doesn't present a proof. The gate refuses a step that acts and doesn't declare an action in the same way. A step that changes nothing, such as rpc ping, is a read of unrestricted records, which this deployment allows every caller without a delegation. The gate refuses a method that doesn't name a step in the same way. The three refusals state the same reason and the same remedy, which is to prove a key that holds a delegation, so a refusal doesn't reveal actuality's steps to a caller that didn't prove a capability. A holder that the verifier accepts for the protected action signs its call. The same step at the same endpoint runs for that call. The gate still refuses the admin step to that holder, since the holder proved only the protected action. The gate refuses a request from a holder that the verifier doesn't accept. The holder's proof fails, so the request doesn't run a step.`,
		'webserver is listening for "capability over rpc"',
		'accept authority from "ranger" for "TestServer:protected"',
		`rpc call "TestServer-protectedRpcPing" to "${RPC}" is refused as "unproven"`,
		`rpc call "TestServer-startRoute" to "${RPC}" is refused as "unproven"`,
		`rpc call "TestServer-nothing" to "${RPC}" is refused as "unproven"`,
		`rpc call "TestServer-protectedRpcPing" to "${RPC}" signed by "ranger" for "TestServer:protected"`,
		`rpc call "TestServer-protectedAdminRpcPing" to "${RPC}" signed by "ranger" for "TestServer:protected" is refused lacking "TestServer:admin"`,
		`unknown whether rpc call "TestServer-protectedRpcPing" to "${RPC}" signed by "stranger" for "TestServer:protected"`,

		scenario({ scenario: "A call from outside isn't given a secret, whatever it may read" }),
		`A password, a token or a key is an operating value of this instance, and not one of its confidential records. A feature this instance runs takes a secret as the value of a step's parameter. A caller from outside that holds the read of confidential records could send the value to a page or to another host, so its call is refused before a step takes the value. The refusal is the cause invalid, with the parameter to correct as its remedy, and it doesn't hold the secret. A variable that isn't a secret is given to the same caller.`,
		'given harbourPassword as "low tide at the north pier"',
		'given harbourName as "the north pier"',
		'given harbourLogin as "sign in with {harbourPassword}"',
		`accept authority from "ranger" for "Read:${Access.confidential}"`,
		"A text a call states is data, and a name in its braces is text, whichever step takes it. A caller can't guess at a secret by matching its guesses with a pattern that names the secret, and the refutation doesn't state the secret.",
		`rpc call "VariablesStepper-matches" to "${RPC}" with ${matching("at {harbourName}", "at {harbourName}")} signed by "ranger" for "Read:${Access.confidential}"`,
		`not that rpc call "VariablesStepper-matches" to "${RPC}" with ${matching("low tide at the north pier", "{harbourPassword}")} signed by "ranger" for "Read:${Access.confidential}"`,
		"A comparison of the variable itself would answer the guess, so it is refused before the secret is read.",
		`rpc call "VariablesStepper-is" to "${RPC}" with ${comparing("harbourName", "the north pier")} signed by "ranger" for "Read:${Access.confidential}"`,
		`given comparedRefusal as unknown whether rpc call "VariablesStepper-is" to "${RPC}" with ${comparing("harbourPassword", "low tide at the north pier")} signed by "ranger" for "Read:${Access.confidential}"`,
		`variable comparedRefusal.cause is "${REFUSAL_CAUSE.invalid}"`,
		'variable comparedRefusal.field is "what"',
		`A caller that may read the records of the steps doesn't read the secret there. The declaration of the step that sets the variable says which of its values is the secret, so the step's events and its record state the line with that value obscured.`,
		`some SeqPath and stepText value ${quotedTerm(`given harbourPassword as ${quotedTerm(OBSCURED_VALUE)}`)}`,

		scenario({ scenario: "A step that also writes a file of the host states it, and a caller without that permission is refused before the step runs" }),
		`A screenshot is a read of the page that also writes a file, so the step requires both actions, and its definition states them. The gate checks each before the step runs, so a refused call leaves no screenshot half made, and the refusal names the action the caller lacks.`,
		`accept authority from "ranger" for "WebPlaywright:read,Read:${Access.confidential}"`,
		`rpc call "WebPlaywright-takeScreenshotOf" to "${RPC}" with ${JSON.stringify({ what: "body", where: "ranger.png" })} signed by "ranger" for "WebPlaywright:read" is refused lacking "${WRITE_FILES_ACTION}"`,

		scenario({ scenario: "A call replies only to a question its own signer wrote" }),
		`A page's call can state the question it replies to, so the record of its step is part of that question's turn. What a caller states of its call isn't proof, so the dispatch of the step reads the question and compares its author with the key that signed the call. A reply to a question another key wrote is refused, with the question as the record the caller doesn't hold and the reply as what to correct. A question the caller can't read, and one that doesn't exist, give the same refusal, so a caller doesn't learn from it which questions exist.`,
		`accept authority from "ranger" for "TestServer:protected,ResourcesStepper:note,Read:${Access.confidential}"`,
		`given rangerAsks as rpc call "ResourcesStepper-note" to "${RPC}" with ${noteSaying("is the north gate open?")} signed by "ranger" for "ResourcesStepper:note"`,
		'given hostAsks as note on "Domain" "string" with "is the south gate open?"',
		`rpc call "TestServer-protectedRpcPing" to "${RPC}" in reply to "{rangerAsks.noteId}" signed by "ranger" for "TestServer:protected"`,
		`given replyRefusal as unknown whether rpc call "TestServer-protectedRpcPing" to "${RPC}" in reply to "{hostAsks.noteId}" signed by "ranger" for "TestServer:protected"`,
		`variable replyRefusal.cause is "${REFUSAL_CAUSE.unheld}"`,
		`given absentRefusal as unknown whether rpc call "TestServer-protectedRpcPing" to "${RPC}" in reply to "no question" signed by "ranger" for "TestServer:protected"`,
		`variable absentRefusal.cause is "${REFUSAL_CAUSE.unheld}"`,

		scenario({ scenario: "The same gate enforces calls arriving over the Model Context Protocol (MCP)" }),
		`The gate checks a capability the same way on every transport. The MCP endpoint is the tool interface an external agent uses. The endpoint verifies a request's proof against the whole request. That check includes the request's body. The endpoint runs each tool call in the request under the verified authority. The accepted holder holds an unrestricted read and the protected action. The steps shown to that holder for a text search include the protected tool. The gate refuses a call to that tool that doesn't present a proof. A call signed by that holder runs the tool. The gate still refuses the admin tool to that holder.`,
		'serve mcp tools at "/mcp"',
		'webserver is listening for "capability over mcp"',
		`accept authority from "ranger" for "TestServer:protected,Read:${Access.unrestricted}"`,
		`at least 1, whose "method" is "TestServer-protectedRpcPing", matching "TestServer-protected", mcp steps shown by "${MCP}" to "ranger"`,
		`mcp call "TestServer-protectedRpcPing" to "${MCP}" is refused as "unproven"`,
		`mcp call "TestServer-protectedRpcPing" to "${MCP}" signed by "ranger" for "TestServer:protected"`,
		`mcp call "TestServer-protectedAdminRpcPing" to "${MCP}" signed by "ranger" for "TestServer:protected" is refused lacking "TestServer:admin"`,
	],
};
