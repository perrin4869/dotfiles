import type { AssistantMessage, SystemMessage } from '@earendil-works/pi-ai';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Text } from '@earendil-works/pi-tui';

const TYPE = 'cache-miss-cause';
// pi counts smaller misses as cache breakpoint granularity noise
const NOISE_FLOOR_TOKENS = 1024;

type Cause = { change: string };

const promptTokens = ({ usage }: AssistantMessage) => usage.input + usage.cacheRead + usage.cacheWrite;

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
		const changes: SystemMessage[] = [];
		let previous: AssistantMessage | undefined;
		for (let i = branch.findIndex((e) => e.id === messageEntryId) - 1; i >= 0 && !previous; i--) {
			const entry = branch[i];
			// pi counts no miss across these, the context legitimately changed
			if (entry.type === 'compaction' || entry.type === 'branch_summary') return;
			if (entry.type !== 'message') continue;
			if (entry.message.role === 'system') changes.unshift(entry.message);
			if (entry.message.role === 'assistant') previous = entry.message;
		}
		if (!previous || changes.length === 0) return;
		// pi's notice already names a model switch
		if (`${previous.provider}/${previous.model}` !== `${message.provider}/${message.model}`) return;
		// a provider that never reports caching reads nothing from cache on every turn
		if (previous.usage.cacheRead + previous.usage.cacheWrite === 0) return;
		const missed = Math.min(promptTokens(previous), promptTokens(message)) - message.usage.cacheRead;
		if (missed > NOISE_FLOOR_TOKENS) pi.appendEntry<Cause>(TYPE, { change: describe(changes) });
	});
}
