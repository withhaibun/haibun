/**
 * The language server over fake ports: the diagnostics it sends, the steps it holds for a document, the waypoint outcomes it
 * completes, the outcome its hover shows at the line that applies it, the backgrounds a background document's change registers, the workspace status it counts once per document, the tool handler it
 * registers once, and the logger it writes to in place of standard output.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { TextDocument } from "vscode-languageserver-textdocument";
import type { CompletionItem, Diagnostic } from "vscode-languageserver/node.js";
import { AStepper } from "@haibun/core/lib/astepper.js";
import type { TFeature } from "@haibun/core/lib/actuality.js";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { openRunRegistry } from "@haibun/core/lib/step-registry.js";
import { registerDomains, registerStepperNames } from "@haibun/core/lib/domains.js";
import { constructorName } from "@haibun/core/lib/domains/constructor-name.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import { savedDeclarationDomainDefinition } from "@haibun/core/lib/domains/saved-declaration.js";
import { ORIGIN_IN } from "@haibun/core/lib/domains/declared-at.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { runAsInstance } from "@haibun/core/lib/domains/capability-context.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { OUTSIDE_A_WORKSPACE } from "../domains/lsp.js";
import type { TLspConnection, TLspHandlers, TLspLog, TWorkspace, TWorkspaces } from "../ports.js";
import { kirejiLines } from "../adapters/kireji-lines.js";
import { LanguageServer } from "./language-server.js";
import { BACKGROUND_NOT_FOUND } from "../derivations/diagnostics.js";
import { lineMatchesNoStepRefusal } from "@haibun/core/lib/actuality/pipelines/resolver.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { declareSteps, isUnresolved } from "@haibun/core/lib/steps/domains/stepper.js";
import { BACKGROUNDS_HEADING, FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";
import { TYPE_MORE, type TSearchLinkTargets } from "@haibun/core/lib/domains/link-completion.js";
import type { TLinkDraft } from "@haibun/core/lib/mdld/domains/typed-links.js";

class SampleStepper extends AStepper {
	description = "Steps that set a variable and take one argument, for the language server to resolve.";
	steps = declareSteps({
		set: { description: TEST_STEP, gwta: "given {name} as {value}", action: async () => OK },
		testStep: { description: TEST_STEP, gwta: "test step with {param}", action: async () => OK },
	});
}

/** A connection that records what the server sends and the handlers it registers. */
function fakeConnection(open: TextDocument[] = []) {
	const sent: { uri: string; diagnostics: Diagnostic[] }[] = [];
	const statuses: Parameters<TLspConnection["sendWorkspaceInfo"]>[0][] = [];
	const warnings: string[] = [];
	const registered: TLspHandlers[] = [];
	const connection: TLspConnection = {
		listen: (handlers) => void registered.push(handlers),
		sendDiagnostics: (uri, diagnostics) => void sent.push({ uri, diagnostics }),
		sendWorkspaceInfo: (info) => void statuses.push(info),
		showWarning: (message) => void warnings.push(message),
		document: (uri) => open.find((document) => document.uri === uri),
		documents: () => open,
	};
	return { connection, sent, statuses, registered, warnings };
}

/** Workspaces where every document is outside one. */
const outsideAWorkspace: TWorkspaces = { find: () => undefined, backgrounds: () => Promise.resolve([]), countFeatures: () => Promise.resolve(0), pathInCheckout: () => undefined };

const quietLog = (): TLspLog => ({ debug: vi.fn(), warn: vi.fn(), error: vi.fn() });

/** A WayfareStepper whose steps are its base steps, set in a world, as a run sets it. */
async function wayfareStepper(): Promise<WayfareStepper> {
	const stepper = new WayfareStepper();
	await stepper.setWorld(getDefaultWorld(), [stepper]);
	return stepper;
}

/** The outcomes of the waypoints whose rules apply. */
const outcomes = (stepper: WayfareStepper) => stepper.steps.apply.rules().map(({ outcome }) => outcome);

