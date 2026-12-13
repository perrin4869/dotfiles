import type { AssistantMessage } from '@earendil-works/pi-ai';
import type { CustomEntry, ExtensionContext, SessionEntry, SessionMessageEntry } from '@earendil-works/pi-coding-agent';
import type { Static, TSchema } from 'typebox';
import { Value } from 'typebox/value';

export type AssistantEntry = SessionMessageEntry & { message: AssistantMessage };

export const isAssistant = (entry: SessionEntry): entry is AssistantEntry =>
	entry.type === 'message' && entry.message.role === 'assistant';

// the last response before index `end` of a branch, searched from the end so it costs only the entries after it
export const assistantBefore = (branch: SessionEntry[], end: number) =>
	branch.findLast((entry, i): entry is AssistantEntry => i < end && isAssistant(entry));

// the data of the latest custom entry of this type on the current branch, if it matches the schema;
// packages that append their state as custom entries treat the latest one as current
export function latestEntry<T extends TSchema>(
	ctx: ExtensionContext,
	customType: string,
	schema: T,
): Static<T> | undefined {
	const entry = ctx.sessionManager
		.getBranch()
		.findLast((e): e is CustomEntry => e.type === 'custom' && e.customType === customType);
	return entry !== undefined && Value.Check(schema, entry.data) ? entry.data : undefined;
}
