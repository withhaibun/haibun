/**
 * The names of the contract of a conversation with a model: the domains of its steps, the parameters of the steps that send a
 * turn, read a session and keep a file, and the superclass of its models' type. A page finds the steps by these names without
 * the schemas of a session.
 */
import { hbnTerm } from "../../domains/vocabularies.js";

/** The domains of a conversation's steps. */
export const CONVERSATION_DOMAIN = {
	/** What a turn sends beside its words: the envelope of its records, view and session. */
	QUESTION: "conversation-question",
	/** A model's response, which a turn streams. */
	RESPONSE: "conversation-response",
	/** A session's turns, read back. */
	SESSION: "conversation-session",
	/** The sessions a store holds. */
	SESSIONS: "conversation-sessions",
	/** An agent that a question may name, with the principal that a grant to it names. */
	AGENT: "conversation-agent",
	/** The delegations that the asker signed to an agent, each for what they allow it. */
	GRANTS: "conversation-grants",
	/** The steps an agent asks its asker for, or that an asker declines to allow it. */
	STEPS: "conversation-steps",
	/** The record a file a person adds to a question is kept as. */
	FILE: "conversation-file",
} as const;

/** The parameters of the step that sends a turn: the model, the words, and the question. The question states the level its records are read at, within the level of its call. */
export const ASK_PARAM = { model: "target", prompt: "prompt", question: "context" } as const;
/** The parameter of the step that records the grants the asker signed to an agent, beside the model that names the agent. */
export const GRANTS_PARAM = "grants";
/** The parameter of the step that declines steps an agent asked for. The model and the session beside it name the agent and the conversation. */
export const STEPS_PARAM = "steps";
/** The parameter of the step that reads a session: the session, named by its Conversation. */
export const SESSION_PARAM = "session";
/** The parameters of the step that keeps a question's file: its bytes as a data: URL, and its name. */
export const FILE_PARAM = { file: "file", name: "name" } as const;

/** The class that the type of a conversation's targets states itself a kind of: a client finds each such type by it, a model's or a
 *  group's. */
export const CONVERSATION_MODEL_CLASS = hbnTerm("ConversationModel");
/** The rel of the call each record of a conversation target type offers (`topology.links`), which names the step that sends it a turn.
 *  A client sends a turn to a target through the step its type's link names, and reads its sessions through that step's stepper. */
export const CONVERSATION_LINK = "converse";