/** A store's search that reads nothing, as where no instance is named. */
const NO_STORE = "no running instance is named";
const readsNoStore: TSearchLinkTargets = () => Promise.resolve({ unread: NO_STORE });

function serverOver(
	steppers: AStepper[],
	options: { open?: TextDocument[]; workspaces?: TWorkspaces; backgrounds?: TFeature[]; log?: TLspLog; world?: TWorld; searchLinkTargets?: TSearchLinkTargets } = {},
) {
	const fake = fakeConnection(options.open);
	const later: (() => void)[] = [];
	const log = options.log ?? quietLog();
	const server = new LanguageServer({
		ports: {
			connection: fake.connection,
			workspaces: options.workspaces ?? outsideAWorkspace,
			clock: { later: (task) => void later.push(task) },
			searchLinkTargets: options.searchLinkTargets ?? readsNoStore,
			kirejiLines,
		},
		world: options.world ?? getDefaultWorld(),
		steppers,
		backgrounds: options.backgrounds ?? [],
		log,
	});
	server.listen();
	return { server, later, log, ...fake };
}

const featureDocument = (path: string, text: string) => TextDocument.create(`file://${path}`, "haibun", 1, text);

describe("the language server's diagnostics", () => {
	it("sends an error across a line that doesn't resolve", async () => {
		const { server, sent } = serverOver([new SampleStepper()]);
		await server.processDocument(featureDocument("/tmp/diag.feature", "invalid step"));
		expect(sent).toMatchObject([
			{ uri: "file:///tmp/diag.feature", diagnostics: [{ severity: 1, range: { start: { line: 0, character: 0 }, end: { line: 0, character: "invalid step".length } } }] },
		]);
	});

	it("sends an error across the Backgrounds: line where a background it names isn't found", async () => {
		const { server, sent } = serverOver([new Haibun()]);
		await server.processDocument(featureDocument("/tmp/test-missing-bg.feature", "Scenario: Test\n    Backgrounds: nonexistent/path\n    pause for 1s"));
		const warning = sent[0]?.diagnostics.find((diagnostic) => diagnostic.message.startsWith(BACKGROUND_NOT_FOUND));
		expect(warning).toMatchObject({ severity: 1, range: { start: { line: 1, character: 0 }, end: { line: 1, character: "    Backgrounds: nonexistent/path".length } } });
	});

	it("sends an error for a kireji string that doesn't resolve to one step, and holds the steps that resolve", async () => {
		const path = "/tmp/sample.feature.ts";
		const text = 'const steps: TKirejiStep = ["given x as 1", "not a step"];';
		const { server, sent } = serverOver([new SampleStepper()]);
		await server.processDocument(TextDocument.create(`file://${path}`, "typescript", 1, text));
		expect(sent[0]?.diagnostics.map((diagnostic) => diagnostic.message)).toEqual([lineMatchesNoStepRefusal("not a step")]);
		expect(server.placedSteps(path)).toMatchObject([{ startOffset: text.indexOf("given x as 1"), length: "given x as 1".length }]);
	});

	it("reads a kireji string as its run does, with each escape as the text it states, and marks each line where the document writes it", async () => {
		const path = "/tmp/escapes.feature.ts";
		const text = String.raw`const steps: TKirejiStep = ["given x as \"1\"", "not a \"step\"", "# a comment\n  given \x79 as \u0031 "];`;
		const { server, sent } = serverOver([new SampleStepper()]);
		await server.processDocument(TextDocument.create(`file://${path}`, "typescript", 1, text));
		const writtenAs = (written: string) => ({ startOffset: text.indexOf(written), length: written.length });
		expect(server.placedSteps(path)?.map(({ step, startOffset, length }) => ({ in: step.in, startOffset, length }))).toEqual([
			{ in: 'given x as "1"', ...writtenAs(String.raw`given x as \"1\"`) },
			{ in: "given y as 1", ...writtenAs(String.raw`given \x79 as \u0031`) },
		]);
		const { startOffset, length } = writtenAs(String.raw`not a \"step\"`);
		const range = { start: { line: 0, character: startOffset }, end: { line: 0, character: startOffset + length } };
		expect(sent[0]?.diagnostics).toMatchObject([{ message: lineMatchesNoStepRefusal('not a "step"'), range }]);
	});

	it("sends an error across a feature's line and a kireji string whose nested statement doesn't resolve", async () => {
		const line = 'at store "a", at store "b", not a step';
		const { server, sent } = serverOver([new SampleStepper(), new Haibun()]);
		await server.processDocument(featureDocument("/tmp/nested.feature", line));
		await server.processDocument(TextDocument.create("file:///tmp/nested.feature.ts", "typescript", 1, `const steps: TKirejiStep = [${JSON.stringify(line)}];`));
		expect(sent.map(({ diagnostics }) => diagnostics.map(({ message }) => message.includes("statement 'not a step' doesn't resolve")))).toEqual([[true], [true]]);
	});
});

