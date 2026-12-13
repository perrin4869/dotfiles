import type { AssistantMessage } from '@earendil-works/pi-ai';
import type { SessionEntry, SessionMessageEntry } from '@earendil-works/pi-coding-agent';
import { scoped } from '#lib/session-scope';

const TYPE = 'claude-keepalive';
// both reach Claude through Claude Code, which writes 1-hour cache entries on a Claude subscription
const PROVIDERS = new Set(['claude-bridge', 'claude-native']);
const TTL_MS = 60 * 60_000;
// the margin covers starting Claude Code's turn
const INTERVAL_MS = 55 * 60_000;
// a timer later than this, after sleep, finds the cache gone, and a ping would re-write it; pi allows the same
const LATE_MS = (TTL_MS - INTERVAL_MS) / 2;
// pings draw on the plan's usage limits, so they cover a break rather than a night
const MAX_IDLE_MS = 4 * 60 * 60_000;
// pi counts smaller misses as cache breakpoint granularity noise
const NOISE_FLOOR_TOKENS = 1024;
const PROMPT = 'Prompt cache keep-alive: reply with "." only, and do not use tools.';

type AssistantEntry = SessionMessageEntry & { message: AssistantMessage };

const isAssistant = (entry: SessionEntry): entry is AssistantEntry =>
	entry.type === 'message' && entry.message.role === 'assistant';

const promptTokens = ({ usage }: AssistantMessage) => usage.input + usage.cacheRead + usage.cacheWrite;

// Claude Code keeps the prompt cache for an hour, but pi stops warming 30 idle minutes after a run, before its
// 54-minute refresh, and the bridge ignores the refresh's one-token cap. A hidden turn shortly before expiry keeps it.
export default scoped((pi, scope) => {
	let timer: NodeJS.Timeout | undefined;
	// when the last turn of your own ended, which bounds how long pings go on
	let idleSince = 0;
	// set while a ping runs: it removes the handler that blocks the ping's tools
	let unblockTools: (() => void) | undefined;
	const stop = scope.defer(() => clearTimeout(timer));

	pi.on('before_agent_start', (event) => {
		stop();
		if (event.messageType === 'custom' && event.message.customType === TYPE)
			unblockTools = pi.on('tool_call', () => ({
				block: true,
				reason: 'tools are off in a cache keep-alive turn',
				terminate: true,
			}));
	});
	pi.on('model_select', stop);

	pi.on('agent_settled', ({ aborted }, ctx) => {
		const pinged = unblockTools !== undefined;
		unblockTools?.();
		unblockTools = undefined;
		if (aborted || !PROVIDERS.has(ctx.model?.provider ?? '')) return;
		const answers = ctx.sessionManager.getBranch().filter(isAssistant);
		const last = answers.at(-1)?.message;
		const previous = answers.at(-2)?.message;
		if (!last) return;
		if (!pinged) idleSince = last.timestamp;
		else if (
			previous &&
			Math.min(promptTokens(previous), promptTokens(last)) - last.usage.cacheRead > NOISE_FLOOR_TOKENS
		) {
			ctx.ui.notify('claude-keepalive: a ping missed the prompt cache, so pings stop until your next turn', 'warning');
			return;
		}
		const at = last.timestamp + INTERVAL_MS;
		if (at - idleSince > MAX_IDLE_MS) return;
		timer = setTimeout(() => {
			if (ctx.isIdle() && Date.now() <= at + LATE_MS)
				pi.sendMessage({ customType: TYPE, content: PROMPT, display: false }, { triggerTurn: true });
		}, at - Date.now());
	});
});
