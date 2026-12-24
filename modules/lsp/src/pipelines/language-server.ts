/**
 * The language server: it resolves each document the editor opens or changes against actuality's steppers and the
 * backgrounds of the document's workspace, sends the document's diagnostics, and holds the steps it resolved, which its
 * hover and its semantic tokens read. A background document's change registers its waypoints again and validates every
 * other open document.
 */
import { TextDocumentSyncKind, type Diagnostic, type InitializeResult } from "vscode-languageserver/node.js";
import type { TextDocument } from "vscode-languageserver-textdocument";
import type { AStepper } from "@haibun/core/lib/astepper.js";
import type { TExpandedFeature, TExpandedLine, TFeature } from "@haibun/core/lib/actuality.js";
import { isUnresolved } from "@haibun/core/lib/steps/domains/stepper.js";
import { runRegistry } from "@haibun/core/lib/step-registry.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { featureLineRefusal, Resolver } from "@haibun/core/lib/actuality/pipelines/resolver.js";
import { expand } from "@haibun/core/lib/domains/features.js";
import { errorDetail, getActionable } from "@haibun/core/lib/domains/util.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { OUTSIDE_A_WORKSPACE, TOKEN_TYPES, type TPlacedStep, type TToken, type TWorkspaceStatus } from "../domains/lsp.js";
import { completionItems, linkCompletionItem } from "../derivations/completion.js";
import { linkDraft, type TLinkDraft, type TLinkHit } from "@haibun/core/lib/mdld/domains/typed-links.js";
import { TYPE_MORE } from "@haibun/core/lib/domains/link-completion.js";
import { linkVocabularyFor } from "@haibun/core/lib/domains.js";
import type { CompletionList, Position } from "vscode-languageserver/node.js";
import { backgroundNotFound, inBackgrounds, unresolvedLine, unresolvedString } from "../derivations/diagnostics.js";
import { fileNameOf, isBackgroundPath, isMarkdown, isTypeScript, namesKirejiType, pathOf, samePath } from "../derivations/documents.js";
import { declaredKeys, documentHref, resolvedLink, type TDocumentAt } from "@haibun/core/lib/mdld/derivations/link-resolution.js";
import { hoverOf, linkHoverOf, stepAt } from "../derivations/hover.js";
import { linkAt } from "@haibun/core/lib/mdld/derivations/markdown.js";
import { kirejiLines } from "../derivations/kireji-lines.js";
import { classifyDocument } from "../derivations/semantic-tokens.js";
import type { TLspHandlers, TLspLog, TLspPorts, TWorkspace } from "../ports.js";

/** The capabilities the server states to the editor: full document sync, completion, hover and semantic tokens. */
const CAPABILITIES: InitializeResult = {
	capabilities: {
		textDocumentSync: TextDocumentSyncKind.Full,
		completionProvider: { resolveProvider: true },
		hoverProvider: true,
		semanticTokensProvider: { legend: { tokenTypes: [...TOKEN_TYPES], tokenModifiers: [] }, full: true },
	},
};
const FEATURE_EXTENSION = ".feature";

/** A stepper that selects the waypoints a document's lines apply: WayfareStepper. */
type TResolvesFeatures = AStepper & { startFeatureResolution(path: string): void };
/** A stepper that holds the backgrounds' waypoints: WayfareStepper. */
type THoldsBackgroundRules = AStepper & { forgetBackgroundRules(): void };
/** An expanded line's number, which expansion states for each line of a feature and of a background it includes. */
function lineNumberOf({ lineNumber, line, feature }: TExpandedLine): number {
	if (lineNumber === undefined) throw new Error(`the line "${line}" of ${feature.path} has no line number after expansion, so a problem on it can't be shown at its place`);
	return lineNumber;
}

const resolvesFeatures = (stepper: AStepper): stepper is TResolvesFeatures => "startFeatureResolution" in stepper;
const holdsBackgroundRules = (stepper: AStepper): stepper is THoldsBackgroundRules => "forgetBackgroundRules" in stepper;