describe("the language server's diagnostics of a wayfare", () => {
	it("send an error across a line of a wayfare that doesn't resolve, and hold the lines that do", async () => {
		const path = "/tmp/wayfare.feature";
		const { server, sent } = serverOver([new SampleStepper(), await wayfareStepper()]);
		await server.processDocument(featureDocument(path, `${FEATURE_HEADING.wayfare}: Prepare\ngiven x as 1\nnot a step\nwaypoint Prepared`));
		expect(sent[0]?.diagnostics).toMatchObject([{ message: lineMatchesNoStepRefusal("not a step"), range: { start: { line: 2 } } }]);
		expect(server.placedSteps(path)?.map(({ step }) => step.source?.lineNumber)).toEqual([1, 2, 4]);
	});
});

describe("the language server's documents", () => {
	it("paints and marks a document's own lines alone, and marks its Backgrounds: line where a line of a background it includes doesn't resolve", async () => {
		const backgrounds: TFeature[] = [{ base: "", path: "/setup.feature", name: "setup", content: `given a as 1\ngiven b as 2\nnot a step` }];
		const document = featureDocument("/tmp/includes.feature", `${BACKGROUNDS_HEADING}: setup\nA line of prose.\nAnother line of prose.`);
		const { server, sent } = serverOver([new SampleStepper(), new Haibun()], { open: [document], backgrounds });
		await server.processDocument(document);
		expect(server.semanticTokens(document.uri).map(({ line, type }) => [line, type])).toEqual([0, 1, 2].map((line) => [line, "comment"]));
		expect(sent[0]?.diagnostics.map(({ range, message }) => [range.start.line, message.includes(lineMatchesNoStepRefusal("not a step"))])).toEqual([[0, true]]);
	});

	it("paints a line that states a rule as the step it states", async () => {
		const document = featureDocument("/tmp/states.feature", `${FEATURE_HEADING.wayfare}: Prepare\ngiven x as 1\nwaypoint Prepared`);
		const { server } = serverOver([new SampleStepper(), await wayfareStepper()], { open: [document] });
		await server.processDocument(document);
		expect(
			server
				.semanticTokens(document.uri)
				.filter(({ type }) => type === "parameter")
				.map(({ line }) => line),
		).toEqual([0, 1, 1, 2]);
	});

	it("holds the steps a document resolves, which its semantic tokens paint", async () => {
		const path = "/tmp/tokens.feature";
		const document = featureDocument(path, `given foo as "bar"\nA line of prose.`);
		const { server } = serverOver([new SampleStepper()], { open: [document] });
		await server.processDocument(document);
		expect(server.placedSteps(path)).toHaveLength(1);
		expect(server.semanticTokens(document.uri).map(({ line, type }) => [line, type])).toEqual([
			[0, "function"],
			[0, "parameter"],
			[0, "function"],
			[0, "parameter"],
			[0, "function"],
			[1, "comment"],
		]);
	});

	it("registers a background's waypoints again from its current text, and validates the other open documents later", async () => {
		const stepper = await wayfareStepper();
		const other = featureDocument("/tmp/features/other.feature", "waypoint Bar");
		const { server, later, sent } = serverOver([stepper], { open: [other] });
		const path = "/tmp/backgrounds/test.bg.feature";
		await server.processDocument(featureDocument(path, `${FEATURE_HEADING.wayfare}: MyWayfare\nwaypoint Foo`));
		expect(outcomes(stepper)).toContain("Foo");
		await server.processDocument(featureDocument(path, `${FEATURE_HEADING.wayfare}: MyWayfare\nwaypoint Bar`));
		expect(outcomes(stepper)).toEqual(["Bar"]);
		const sentBefore = sent.length;
		for (const task of later) task();
		await vi.waitFor(() => expect(sent.slice(sentBefore).map(({ uri }) => uri)).toContain(other.uri));
	});
});

