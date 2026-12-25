/**
 * Every persisted record type core declares, as one list, so an application's store holds each one, and a type core adds reaches the
 * store without a list elsewhere naming it.
 */
import type { TDomainDefinition } from "./domain-definition.js";
import { noteDomainDefinition } from "./note-domain.js";
import { conceptDomainDefinition, taggingDomainDefinition } from "./taxonomy-domains.js";
import { emojiReactDomainDefinition, likeDomainDefinition } from "./reaction-domains.js";
import {
	annotationNoteDomainDefinition,
	bodyDomainDefinition,
	fragmentSelectorDomainDefinition,
	principalDomainDefinition,
	readingDomainDefinition,
	revisionDomainDefinition,
	sceneDomainDefinition,
	specificResourceDomainDefinition,
	textQuoteSelectorDomainDefinition,
} from "./resource-domains.js";
import { logMessageDomainDefinition } from "./log-message.js";
import { runArtifactDomainDefinition } from "./run-artifact.js";
import { savedDeclarationDomainDefinition } from "./saved-declaration.js";
import { featureWaypointsDomainDefinition } from "../actuality/domains/feature-waypoints.js";
import { urakataTaskDomainDefinition } from "./urakata.js";
import { earlDomainDefinitions } from "./earl.js";
import { ENDPOINT_LABEL } from "./record-labels.js";
import { textDraftDomainDefinition, textDraftUpdateDomainDefinition } from "./text-draft-domains.js";

/** The types that core's types' edges reach and another module persists: the web server persists an endpoint, which a principal's service reaches. */
export const RANGES_PERSISTED_BY_OTHER_MODULES: readonly string[] = [ENDPOINT_LABEL];

/** Core's persisted record types, with the domains their lists hold beside them. */
export const CORE_PERSISTED_DOMAINS: readonly TDomainDefinition[] = [
	bodyDomainDefinition,
	noteDomainDefinition,
	conceptDomainDefinition,
	taggingDomainDefinition,
	likeDomainDefinition,
	emojiReactDomainDefinition,
	principalDomainDefinition,
	specificResourceDomainDefinition,
	textQuoteSelectorDomainDefinition,
	fragmentSelectorDomainDefinition,
	annotationNoteDomainDefinition,
	readingDomainDefinition,
	revisionDomainDefinition,
	textDraftDomainDefinition,
	textDraftUpdateDomainDefinition,
	sceneDomainDefinition,
	logMessageDomainDefinition,
	runArtifactDomainDefinition,
	savedDeclarationDomainDefinition,
	featureWaypointsDomainDefinition,
	urakataTaskDomainDefinition,
	...earlDomainDefinitions,
];
