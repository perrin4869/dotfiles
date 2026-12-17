import type { AssistantMessage } from '@earendil-works/pi-ai';
import type { SessionEntry } from '@earendil-works/pi-coding-agent';
import { missedCache } from '#lib/cache';
import { modelRef } from '#lib/models';
import { isAssistant } from '#lib/session';
import { scoped } from '#lib/session-scope';

const TYPE = 'claude-keepalive';
// both reach Claude through Claude Code, which writes 1-hour cache entries on a Claude subscription
const PROVIDERS = new Set(['claude-bridge', 'claude-native']);
const TTL_MS = 60 * 60_000;
// the margin covers starting Claude Code's turn
const INTERVAL_MS = 55 * 60_000;
// the margin between the ping and the cache's expiry
const MARGIN_MS = TTL_MS - INTERVAL_MS;
// the tick decides where a ping lands, and how soon a resume is noticed, since only its wall-clock check matters
const TICK_MS = 60_000;
// a tick can land a whole tick late, and the rest of the margin is what the ping's own turn takes to reach the cache
// before it expires
const LATE_MS = MARGIN_MS - TICK_MS;
// pings draw on the plan's usage limits, so they cover a break rather than a night
const MAX_IDLE_MS = 4 * 60 * 60_000;
const PROMPT = 'Prompt cache keep-alive: reply with "." only, and do not use tools.';

// newest first; a loop until a reverse iterator can take(2): https://github.com/tc39/proposal-reverseIterator
function lastTwoResponses(branch: SessionEntry[]) {
	const responses: AssistantMessage[] = [];
	for (let i = branch.length - 1; i >= 0 && responses.length < 2; i--) {
		const entry = branch[i];
		if (isAssistant(entry)) responses.push(entry.message);
	}
	return responses;
}

// Claude Code keeps the prompt cache for an hour, but pi stops warming 30 idle minutes after a run, before its
// 54-minute refresh, and the bridge ignores the refresh's one-token cap. A hidden turn shortly before expiry keeps it.
export default scoped((pi, scope) => {
	let timer: NodeJS.Timeout | undefined;
	// when the last turn of your own ended, which bounds how long pings go on
	let idleSince = 0;
	// set while a ping runs: it removes the handler that blocks the ping's tools
	let unblockTools: (() => void) | undefined;
	const stop = scope.defer(() => clearInterval(timer));

	pi.on('before_agent_start', (event) => {
		stop();
		if (event.messageType === 'custom' && event.message.customType === TYPE)
			unblockTools = pi.on('tool_call', () => ({
				block: true,
				reason: 'tools are off in a cache keep-alive turn',
				terminate: true,
			}));
	});

	pi.on('agent_settled', ({ aborted }, ctx) => {
		const pinged = unblockTools !== undefined;
		unblockTools?.();
		unblockTools = undefined;
		if (aborted) return;
		const [last, previous] = lastTwoResponses(ctx.sessionManager.getBranch());
		// the model that answered, which a virtual model such as plan-router picks per request
		if (!last || !PROVIDERS.has(last.provider)) return;
		const selected = ctx.model && modelRef(ctx.model);
		if (!pinged) idleSince = last.timestamp;
		else if (previous && missedCache(previous, last)) {
			ctx.ui.notify('claude-keepalive: a ping missed the prompt cache, so pings stop until your next turn', 'warning');
			return;
		}
		const at = last.timestamp + INTERVAL_MS;
		if (at - idleSince > MAX_IDLE_MS) return;
		stop();
		// a tick against the wall clock, not one timeout the length of the interval: a suspended machine resumes the
		// tick within it, where the timeout keeps counting only the time it was awake and pings long past the cache
		timer = setInterval(() => {
			if (Date.now() < at) return;
			stop();
			// the ping goes where the selection sends it, so it reaches this cache only under the same selection; switching
			// away and back keeps it
			if (ctx.isIdle() && ctx.model && modelRef(ctx.model) === selected && Date.now() <= at + LATE_MS)
				pi.sendMessage({ customType: TYPE, content: PROMPT, display: false }, { triggerTurn: true });
		}, TICK_MS);
		timer.unref();
	});
});
