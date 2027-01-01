/**
 * What a reader allows the agents they ask. A grant is a delegation that the page's key signs to an agent's principal and the instance records, so the page keeps no list of its own: it reads each agent with the grants in
 * force from its instance. A question carries none. Before one is sent, the page signs what the line beside Send states, where no grant in force allows it already, for the question's conversation alone.
 */
import { isUseWithin, grantAllows, statedGrant, type TStatedGrant } from "@haibun/core/lib/domains/stated-grant.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { readAction, readCeilingOf, type TAction } from "@haibun/core/lib/domains/actions.js";
import { CAVEAT_TYPE, type TUseCaveat } from "@haibun/core/lib/domains/caveats.js";
import { CONVERSATION_LABEL, NOTE_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { recordsAt } from "@haibun/core/lib/domains/resource-identity.js";
import { recordAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { ASK_PARAM, GRANTS_PARAM, SESSION_PARAM, STEPS_PARAM } from "@haibun/core/lib/conversation/domains/conversation-names.js";
import { TurnAgentSchema, type TTurnAgent } from "@haibun/core/lib/conversation/domains/conversation.js";
import type { TStepAllowed } from "@haibun/core/lib/step-stream-context.js";
import { grantLasts, type TGrantScopeName } from "../../../domains/grant-scope.js";
import { acts } from "../../domains/links.js";
import { givenToTurn, type TGivenToTurn } from "../derivations/given-to-turn.js";
import type { TGrantScope } from "../ports.js";
import type { TTurnRequest } from "./start-turn.js";

/** Where a grant is used: the conversation, by its id, and the turn that runs there, by its question's id, where one does. */
export type TGrantUse = { session: string; runs?: string | undefined };
/** What a grant allows at one address, and the step it is for alone, where it is for one. */
type TWanted = { target: string; actions: readonly TAction[]; step?: string };

/** The refusal of a question from a page that reads nothing. */
export const READS_NOTHING_REFUSAL = `a turn can't start because this page's key has no read action delegated to it. A turn needs at least ${readAction(Access.unrestricted)}. Request it from the key that delegates the page's actions.`;

/** The refusal of a grant of `step` for a turn where none runs. */
export const turnEndedRefusal = (step: string): string => `${step} can't be allowed for this turn, since the turn has ended. Allow it in the conversation instead.`;

/** What one page allows agents, over what it reads, holds and signs. */
export class AgentGrants {
	constructor(private readonly scope: TGrantScope) {}

	// A conversation whose stepper declares no step that returns an agent, such as a post in a group, acts as the page itself, which the page's own delegation bounds.
	/** The steps that read an agent and record grants to it, or undefined where a turn of the chosen conversation acts under no grant. */
	private get steps(): { agent: string; grant: string } | undefined {
		const steps = this.scope.verifiesDelegations() ? this.scope.chosen()?.steps : undefined;
		return steps?.agent === undefined || steps.grant === undefined ? undefined : { agent: steps.agent.method, grant: steps.grant.method };
	}

	/** Reads the agent that `target` names, with the grants to it in force, or undefined where its turns act under none. */
	async read(target: string): Promise<TTurnAgent | undefined> {
		const { steps } = this;
		return steps === undefined ? undefined : await this.held(target, steps.agent, {}, "agent-grants: read the agent and what it is allowed");
	}

	/** Returns what a question sent now gives its turn of `actions`, or undefined where the page reads nothing or the turn acts under no grant. */
	givenBy({ readLevel, receives }: Pick<TTurnRequest, "readLevel" | "receives">, actions: readonly string[]): TGivenToTurn | undefined {
		const ceiling = readCeilingOf([...this.scope.holds()]);
		return ceiling === undefined || this.steps === undefined ? undefined : givenToTurn({ ceiling, readLevel, receives, may: this.scope.may }, actions);
	}

	/** Returns what a question sent now to the agent of `target` has the page sign, or undefined where the page last read that grants in force in the conversation `session` allow it all. */
	signedNow(target: string, asking: Pick<TTurnRequest, "readLevel" | "receives">, session: string | null): TGivenToTurn | undefined {
		const agent = this.scope.agents.get()[target];
		const given = agent === undefined ? undefined : this.givenBy(asking, agent.actions);
		return agent === undefined || given === undefined || (session !== null && this.missing(target, agent, given, session).length === 0) ? undefined : given;
	}

	/** Records what the question `request` of the conversation `session` needs and no grant in force there allows: one grant over the instance, and one over the conversation's address where the page reads confidential records. */
	async forQuestion(request: TTurnRequest, session: string): Promise<void> {
		const agent = await this.read(request.target);
		if (agent === undefined) return;
		const given = this.givenBy(request, agent.actions);
		if (given === undefined) throw new Error(READS_NOTHING_REFUSAL);
		await this.record(request.target, agent, this.missing(request.target, agent, given, session), [this.partOf(CONVERSATION_LABEL, session)]);
	}

	/** What `given` states and no grant to `agent` in force in the conversation `session` allows. The actions of one grant don't count at the target of the other. */
	private missing(target: string, agent: TTurnAgent, given: TGivenToTurn, session: string): TWanted[] {
		const wanted: TWanted[] = [
			{ target: this.scope.origin(), actions: [readAction(given.reads), ...given.uses] as TAction[] },
			...(given.conversation ? [{ target: this.addressOf(CONVERSATION_LABEL, session), actions: [readAction(Access.confidential)] }] : []),
		];
		if (given.instructions) wanted.push({ target: this.addressOf(this.agentType, target), actions: [readAction(Access.confidential)] });
		return wanted.filter((each) => this.allowing(agent, each, { session }) === undefined);
	}

	/** Allows the agent of `target` each of `steps`, by a grant of that step alone with each action a call of it requires, for the scope `name`. Throws for the scope of a turn where none runs. */
	async allow(target: string, steps: readonly TStepAllowed[], name: TGrantScopeName, { session, runs }: TGrantUse): Promise<void> {
		const agent = await this.read(target);
		const named = steps.map(({ step }) => step).join(", ");
		if (agent === undefined) throw new Error(`${target} can't be allowed ${named}, since its turns act under no grant from this page`);
		if (name === "turn" && runs === undefined) throw new Error(turnEndedRefusal(named));
		const whole = name === "conversation" ? [this.partOf(CONVERSATION_LABEL, session)] : name === "turn" ? [this.partOf(NOTE_LABEL, String(runs))] : [];
		const wanted = steps.map(({ step, actions }) => ({ target: this.scope.origin(), actions, step }));
		await this.record(target, agent, wanted, whole, grantLasts(name));
	}

	/** Declines `steps` to the agent of `target` in the conversation `session`, so the calls of its turn that wait for them go on without them. */
	async decline(target: string, steps: readonly string[], session: string): Promise<void> {
		const declining = this.scope.chosen()?.steps.decline;
		if (declining !== undefined)
			await this.held(target, declining.method, { [STEPS_PARAM]: JSON.stringify(steps), [SESSION_PARAM]: session }, "agent-grants: decline what the agent asked for");
	}

	/** Returns the grant that allows the agent of `target` the step `allowed.step` where it is used, as the page last read it, or undefined where none does. */
	allowedBy(target: string, { step, actions }: TStepAllowed, use: TGrantUse): TStatedGrant | undefined {
		const agent = this.scope.agents.get()[target];
		return agent === undefined ? undefined : this.allowing(agent, { target: this.scope.origin(), actions, step }, use);
	}

	/** The grants to the agent of `target` in force, as the page last read them. */
	inForce(target: string): TStatedGrant[] {
		const agent = this.scope.agents.get()[target];
		return agent === undefined ? [] : this.statedBy(agent);
	}

	private statedBy(agent: TTurnAgent): TStatedGrant[] {
		return agent.grants.map(statedGrant).filter(({ expires }) => Date.parse(expires) > this.scope.clock.now());
	}

	private allowing(agent: TTurnAgent, wanted: TWanted, { session, runs }: TGrantUse): TStatedGrant | undefined {
		const wholes = [this.addressOf(CONVERSATION_LABEL, session), ...(runs === undefined ? [] : [this.addressOf(NOTE_LABEL, runs)])];
		return this.statedBy(agent).find((grant) => grantAllows(grant, wanted) && isUseWithin(grant, wholes));
	}

	/** Signs a grant of each of `wanted` under `limits` to `agent` and records them. One that states no period ends with what the page was given. */
	private async record(target: string, { controller }: TTurnAgent, wanted: readonly TWanted[], limits: readonly TUseCaveat[], lastsMs?: number): Promise<void> {
		const { steps } = this;
		if (steps === undefined || wanted.length === 0) return;
		const expires = lastsMs === undefined ? {} : { expires: new Date(this.scope.clock.now() + lastsMs).toISOString() };
		const grants = await Promise.all(
			wanted.map(({ target: at, actions, step }) =>
				this.scope.delegate({
					controller,
					wanted: [...actions],
					target: at,
					limits: step === undefined ? limits : [{ type: CAVEAT_TYPE.step, step: [step] }, ...limits],
					...expires,
				}),
			),
		);
		await this.held(target, steps.grant, { [GRANTS_PARAM]: JSON.stringify(grants) }, "agent-grants: record what the reader allows the agent");
	}

	/** Calls `method` for the agent of `target`, and holds the agent it returns. */
	private async held(target: string, method: string, params: Record<string, string>, why: string): Promise<TTurnAgent> {
		const agent = await this.scope.conduit().follow(acts(method, { [ASK_PARAM.model]: target, ...params }), why, TurnAgentSchema);
		this.scope.agents.set({ ...this.scope.agents.get(), [target]: agent });
		return agent;
	}

	/** The type of the record that states an agent, which is the type of the chosen conversation's targets. */
	private get agentType(): string {
		const type = this.scope.chosen()?.targetType;
		if (type === undefined) throw new Error("the page has chosen no conversation, so it can't name the record of an agent");
		return type;
	}

	private addressOf(label: string, id: string): string {
		return recordAddress(recordsAt(this.scope.origin()), label, id);
	}

	private partOf(label: string, id: string): TUseCaveat {
		return { type: CAVEAT_TYPE.partOf, partOf: this.addressOf(label, id) };
	}
}