describe("the language server's documents, processed at once", () => {
	/** A document whose second wayfare applies the waypoint its first states. */
	const applying = (path: string, outcome: string) =>
		featureDocument(path, `${FEATURE_HEADING.wayfare}: Prepare\nwaypoint ${outcome}\n\n${FEATURE_HEADING.wayfare}: Use\n${outcome}\nwaypoint ${outcome} twice`);

	it("resolve each by the waypoints it states itself", async () => {
		const { server } = serverOver([await wayfareStepper()]);
		const paths = ["/tmp/features/dinner.feature", "/tmp/features/knock.feature"];
		await Promise.all(paths.map((path) => server.processDocument(applying(path, `${path} is read`))));
		expect(paths.map((path) => server.placedSteps(path)?.map(({ step }) => isUnresolved(step)))).toEqual(paths.map(() => Array(5).fill(false)));
	});

	it("resolve against the backgrounds' waypoints, where a background changes meanwhile", async () => {
		const table = featureDocument("/tmp/backgrounds/table.feature", `${FEATURE_HEADING.wayfare}: Lay\nwaypoint The table is laid`);
		const { server, sent } = serverOver([await wayfareStepper()]);
		await server.processDocument(table);
		const applies = TextDocument.create("file:///tmp/features/dinner.feature.ts", "typescript", 1, 'const steps: TKirejiStep = ["The table is laid"];');
		await Promise.all([server.processDocument(table), server.processDocument(applies)]);
		expect(sent.filter(({ uri }) => uri === applies.uri)).toEqual([{ uri: applies.uri, diagnostics: [] }]);
	});

	it("send the diagnostics of a document's newest text alone, where its earlier text is still being read", async () => {
		const counted: (() => void)[] = [];
		const workspaces: TWorkspaces = {
			...outsideAWorkspace,
			find: () => ({ base: "/tmp/ws", configPath: "/tmp/ws/config.json", backgroundsPath: null }),
			countFeatures: () => new Promise((resolve) => counted.push(() => resolve(1))),
		};
		const { server, sent } = serverOver([new SampleStepper()], { workspaces });
		const document = featureDocument("/tmp/ws/features/edited.feature", "not a step");
		const earlier = server.processDocument(document);
		await vi.waitFor(() => expect(counted).toHaveLength(1));
		const newest = server.processDocument(TextDocument.update(document, [{ text: "given x as 1" }], 2));
		await vi.waitFor(() => expect(counted).toHaveLength(2));
		counted[1]?.();
		await newest;
		counted[0]?.();
		await earlier;
		expect(sent).toEqual([{ uri: document.uri, diagnostics: [] }]);
	});
});

