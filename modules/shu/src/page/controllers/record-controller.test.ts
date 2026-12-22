import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { describe, it, expect } from "vitest";
import { declareSpec } from "../../test/catalog-fixture.js";
import { STORED_TYPE_PROP } from "../../domains/elements.js";
import { extractBodyLiterals, extractFieldEntries, idOf, instanceLabel, isVisibleKey, recordTime } from "./record-controller.js";
import { isReferenceEdge, NO_RECORD_ID_REFUSAL, SPA_PROPS } from "../derivations/record-fields.js";

/** A type whose id and title field names don't match another type's fields. Only its declaration resolves them. */
const CONCEPT = { type: "Concept", idField: "conceptId", titleField: "title" } as const;
/** A type titled by the record that its edge names. */
const VERDICT = { type: "Verdict", idField: "id", edge: "checked" } as const;

// The catalog declares each type's relations, which isVisibleKey reads.
declareSpec({
	types: ["Email", "SeqPath", CONCEPT.type, VERDICT.type],
	idFields: { Email: "messageId", SeqPath: "id", [CONCEPT.type]: CONCEPT.idField, [VERDICT.type]: VERDICT.idField },
	rels: {
		Email: {
			messageId: "identifier",
			subject: "name",
			from: "attributedTo",
			to: "addressedTo",
			folder: "groupedAs",
			account: "groupedAs",
			body: "content",
			bodyHtml: "content",
			bodyMarkdown: "content",
			accessLevel: "accessLevel",
		},
		// A SeqPath's stepText carries the `content` rel (body presentation): the literal-body case extractBodyLiterals covers.
		SeqPath: { id: "identifier", stepText: "content", actionStatus: "actionStatus", generatedAtTime: "generatedAtTime" },
		[CONCEPT.type]: { [CONCEPT.idField]: "identifier", [CONCEPT.titleField]: "name" },
		[VERDICT.type]: { [VERDICT.idField]: "identifier" },
	},
	edgeRanges: { Email: { hasBody: ["Body"], inReplyTo: ["Email"] }, [VERDICT.type]: { [VERDICT.edge]: [CONCEPT.type] } },
	queryable: { Email: ["subject", "from", "folder"] },
	validTimeFields: { Email: "dateReceived" },
	ui: {},
	titledBy: { [CONCEPT.type]: { key: CONCEPT.titleField, through: false }, [VERDICT.type]: { key: VERDICT.edge, through: true } },
});

describe("a record's id and title", () => {
	const concept = { "@type": CONCEPT.type, [CONCEPT.idField]: "c-1", [CONCEPT.titleField]: "Watershed" };

	it("resolves both from the fields its type declares", () => {
		expect(idOf(concept)).toBe("c-1");
		expect(instanceLabel(concept)).toBe("Watershed");
	});

	describe("a record's creation time", () => {
		it("reads the field declared by its type without a component base", () => {
			const generatedAtTime = "2026-11-30T12:00:00Z";
			expect(recordTime({ generatedAtTime }, "SeqPath")).toBe(Date.parse(generatedAtTime));
		});

		it("returns null when the type or record doesn't declare a time", () => {
			expect(recordTime({ generatedAtTime: "2026-11-30T12:00:00Z" }, "UnknownLabel")).toBeNull();
			expect(recordTime({}, "SeqPath")).toBeNull();
		});
	});

	it("titles a record its type titles by an edge by the title of the record the edge points at, and by its id without one", () => {
		const verdict = { "@type": VERDICT.type, [VERDICT.idField]: "v-1" };
		const linked = (edge: string) => (edge === VERDICT.edge ? instanceLabel(concept) : undefined);
		expect(instanceLabel(verdict, linked)).toBe("Watershed");
		expect(instanceLabel(verdict, () => undefined)).toBe("v-1");
		expect(instanceLabel(verdict)).toBe("v-1");
	});

	it("reads the id from the record's @id where it carries one", () => {
		expect(idOf({ ...concept, "@id": recordIri(CONCEPT.type, "c-2") })).toBe("c-2");
	});

	it("rejects a record that doesn't carry an @id or its declared id field", () => {
		expect(() => idOf({ "@type": CONCEPT.type, [CONCEPT.titleField]: "Watershed" })).toThrow(NO_RECORD_ID_REFUSAL);
	});
});

describe("isVisibleKey", () => {
	it("hides projection-internal keys (`_*`, `@*`)", () => {
		expect(isVisibleKey("_label")).toBe(false);
		expect(isVisibleKey("@id")).toBe(false);
		expect(isVisibleKey("@type")).toBe(false);
	});

	it("hides SPA artifacts", () => {
		expect(SPA_PROPS.has(STORED_TYPE_PROP)).toBe(true);
		expect(isVisibleKey(STORED_TYPE_PROP)).toBe(false);
	});

	it("hides keys whose name is itself a body-presentation rel (covers inlined edges like hasBody)", () => {
		expect(isVisibleKey("hasBody")).toBe(false);
		expect(isVisibleKey("hasBody", "Email")).toBe(false);
	});

	it("hides keys whose name is itself a governance-presentation rel (covers inlined accessLevel)", () => {
		expect(isVisibleKey("accessLevel")).toBe(false);
		expect(isVisibleKey("accessLevel", "Email")).toBe(false);
	});

	it("hides label-rels with body presentation (Email's body field carries the `content` rel)", () => {
		expect(isVisibleKey("body", "Email")).toBe(false);
		expect(isVisibleKey("bodyHtml", "Email")).toBe(false);
		expect(isVisibleKey("bodyMarkdown", "Email")).toBe(false);
	});

	it("shows ordinary domain fields (subject, from)", () => {
		expect(isVisibleKey("subject", "Email")).toBe(true);
		expect(isVisibleKey("from", "Email")).toBe(true);
	});

	it("shows unknown keys when label is unknown, fail open, not closed", () => {
		expect(isVisibleKey("subject")).toBe(true);
		expect(isVisibleKey("subject", "UnknownLabel")).toBe(true);
	});
});

