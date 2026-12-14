import type { AssistantMessage } from '@earendil-works/pi-ai';

// pi counts smaller misses as cache breakpoint granularity noise
const NOISE_FLOOR_TOKENS = 1024;

export const promptTokens = ({ usage }: AssistantMessage) => usage.input + usage.cacheRead + usage.cacheWrite;

// whether `message` re-billed what `previous` left in the prompt cache, as pi's cache-miss notice counts it
export function missedCache(previous: AssistantMessage, message: AssistantMessage) {
	// a shorter prompt drops tokens instead of re-billing them, so at most the smaller of the two prompts could be read
	const missed = Math.min(promptTokens(previous), promptTokens(message)) - message.usage.cacheRead;
	return missed > NOISE_FLOOR_TOKENS;
}