describe("the language server's completion", () => {
	it("completes the waypoint outcomes that the document, its backgrounds and the saved waypoints state, from the registry's entries", async () => {
		const world = getDefaultWorld();
		const stepper = new WayfareStepper();
		const steppers = [stepper, new SampleStepper()];
		await stepper.setWorld(world, steppers);
		registerDomains(world, [[savedDeclarationDomainDefinition]]);
		registerStepperNames(world, steppers.map(constructorName));
		world.runtime.steppers = steppers;
		openRunRegistry(world, steppers);
		// The waypoint applies once its declaration is written, which dispatch states to the step.
		stepper.steps.saveDeclaration.onWritten(
			await runAsInstance(() => stepper.saveDeclaration(['given knocks as "2"', "waypoint Knocked twice"], { in: ORIGIN_IN.call, seqPath: "0" })),
		);
		const document = featureDocument("/tmp/features/dinner.feature", `${FEATURE_HEADING.wayfare}: Cook\nwaypoint {m} is ready with given meal as m\nwaypoint {d:meal} is plated`);
		const { server, registered } = serverOver(steppers, { open: [document], world });
		await server.processDocument(featureDocument("/tmp/backgrounds/table.feature", `${FEATURE_HEADING.wayfare}: Lay\nwaypoint Table is laid`));
		await server.processDocument(document);
		const labels = (await registered[0]?.completion({ textDocument: { uri: document.uri }, position: { line: 0, character: 0 } }))?.items.map(({ label }) => label);
		expect(labels).toEqual(expect.arrayContaining(["Knocked twice", "Table is laid", "{m} is ready", "given {name} as {value}"]));
		expect(labels, "a waypoint whose outcome names a domain that no stepper registers has no parameters to declare").not.toContain("{d:meal} is plated");
		expect(labels).not.toContain("apply");
		const elsewhere = (await registered[0]?.completion({ textDocument: { uri: "file:///tmp/features/other.feature" }, position: { line: 0, character: 0 } }))?.items.map(
			({ label }) => label,
		);
		expect(elsewhere).not.toContain("{m} is ready");
	});
});

describe("the language server's hover", () => {
	it("hovers over a kireji line that applies a waypoint with the waypoint's outcome", async () => {
		const stepper = await wayfareStepper();
		const path = "/tmp/features/hover.feature.ts";
		const document = TextDocument.create(`file://${path}`, "typescript", 1, 'const steps: TKirejiStep = ["The table is laid"];');
		const { server, registered } = serverOver([stepper], { open: [document] });
		await server.processDocument(featureDocument("/tmp/backgrounds/table.feature", `${FEATURE_HEADING.wayfare}: Lay\nwaypoint The table is laid`));
		await server.processDocument(document);
		const hover = registered[0]?.hover({ textDocument: { uri: document.uri }, position: { line: 0, character: 30 } });
		expect(hover?.contents).toMatchObject({ value: expect.stringContaining("`The table is laid`") });
	});

	it("hovers over a feature's line that applies a waypoint with the waypoint's outcome, and paints that line as the call", async () => {
		const stepper = await wayfareStepper();
		const document = featureDocument("/tmp/features/dinner.feature", `${FEATURE_HEADING.wayfare}: Cook\nwaypoint dinner is ready\n\ndinner is ready`);
		const { server, registered } = serverOver([stepper], { open: [document] });
		await server.processDocument(document);
		const hover = registered[0]?.hover({ textDocument: { uri: document.uri }, position: { line: 3, character: 0 } });
		expect(hover?.contents).toMatchObject({ value: expect.stringContaining("`dinner is ready`") });
		expect(server.semanticTokens(document.uri).filter(({ line }) => line === 3)).toEqual([{ line: 3, char: 0, length: "dinner is ready".length, type: "function" }]);
	});

	it("hovers over a line of prose with what the prose step does", async () => {
		const document = featureDocument("/tmp/features/prose.feature", "The table is by the window.");
		const { server, registered } = serverOver([new Haibun()], { open: [document] });
		await server.processDocument(document);
		const hover = registered[0]?.hover({ textDocument: { uri: document.uri }, position: { line: 0, character: 0 } });
		expect(hover?.contents).toMatchObject({ value: expect.stringContaining(new Haibun().steps.prose.description) });
	});
});