describe("isReferenceEdge", () => {
	it("excludes body-presentation edges (hasBody)", () => {
		expect(isReferenceEdge("hasBody")).toBe(false);
	});

	it("excludes governance-presentation edges (accessLevel)", () => {
		expect(isReferenceEdge("accessLevel")).toBe(false);
	});

	it("includes ordinary navigational edges (inReplyTo, attachment)", () => {
		expect(isReferenceEdge("inReplyTo")).toBe(true);
		expect(isReferenceEdge("attachment")).toBe(true);
	});
});

describe("extractFieldEntries", () => {
	const emailWithInlinedBodies = {
		"@id": recordIri("Email", "abc@example.com"),
		"@type": "Email",
		_label: "Email",
		messageId: "abc@example.com",
		subject: "Re: tia test",
		from: "reader@example.com",
		to: ["dev@example.com"],
		folder: "INBOX",
		account: "work",
		accessLevel: "private",
		seqPath: "0.1.2.26.1",
		hasBody: [{ "@id": recordIri("Body", "body-abc-default-text-plain"), "@type": "Body", id: "body-abc-default-text-plain", content: "moocoo", mediaType: "text/plain" }],
	};

	it("does NOT include hasBody as a field entry, even when it leaks back as a string", () => {
		const fields = extractFieldEntries(emailWithInlinedBodies, "Email");
		expect(fields.hasBody).toBeUndefined();
	});

	it("does NOT include hasBody when stored as a bare string id (the user-reported regression)", () => {
		const cursed = { ...emailWithInlinedBodies, hasBody: "body-abc-default-text-plain" };
		const fields = extractFieldEntries(cursed, "Email");
		expect(fields.hasBody).toBeUndefined();
	});

	it("does NOT include accessLevel, governance bucket is rendered elsewhere", () => {
		const fields = extractFieldEntries(emailWithInlinedBodies, "Email");
		expect(fields.accessLevel).toBeUndefined();
	});

	it("does NOT include body / bodyHtml / bodyMarkdown, content rels render in the iframe", () => {
		const cursed = { ...emailWithInlinedBodies, body: "plain text", bodyHtml: "<p>html</p>", bodyMarkdown: "*md*" };
		const fields = extractFieldEntries(cursed, "Email");
		expect(fields.body).toBeUndefined();
		expect(fields.bodyHtml).toBeUndefined();
		expect(fields.bodyMarkdown).toBeUndefined();
	});

	it("does NOT include vertexLabel, _label, @id, @type", () => {
		const fields = extractFieldEntries(emailWithInlinedBodies, "Email");
		expect(fields.vertexLabel).toBeUndefined();
		expect(fields._label).toBeUndefined();
		expect(fields["@id"]).toBeUndefined();
		expect(fields["@type"]).toBeUndefined();
	});

	it("DOES include subject, from, folder, account, seqPath", () => {
		const fields = extractFieldEntries(emailWithInlinedBodies, "Email");
		expect(fields.subject).toBe("Re: tia test");
		expect(fields.from).toBe("reader@example.com");
		expect(fields.folder).toBe("INBOX");
		expect(fields.account).toBe("work");
		expect(fields.seqPath).toBe("0.1.2.26.1");
	});

	it("turns a string array into an array of strings", () => {
		const fields = extractFieldEntries(emailWithInlinedBodies, "Email");
		expect(fields.to).toEqual(["dev@example.com"]);
	});
});

describe("extractBodyLiterals", () => {
	it("extracts a literal body-presentation field via its label rel (a SeqPath's stepText → content)", () => {
		const seq = { id: "0.1.2", stepText: "create widget {widget}", actionStatus: "passed" };
		expect(extractBodyLiterals(seq, "SeqPath")).toEqual({ stepText: "create widget {widget}" });
	});

	it("extracts a field whose NAME is itself a body rel (content), even without a label", () => {
		expect(extractBodyLiterals({ content: "inline text" })).toEqual({ content: "inline text" });
	});

	it("excludes ordinary fields, summary/governance rels, and linked hasBody arrays", () => {
		const email = { subject: "hi", accessLevel: "private", hasBody: [{ id: "b", content: "c", mediaType: "text/plain" }] };
		expect(extractBodyLiterals(email, "Email")).toEqual({});
	});

	it("excludes projection-internal keys and empty values", () => {
		expect(extractBodyLiterals({ _x: "a", "@id": "b", stepText: "" }, "SeqPath")).toEqual({});
	});
});
