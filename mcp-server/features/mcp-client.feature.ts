import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { configuredServiceHost, VISITORS_READ, visitorsCanRead } from "@haibun/web-server-hono/domains/web-server.js";

const { feature } = withAction(new Haibun());
const host = configuredServiceHost();
const initialize = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "mcp-client", version: "1.0" } } };

export const features: TKirejiExport = {
	"The MCP server responds to an MCP client": [
		feature({ feature: "The MCP server responds to an MCP client" }),
		"This feature serves the steps over MCP, as serve-mcp does, and initializes with the endpoint as an MCP client does: a JSON-RPC initialize request in the body of a POST, whose result states the server's name. The request is sent from a page the server serves, since the endpoint allows a cross-origin call only from an origin the server names.",
		'serve mcp tools at "/mcp"',
		visitorsCanRead(VISITORS_READ.unrestricted),
		'serve files at "/client" from "files/mcp-client"',
		'webserver is listening for "an MCP client"',
		`go to the "${host}/client/index.html" webpage`,
		`given initialized as make an HTTP POST to "${host}/mcp" with ${JSON.stringify(initialize)}`,
		"variable initialized.status is 200",
		'variable initialized.json.result.serverInfo.name is "haibun-mcp"',
	],
};
