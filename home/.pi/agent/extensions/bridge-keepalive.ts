import type { AssistantMessage } from '@earendil-works/pi-ai';
import type { SessionEntry, SessionMessageEntry } from '@earendil-works/pi-coding-agent';
import { scoped } from '#lib/session-scope';

const TYPE = 'bridge-keepalive';
const PROVIDER = 'claude-bridge';
// Claude Code writes 1-hour cache entries on a Claude subscription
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

// Claude Code keeps the bridge's prompt cache for an hour, past the 30 idle minutes pi warms for, and pi's warming
// replays the last request on the bridge, which ignores the one-token cap. A hidden turn shortly before expiry keeps it.
export default scoped((pi, scope) => {
	let timer: NodeJS.Timeout | undefined;
	// when the last turn of your own ended, which bounds how long pings go on
	let idleSince = 0;
	let pinging = false;
	const stop = () => clearTimeout(timer);
	scope.defer(stop);

	pi.on('before_agent_start', (event) => {
		stop();
		pinging = event.messageType === 'custom' && event.message.customType === TYPE;
	});
	pi.on('tool_call', () =>
		pinging ? { block: true, reason: 'tools are off in a cache keep-alive turn', terminate: true } : undefined,
	);
	pi.on('model_select', stop);

	pi.on('agent_settled', ({ aborted }, ctx) => {
		const pinged = pinging;
		pinging = false;
		if (aborted || ctx.model?.provider !== PROVIDER) return;
		const answers = ctx.sessionManager.getBranch().filter(isAssistant);
		const last = answers.at(-1)?.message;
		const previous = answers.at(-2)?.message;
		if (!last) return;
		if (!pinged) idleSince = last.timestamp;
		else if (
			previous &&
			Math.min(promptTokens(previous), promptTokens(last)) - last.usage.cacheRead > NOISE_FLOOR_TOKENS
		) {
			ctx.ui.notify('bridge-keepalive: a ping missed the prompt cache, so pings stop until your next turn', 'warning');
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
