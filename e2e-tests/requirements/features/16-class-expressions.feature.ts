import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { DL_SYMBOL } from "@haibun/core/lib/records/domains/axioms.js";
import { REFUSED_CONSTRUCTS, unknownClassRefusal } from "@haibun/core/lib/records/derivations/class-expression.js";

const { feature, scenario } = withAction(new Haibun());

/** The validation of a line that names a class expression. */
const validated = (line: string) => `validate step "${line}"`;

export const features: TKirejiExport = {
	"Class expressions": [
		feature({ feature: "Class expressions" }),
		`A claim states what holds, and the reasoner proves it over the ontology and the records, open world, by the [Open-World Assumption](https://www.w3.org/TR/owl2-primer/), with the verdicts of Belnap's [four-valued logic](https://plato.stanford.edu/entries/logic-manyvalued/): a membership, a subsumption and an existence. A claim the records don't prove is unknown, which isn't false, so the claim fails closed. A class expression is Manchester syntax in the fragment OWL 2 RL evaluates for a query, and the reasoner returns the records it entails, open world. A line resolves only where its expression is in that fragment and names the ontology's classes and properties in their direction. Each refusal names the construct or the name, the reason and the form to write.`,

		scenario({ scenario: "A record is a member of its type's class" }),
		"A step's record is an individual of the class SeqPath.",
		'given steps as individuals of "SeqPath"',
		"individual steps.members.0 is a SeqPath",

		scenario({ scenario: "A subsumption holds where the ontology entails it" }),
		"A step that is part of a step is a step, by the intersection alone; a step isn't entailed a principal, and a standard doesn't state an activity and an agent disjoint, so that claim is unknown and fails closed.",
		"every SeqPath and isPartOf some SeqPath is a SeqPath",
		"given principals as unknown whether every SeqPath is a Principal",
		"Its refusal states the verdict and the subsumption K doesn't entail and doesn't contradict.",
		'variable principals.verdict is "unknown"',
		'variable principals.witness.sub is "SeqPath"',
		'variable principals.witness.sup is "Principal"',

		scenario({ scenario: "A claim K contradicts is refuted, with the axioms of its contradiction" }),
		"A step is a PROV activity and a note a PROV entity, which PROV-O states disjoint, so the reasoner entails that a step isn't a note by the rule cax-dw of OWL 2 RL. The refusal names the standard's axiom, the superclasses the types declare and the record's type, as its record's entailment does in its why.",
		'given steps as individuals of "SeqPath"',
		"given note as not that individual steps.members.0 is a Note",
		'variable note.verdict is "refuted"',
		'variable note.witness.individual.persistedAs is "SeqPath"',
		'variable note.witness.statedBy.title is "PROV-O"',
		"A subsumption a member of the narrower expression refutes holds that member as its witness.",
		"given notes as not that every SeqPath is a Note",
		'variable notes.verdict is "refuted"',
		'variable notes.witness.members.0.persistedAs is "SeqPath"',

		scenario({ scenario: "A type's declaration states a disjointness a standard vocabulary doesn't, which refutes a claim and is cited as that declaration's" }),
		"A type a feature declares names the types it doesn't share a record with; the OWL export writes it as owl:disjointWith, annotated with the feature that declared it, so a refused claim's witness cites the declaration rather than a vocabulary.",
		"declare type Ticket by id, with name, disjoint with SeqPath, stored at confidential",
		'given steps as individuals of "SeqPath"',
		"given ticket as not that individual steps.members.0 is a Ticket",
		"The witness cites the origin of the declaration, the feature's step that states it.",
		'variable ticket.witness.statedBy.origin.path is "./features/16-class-expressions.feature.ts"',
		"A declaration that names a type that isn't declared is refused, naming the field to correct.",
		"given refused as unknown whether declare type Booking by id, with name, disjoint with Nonesuch, stored at confidential",
		'variable refused.field is "@disjointWith"',
		'variable refused.issue is "undeclared-type"',

		scenario({ scenario: "An existence holds where the records entail a member" }),
		"some SeqPath",

		scenario({ scenario: "A class expression reads in DL notation and in plain English as its line resolves" }),
		"Validating a line returns the reading of each value whose domain states one, which a reader checks beside the line.",
		`given read as ${validated("individuals of SeqPath and isPartOf some SeqPath")}`,
		'variable read.valid is "true"',
		`variable read.readings.expression is "SeqPath ${DL_SYMBOL.intersection} ${DL_SYMBOL.some}isPartOf.SeqPath · a SeqPath and something that isPartOf a SeqPath"`,

		scenario({ scenario: "A claim reads as the entailment it checks, and its result states it" }),
		"A claim holds exactly where its axiom is entailed, K ⊨ axiom, and is unknown where K doesn't entail the axiom and doesn't contradict it. Validating a claim's line returns its reasoning task, its axiom in OWL 2 functional and Manchester syntax and the entailment in DL notation, and the claim's result states the task, the entailment, the verdict and the proof or witness.",
		`given instance as ${validated("individual SeqPath:s1 is a SeqPath")}`,
		'variable instance.entailment.task is "instance check"',
		'variable instance.entailment.functional is "ClassAssertion(SeqPath SeqPath:s1)"',
		'variable instance.entailment.manchester is "Individual: SeqPath:s1 Types: SeqPath"',
		`variable instance.entailment.dl is "K ${DL_SYMBOL.entails} SeqPath:s1 ${DL_SYMBOL.member} SeqPath"`,
		`given subsumption as ${validated("every SeqPath and isPartOf some SeqPath is a SeqPath")}`,
		'variable subsumption.entailment.task is "subsumption check"',
		'variable subsumption.entailment.functional is "SubClassOf(ObjectIntersectionOf(SeqPath ObjectSomeValuesFrom(isPartOf SeqPath)) SeqPath)"',
		`variable subsumption.entailment.dl is "K ${DL_SYMBOL.entails} SeqPath ${DL_SYMBOL.intersection} ${DL_SYMBOL.some}isPartOf.SeqPath ${DL_SYMBOL.subsumedBy} SeqPath"`,
		`given retrieval as ${validated("some SeqPath")}`,
		'variable retrieval.entailment.task is "instance retrieval"',
		`variable retrieval.entailment.dl is "${DL_SYMBOL.some}a. K ${DL_SYMBOL.entails} a ${DL_SYMBOL.member} SeqPath"`,
		"The claim's result states its entailment and verdict, with its witness, as the subsumption's refusal above states its own:",
		"given existence as some SeqPath",
		`variable existence.claim.entails is "${DL_SYMBOL.some}a. K ${DL_SYMBOL.entails} ClassAssertion(SeqPath a)"`,
		'variable existence.claim.verdict is "proved"',
		'matches existence.claim.proof with "the witness is SeqPath:*"',

		scenario({ scenario: "An expression over an inverse property returns the records another record reaches" }),
		"A step a later step is part of is reached through the inverse of the relation.",
		'given parents as counting individuals of "inverse isPartOf some SeqPath"',
		'variable parents.total is more than "0"',

		scenario({ scenario: "A class expression outside the fragment, or with a name the ontology doesn't hold, is refused as the line resolves" }),
		`given universal as ${validated("individuals of isPartOf only SeqPath")}`,
		'variable universal.valid is "false"',
		`matches universal.error with "*${REFUSED_CONSTRUCTS.only.why}*"`,
		`given misspelled as ${validated("individuals of SeqPth")}`,
		'variable misspelled.valid is "false"',
		`matches misspelled.error with "*${unknownClassRefusal("SeqPth", "SeqPath")}*"`,
		"A name a reader is still typing is completed by the instance, which offers each name of the ontology that begins with it:",
		`given partial as ${validated("individuals of SeqPat")}`,
		'variable partial.completions.0 is "SeqPath"',
	],
};