type TLanguageServerContext = {
	ports: TLspPorts;
	/** The world, whose step registry completion lists. */
	world: TWorld;
	steppers: AStepper[];
	/** The backgrounds a document outside a workspace resolves against, which a background document's change replaces. */
	backgrounds: TFeature[];
	log: TLspLog;
};

/** The completions where none is offered. */
const NO_COMPLETIONS: CompletionList = { isIncomplete: false, items: [] };

export class LanguageServer {
	readonly #ports: TLspPorts;
	readonly #world: TWorld;
	readonly #steppers: AStepper[];
	readonly #log: TLspLog;
	#backgrounds: TFeature[];
	/** Each workspace's backgrounds, by its base, once read. */
	readonly #workspaceBackgrounds = new Map<string, TFeature[]>();
	/** Each document's resolved steps, by its path, which its hover and its semantic tokens read. */
	readonly #placed = new Map<string, TPlacedStep[]>();
	/** Why the last search for a link's targets read nothing, which the editor's user was shown. */
	#unread: string | undefined;

	constructor({ ports, world, steppers, backgrounds, log }: TLanguageServerContext) {
		this.#ports = ports;
		this.#world = world;
		this.#steppers = steppers;
		this.#backgrounds = backgrounds;
		this.#log = log;
	}

	/** Registers each handler with the editor's connection, once, and starts reading its messages. */
	listen(): void {
		const handlers: TLspHandlers = {
			initialize: () => CAPABILITIES,
			// A step another process runs isn't listed: the editor completes the steps this process resolves. The document's
			// resolution starts first, so the waypoints it states complete beside the backgrounds' and the saved ones.
			// Within a typed link's text, the editor completes the records of the running instance's store the link can name. A markdown
			// document holds no steps, and its links are ones a markdown renderer follows.
			completion: ({ textDocument, position }) => {
				const document = this.#ports.connection.document(textDocument.uri);
				const before = document?.getText({ start: { line: position.line, character: 0 }, end: position });
				const draft = before === undefined ? undefined : linkDraft(before, linkVocabularyFor(this.#world.domains));
				const at = document === undefined ? undefined : this.#documentAt(document);
				if (before !== undefined && draft !== undefined) return this.#linkCompletions(draft, position, before.slice(draft.from), at);
				if (document !== undefined && isMarkdown(document.languageId, pathOf(textDocument.uri))) return Promise.resolve(NO_COMPLETIONS);
				this.#startResolution(pathOf(textDocument.uri));
				const local = runRegistry(this.#world)
					.list()
					.filter((tool) => tool.transport === "local");
				return Promise.resolve({ isIncomplete: false, items: local.flatMap((tool) => completionItems(tool.descriptor, tool.stepDef)) });
			},
			hover: ({ textDocument, position }) => {
				const document = this.#ports.connection.document(textDocument.uri);
				const at = document === undefined ? undefined : this.#documentAt(document);
				if (document !== undefined && at !== undefined) {
					const link = linkAt(document.getText(), position.line, position.character);
					return link === undefined ? null : linkHoverOf(resolvedLink(link.href, linkVocabularyFor(this.#world.domains), at));
				}
				const placed = this.#placed.get(pathOf(textDocument.uri));
				const step = placed === undefined ? undefined : stepAt(placed, position.line, position.character);
				return step === undefined ? null : hoverOf(step);
			},
			semanticTokens: (uri) => this.semanticTokens(uri).map(({ type, ...span }) => ({ ...span, typeIndex: TOKEN_TYPES.indexOf(type) })),
			changed: (document) => void this.processDocument(document),
		};
		this.#ports.connection.listen(handlers);
	}

	/** A markdown document as its links are read: its path from the top of its checkout, from which the running instance names a file, and
	 *  the records its anchors declare. Undefined for any other document, or one outside a checkout. */
	#documentAt(document: TextDocument): Pick<TDocumentAt, "path" | "declared"> | undefined {
		const path = pathOf(document.uri);
		const inCheckout = isMarkdown(document.languageId, path) ? this.#ports.workspaces.pathInCheckout(path) : undefined;
		return inCheckout === undefined ? undefined : { path: inCheckout, declared: declaredKeys(document.getText()) };
	}

	/** The records the running instance's store holds that the link `typed` up to `cursor` can name. Where more ids start with the draft than
	 *  it offers, each record offered by its id states `TYPE_MORE`, and the list is incomplete, so the editor reads it again as its user types
	 *  more. Where the search reads none, the editor's user is shown why, once for each reason, and nothing is offered. In a markdown
	 *  document `at`, a record is offered only by a link a markdown renderer follows (`documentHref`), so a completion doesn't write a link
	 *  the document's reading refuses. */
	async #linkCompletions(draft: TLinkDraft, cursor: Position, typed: string, at: Pick<TDocumentAt, "path" | "declared"> | undefined): Promise<CompletionList> {
		const read = await this.#ports.searchLinkTargets(draft);
		if ("unread" in read) {
			if (read.unread !== this.#unread) this.#ports.connection.showWarning(read.unread);
			this.#unread = read.unread;
			return NO_COMPLETIONS;
		}
		this.#unread = undefined;
		const moreOf = (hit: TLinkHit) => (read.more === true && hit.typed !== undefined ? { labelDetails: { description: TYPE_MORE } } : {});
		const items = read.hits.flatMap((hit) => {
			const href = at === undefined ? undefined : documentHref(hit, at);
			return at !== undefined && href === undefined ? [] : [{ ...linkCompletionItem(draft, hit, cursor, typed, href), ...moreOf(hit) }];
		});
		return { isIncomplete: read.more === true, items };
	}

	/** The steps a document resolved, by its path, where it was processed. */
	placedSteps(path: string): TPlacedStep[] | undefined {
		return this.#placed.get(path);
	}

	/** The tokens a document paints: its resolved steps as calls with their arguments, and a `.feature`'s unresolved capitalized lines as prose. */
	semanticTokens(uri: string): TToken[] {
		const document = this.#ports.connection.document(uri);
		const path = pathOf(uri);
		if (document === undefined || isMarkdown(document.languageId, path)) return [];
		const stepsByLine = new Map<number, TPlacedStep[]>();
		const held = this.#placed.get(path);
		for (const placed of held === undefined ? [] : held) {
			const lineNumber = placed.step.source?.lineNumber;
			if (lineNumber === undefined) continue;
			const onLine = stepsByLine.get(lineNumber);
			if (onLine === undefined) stepsByLine.set(lineNumber, [placed]);
			else onLine.push(placed);
		}
		this.#startResolution(path);
		const resolver = this.#resolver([]);
		return classifyDocument({
			lines: document.getText().split("\n"),
			stepsByLine,
			prosePaintsAsComment: path.endsWith(FEATURE_EXTENSION),
			resolveStatement: (statement) => {
				// A nested statement that doesn't resolve paints as a plain argument.
				if (resolver === undefined) return undefined;
				try {
					return resolver.findSingleStepAction(statement);
				} catch {
					return undefined;
				}
			},
		});
	}

	/** Resolves a document, holds the steps it resolved, and sends its diagnostics. */
	async processDocument(document: TextDocument): Promise<void> {
		const text = document.getText();
		const path = pathOf(document.uri);
		if (isMarkdown(document.languageId, path)) return this.#ports.connection.sendDiagnostics(document.uri, []);
		if (isTypeScript(document.languageId, path, text)) return this.#processKireji(document, path, text);
		const { version } = document;
		const isBackground = this.#updateBackgrounds(path, text);
		// A background's change validates every other open document, in a later turn, so a validation doesn't recurse within this one.
		if (isBackground) this.#ports.clock.later(() => this.#revalidateAllBut(path));
		// A background resolves without backgrounds: its own waypoints were registered from its current text.
		const backgrounds = isBackground ? [] : await this.#backgroundsFor(path);
		// An edit changes the document the connection holds, and is processed itself, so an earlier text's problems aren't sent after a later one's. The
		// steppers hold the rules of one document at a time, so nothing from here on waits.
		if (document.version !== version) return;
		const feature: TFeature = { base: "", path, name: path, content: text };
		const expansion = this.#expanded(feature, backgrounds);
		if ("refusal" in expansion) {
			this.#placed.delete(path);
			this.#ports.connection.sendDiagnostics(document.uri, [expansion.refusal]);
			return;
		}
		this.#startResolution(path);
		const resolver = new Resolver(this.#steppers, backgrounds);
		if (resolver.backgroundWarnings.length > 0) this.#log.warn(`[LspStepper] a background line of ${path} doesn't resolve: ${JSON.stringify(resolver.backgroundWarnings)}`);
		const { steps, stated, errors } = resolver.findFeatureStepsTolerant(expansion.feature);
		// A line of a wayfare and a universal rule paint as the step they state, though they don't run where the feature reaches them. One that doesn't
		// resolve is a problem, as a line that runs is.
		const statedSteps = stated.map((featureLine) => ({
			featureLine,
			step: resolver.statementOfLine(getActionable(featureLine.line), { path: featureLine.feature.path, lineNumber: featureLine.lineNumber }, []),
		}));
		// The document's own lines hold its steps. A background's line is numbered within the background's file.
		this.#placed.set(
			path,
			[...steps, ...statedSteps.map(({ step }) => step)].flatMap((step) => (step.source?.path === path && !isUnresolved(step) ? [{ step }] : [])),
		);
		const problems = [
			...errors.map(({ featureLine, error }) => ({ featureLine, reason: error.message })),
			...statedSteps.flatMap(({ featureLine, step }) => (isUnresolved(step) ? [{ featureLine, reason: step.action.step.description }] : [])),
		];
		const unresolved = problems.map(({ featureLine, reason }) =>
			featureLine.feature === feature
				? unresolvedLine(lineNumberOf(featureLine), featureLine.line, reason)
				: inBackgrounds(text, featureLineRefusal(featureLine.feature.path, featureLine.lineNumber, reason)),
		);
		this.#ports.connection.sendDiagnostics(document.uri, unresolved);
	}

	/** The feature with the backgrounds its Backgrounds: lines name, or an error on the Backgrounds: line where a background it names isn't found. */
	#expanded(feature: TFeature, backgrounds: TFeature[]): { feature: TExpandedFeature } | { refusal: Diagnostic } {
		try {
			return { feature: itemAt(expand({ features: [feature], backgrounds }), 0) };
		} catch (e) {
			return { refusal: backgroundNotFound(feature.content, errorDetail(e)) };
		}
	}

	/** Resolves each step line a kireji document writes, and sends an error for each line that doesn't resolve to one step.
	 *  A TypeScript document that doesn't name a kireji type isn't a feature, and its diagnostics are cleared. */
	#processKireji(document: TextDocument, path: string, text: string): void {
		if (!namesKirejiType(text)) {
			this.#ports.connection.sendDiagnostics(document.uri, []);
			return;
		}
		this.#startResolution(path);
		const resolver = new Resolver(this.#steppers, []);
		const placed: TPlacedStep[] = [];
		const diagnostics: Diagnostic[] = [];
		for (const line of kirejiLines(path, text)) {
			const start = document.positionAt(line.offset);
			try {
				const step = resolver.parsedStep(line.text, { lineNumber: start.line + 1, path }, [0]);
				placed.push({ step, startOffset: start.character, length: line.end - line.offset });
				this.#log.debug(`[LspStepper] "${line.text}" resolves to ${step.action.actionName}`);
			} catch (err) {
				diagnostics.push(unresolvedString({ start, end: document.positionAt(line.end) }, errorDetail(err)));
			}
		}
		this.#placed.set(path, placed);
		this.#ports.connection.sendDiagnostics(document.uri, diagnostics);
	}

	/** Where `path` is a background, holds its current text as the background and registers every background's waypoints again. */
	#updateBackgrounds(path: string, content: string): boolean {
		const held = this.#backgrounds.some((background) => samePath(pathOf(background.path), path));
		if (!isBackgroundPath(path) && !held) return false;
		// The list holds one current version of each background.
		this.#backgrounds = [...this.#backgrounds.filter((background) => !samePath(pathOf(background.path), path)), { base: "", name: fileNameOf(path), path, content }];
		for (const stepper of this.#steppers) if (holdsBackgroundRules(stepper)) stepper.forgetBackgroundRules();
		// Each background's resolution registers its waypoints, in the list's order.
		const resolver = new Resolver(this.#steppers, []);
		for (const background of this.#backgrounds) {
			try {
				resolver.findFeatureStepsTolerant(itemAt(expand({ features: [background], backgrounds: [] }), 0));
			} catch (e) {
				this.#log.error(`[LspStepper] the background ${background.name} doesn't parse, so its waypoints aren't registered: ${errorDetail(e)}`);
			}
		}
		return true;
	}

	/** The backgrounds a document resolves against, and the status of its workspace sent to the editor: a document outside a
	 *  workspace, or in one without a backgrounds directory, resolves against the server's backgrounds. */
	async #backgroundsFor(path: string): Promise<TFeature[]> {
		const workspace = this.#ports.workspaces.find(path);
		if (workspace === undefined) {
			this.#sendWorkspaceInfo({ base: OUTSIDE_A_WORKSPACE, config: null, backgroundCount: this.#backgrounds.length });
			return this.#backgrounds;
		}
		const backgrounds = await this.#workspaceBackgroundsOf(workspace);
		const featureCount = await this.#countFeatures(workspace.base);
		this.#sendWorkspaceInfo({ base: workspace.base, config: workspace.configPath, backgroundCount: backgrounds.length, ...(featureCount === undefined ? {} : { featureCount }) });
		return backgrounds;
	}

	/** A workspace's backgrounds, read once and held by its base. A workspace whose backgrounds don't load resolves against the server's. */
	async #workspaceBackgroundsOf({ base, backgroundsPath }: TWorkspace): Promise<TFeature[]> {
		if (backgroundsPath === null) return this.#backgrounds;
		const held = this.#workspaceBackgrounds.get(base);
		if (held !== undefined) return held;
		try {
			const read = await this.#ports.workspaces.backgrounds(backgroundsPath);
			this.#workspaceBackgrounds.set(base, read);
			return read;
		} catch (e) {
			this.#log.error(`[LspStepper] the backgrounds at ${backgroundsPath} don't load, so the document resolves against the server's backgrounds: ${errorDetail(e)}`);
			return this.#backgrounds;
		}
	}

	/** How many features a workspace holds, or undefined where they can't be counted, which the status then leaves out. */
	async #countFeatures(base: string): Promise<number | undefined> {
		try {
			return await this.#ports.workspaces.countFeatures(base);
		} catch (e) {
			this.#log.error(`[LspStepper] the features of ${base} can't be counted, so the workspace status leaves out a feature count: ${errorDetail(e)}`);
			return undefined;
		}
	}

	#sendWorkspaceInfo(status: TWorkspaceStatus): void {
		this.#ports.connection.sendWorkspaceInfo({ ...status, stepperCount: this.#steppers.length });
	}

	#revalidateAllBut(path: string): void {
		for (const document of this.#ports.connection.documents()) if (pathOf(document.uri) !== path) void this.processDocument(document);
	}

	/** Starts each stepper's resolution of the document: WayfareStepper then holds this document's waypoints and the backgrounds'. */
	#startResolution(path: string): void {
		for (const stepper of this.#steppers) if (resolvesFeatures(stepper)) stepper.startFeatureResolution(path);
	}

	/** A resolver over the steppers and backgrounds, or undefined where one can't be made, which leaves nested statements painted as arguments. */
	#resolver(backgrounds: TFeature[]): Resolver | undefined {
		try {
			return new Resolver(this.#steppers, backgrounds);
		} catch (e) {
			this.#log.error(`[LspStepper] a resolver can't be made, so nested statements are highlighted as plain arguments: ${errorDetail(e)}`);
			return undefined;
		}
	}
}