describe("the language server's workspace status", () => {
	const workspace: TWorkspace = { base: "/w", configPath: "/w/config.json", backgroundsPath: "/w/backgrounds" };

	it("counts a workspace's features once per document and reads its backgrounds once", async () => {
		const workspaces = { ...outsideAWorkspace, find: vi.fn(() => workspace), backgrounds: vi.fn(() => Promise.resolve([])), countFeatures: vi.fn(() => Promise.resolve(3)) };
		const { server, statuses } = serverOver([new SampleStepper()], { workspaces });
		await server.processDocument(featureDocument("/w/features/a.feature", "given a as 1"));
		await server.processDocument(featureDocument("/w/features/b.feature", "given b as 2"));
		expect(workspaces.countFeatures).toHaveBeenCalledTimes(2);
		expect(workspaces.backgrounds).toHaveBeenCalledTimes(1);
		expect(statuses).toEqual([
			{ base: "/w", config: "/w/config.json", backgroundCount: 0, featureCount: 3, stepperCount: 1 },
			{ base: "/w", config: "/w/config.json", backgroundCount: 0, featureCount: 3, stepperCount: 1 },
		]);
	});

	it("leaves out a feature count it can't read, and logs why through the world's logger", async () => {
		const workspaces: TWorkspaces = { ...outsideAWorkspace, find: () => workspace, countFeatures: () => Promise.reject(new Error("unreadable")) };
		const { server, statuses, log } = serverOver([new SampleStepper()], { workspaces });
		await server.processDocument(featureDocument("/w/features/a.feature", "given a as 1"));
		expect(statuses[0]).not.toHaveProperty("featureCount");
		expect(log.error).toHaveBeenCalledWith(expect.stringContaining("unreadable"));
	});

	it("reports a document outside a workspace with the server's backgrounds", async () => {
		const { server, statuses } = serverOver([new SampleStepper()]);
		await server.processDocument(featureDocument("/tmp/loose.feature", "given a as 1"));
		expect(statuses).toEqual([{ base: OUTSIDE_A_WORKSPACE, config: null, backgroundCount: 0, stepperCount: 1 }]);
	});
});

describe("the language server's handlers", () => {
	it("are registered once, however many workspace statuses the server sends", async () => {
		const { server, registered, statuses } = serverOver([new SampleStepper()]);
		await server.processDocument(featureDocument("/tmp/a.feature", "given a as 1"));
		await server.processDocument(featureDocument("/tmp/b.feature", "given b as 2"));
		expect(statuses).toHaveLength(2);
		expect(registered).toHaveLength(1);
	});
});

describe("the language server's output", () => {
	let stdout: MockInstance;
	beforeEach(() => {
		stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
	});
	afterEach(() => stdout.mockRestore());

	it("writes to the world's logger and never to standard output, which carries the protocol's messages", async () => {
		const stepper = await wayfareStepper();
		const document = featureDocument("/test/feature.feature", `given foo as "bar"\ninvalid step that errors`);
		const { server, log } = serverOver([stepper, new SampleStepper()], { open: [document] });
		await server.processDocument(document);
		await server.processDocument(featureDocument("/test/backgrounds/broken.feature", "Backgrounds: missing"));
		server.semanticTokens(document.uri);
		expect(stdout).not.toHaveBeenCalled();
		expect(log.error).toHaveBeenCalledWith(expect.stringContaining("broken.feature"));
	});
});

