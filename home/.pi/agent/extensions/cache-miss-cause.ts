import type { AssistantMessage, SystemMessage } from '@earendil-works/pi-ai';
import type { ExtensionAPI, SessionEntry, SessionMessageEntry } from '@earendil-works/pi-coding-agent';
import { Text } from '@earendil-works/pi-tui';

const TYPE = 'cache-miss-cause';
// pi counts smaller misses as cache breakpoint granularity noise
const NOISE_FLOOR_TOKENS = 1024;

type Cause = { change: string };

const promptTokens = ({ usage }: AssistantMessage) => usage.input + usage.cacheRead + usage.cacheWrite;

type AssistantEntry = SessionMessageEntry & { message: AssistantMessage };

const isAssistant = (entry: SessionEntry): entry is AssistantEntry =>
	entry.type === 'message' && entry.message.role === 'assistant';

const listed = (label: string, items: string[]) => (items.length > 0 ? [`${label} ${items.join(', ')}`] : []);

// e.g. "tools +read_ide_draft, ~codemode; sections skills"
function describe(changes: SystemMessage[]) {
	const added = new Set(changes.flatMap((m) => m.toolsAdded?.map((t) => t.name) ?? []));
	const removed = new Set(changes.flatMap((m) => m.toolsRemoved?.map((t) => t.name) ?? []));
	const tools = [
		...[...added.difference(removed)].map((name) => `+${name}`),
		...[...removed.difference(added)].map((name) => `-${name}`),
		...[...added.intersection(removed)].map((name) => `~${name}`),
	];
	const sections = [...new Set(changes.flatMap((m) => Object.keys(m.sections ?? {})))];
	// a system message that changes neither tools nor sections carries additional instructions
	return [...listed('tools', tools), ...listed('sections', sections)].join('; ') || 'instructions';
}

// Pi's cache-miss notice names a model switch or an idle gap, but not a changed prompt: tools or prompt sections that
// changed since the previous request, which providers that cannot patch the prompt mid-conversation re-bill in full.
export default function (pi: ExtensionAPI) {
	pi.registerEntryRenderer<Cause>(TYPE, (entry, _options, theme) =>
		// shown and hidden with pi's own notice, which it re-derives from the setting on every rebuild
		pi.getSettings().notices?.cacheMisses && entry.data
			? new Text(theme.fg('warning', `Cache miss after prompt change: ${entry.data.change}`), 1, 0)
			: undefined,
	);

	pi.on('turn_end', ({ message, messageEntryId }, ctx) => {
		if (message.role !== 'assistant') return;
		const branch = ctx.sessionManager.getBranch();
		// searched from the end, so a turn costs the entries since the previous response, not the whole session
		const at = branch.findLastIndex((e) => e.id === messageEntryId);
		const previousEntry = branch.findLast((e, i): e is AssistantEntry => i < at && isAssistant(e));
		if (!previousEntry) return;
		const since = branch.slice(branch.lastIndexOf(previousEntry) + 1, at);
		// pi counts no miss across these, the context legitimately changed
		if (since.some((e) => e.type === 'compaction' || e.type === 'branch_summary')) return;
		const changes = since.flatMap((e) => (e.type === 'message' && e.message.role === 'system' ? [e.message] : []));
		if (changes.length === 0) return;
		const previous = previousEntry.message;
		// pi's notice already names a model switch
		if (`${previous.provider}/${previous.model}` !== `${message.provider}/${message.model}`) return;
		// a provider that never reports caching reads nothing from cache on every turn
		if (previous.usage.cacheRead + previous.usage.cacheWrite === 0) return;
		// a shorter prompt drops tokens instead of re-billing them, so at most the smaller of the two prompts could be read
		const missed = Math.min(promptTokens(previous), promptTokens(message)) - message.usage.cacheRead;
		if (missed > NOISE_FLOOR_TOKENS) pi.appendEntry<Cause>(TYPE, { change: describe(changes) });
	});
}