describe("the language server's hover over a markdown document's link", () => {
	it("states what the link denotes, as the mdld area resolves it, or why it denotes nothing a reader follows", () => {
		const text = "See [the model](https://www.w3.org/TR/annotation-model/) and [the spec](../spec.md).";
		const plan = TextDocument.create("file:///repo/docs/planning/plan.md", "markdown", 1, text);
		const workspaces = { ...outsideAWorkspace, pathInCheckout: (path: string) => path.replace("/repo/", "") };
		const { registered } = serverOver([new SampleStepper()], { open: [plan], workspaces });
		const hover = (character: number) => registered[0]?.hover({ textDocument: { uri: plan.uri }, position: { line: 0, character } });
		expect(hover(6)?.contents).toMatchObject({ value: "Opens https://www.w3.org/TR/annotation-model/ outside the store" });
		expect(hover(62)?.contents).toMatchObject({ value: expect.stringMatching(/^Doesn't open: .*no persisted type identifies its records by a path/) });
		expect(hover(1)).toBeNull();
	});
});

describe("the language server's completion of a typed link", () => {
	const OVEN = { persistedAs: "Action", id: "heat-oven", title: "Heat the oven" };
	const completeAt = async (line: string, searchLinkTargets: TSearchLinkTargets, document = featureDocument("/tmp/links.feature", line)) => {
		const steppers = [new SampleStepper()];
		const world = getDefaultWorld();
		openRunRegistry(world, steppers);
		const workspaces = { ...outsideAWorkspace, pathInCheckout: (path: string) => path.replace("/repo/", "") };
		const { registered, warnings } = serverOver(steppers, { open: [document], searchLinkTargets, world, workspaces });
		const list = await registered[0]?.completion({ textDocument: { uri: document.uri }, position: { line: 0, character: line.length } });
		return { items: list?.items, list, warnings };
	};
	const newTexts = (items: CompletionItem[] | undefined) => items?.map(({ textEdit }) => textEdit && "newText" in textEdit && textEdit.newText);

	it("replaces the link's text with a link to each record the store's search finds, by its title, typed where the text states a rel", async () => {
		const drafts: TLinkDraft[] = [];
		const finds: TSearchLinkTargets = (draft) => {
			drafts.push(draft);
			return Promise.resolve({ hits: [OVEN], matched: 1 });
		};
		const mentions = await completeAt("Bake once [oven", finds);
		expect(mentions.items).toMatchObject([
			{
				label: "Heat the oven",
				filterText: "[oven",
				textEdit: { range: { start: { line: 0, character: 10 }, end: { line: 0, character: 15 } }, newText: "[Heat the oven](#Action:heat-oven)" },
			},
		]);
		const requires = await completeAt("Bake once [the oven:requires", finds);
		expect(newTexts(requires.items)).toEqual(["[Heat the oven:requires](#Action:heat-oven)"]);
		expect(drafts.map(({ words }) => words)).toEqual(["oven", "the oven"]);
	});

	it("completes a markdown document's link only as one a markdown renderer follows: a record it declares, a file's path from it, or an address", async () => {
		const spec = { ...OVEN, id: "spec", title: "Spec", url: "docs/spec.md" };
		const hits = [OVEN, { ...OVEN, id: "elsewhere", title: "Elsewhere" }, spec, { ...OVEN, id: "w", title: "W", url: "https://example.org/w" }];
		const line = '<a id="Action:heat-oven"></a> once [the oven:requires';
		const plan = TextDocument.create("file:///repo/docs/planning/plan.md", "markdown", 1, line);
		const { items } = await completeAt(line, () => Promise.resolve({ hits, matched: hits.length }), plan);
		expect(newTexts(items)).toEqual(["[Heat the oven:requires](#Action:heat-oven)", "[Spec:requires](../spec.md)", "[W:requires](https://example.org/w)"]);
	});

	it("offers a record found by its id under its id, and states where more ids start with the draft than it offers, so the editor reads again", async () => {
		const byId = { ...OVEN, id: "heat-oven-1", typed: "heat-ov" };
		const { list } = await completeAt("Bake once [heat-ov", () => Promise.resolve({ hits: [byId, OVEN], matched: 2, more: true }));
		expect(list?.isIncomplete).toBe(true);
		expect(list?.items.map(({ label, labelDetails }) => `${label} ${labelDetails?.description ?? ""}`.trim())).toEqual([`heat-oven-1 ${TYPE_MORE}`, "Heat the oven"]);
	});

	it("offers nothing where the search reads no store, and shows why once", async () => {
		const document = featureDocument("/tmp/links.feature", "Bake once [oven");
		const { registered, warnings } = serverOver([new SampleStepper()], { open: [document] });
		const at = { textDocument: { uri: document.uri }, position: { line: 0, character: "Bake once [oven".length } };
		expect((await registered[0]?.completion(at))?.items).toEqual([]);
		expect((await registered[0]?.completion(at))?.items).toEqual([]);
		expect(warnings).toEqual([NO_STORE]);
	});

	it("completes steps outside a link's text, without a search", async () => {
		const { items, warnings } = await completeAt("Bake once [oven](#Action:heat-oven) and ", readsNoStore);
		expect(items?.map(({ label }) => label)).toContain("given {name} as {value}");
		expect(warnings).toEqual([]);
	});
});
