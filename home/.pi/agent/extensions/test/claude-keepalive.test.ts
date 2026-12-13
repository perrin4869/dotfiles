import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai';
import type { CustomMessageEntry } from '@earendil-works/pi-coding-agent';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import {
	deactivateTool,
	extension,
	type Harness,
	type HarnessOptions,
	scriptedFaux,
	startSession,
	stubTools,
	systemMessagesFirst,
	toolResults,
} from './harness.ts';

const MINUTE = 60_000;
const PING_AFTER = 55 * MINUTE;

// a session on a scripted provider named like the bridge, with the clock under the test's control
async function start(t: TestContext, options: Partial<HarnessOptions> = {}) {
	// ends the session if starting fails, and otherwise when the test is done
	await using stack = new AsyncDisposableStack();
	// faux streams without timers, so only the extension's ping waits on the mocked clock; node:test resets it after the test
	t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2026, 11, 11) });
	const notices: string[] = [];
	const { session, respond } = stack.use(
		await startSession({
			extensions: [extension('claude-keepalive')],
			factories: [stubTools('other')],
			provider: 'claude-bridge',
			ui: { notify: (message) => void notices.push(message) },
			...options,
		}),
	);
	return Object.assign(stack.move(), { session, respond, notices, timers: t.mock.timers });
}

type Started = Awaited<ReturnType<typeof start>>;

const pings = (h: Harness) =>
	h.session.sessionManager
		.getEntries()
		.filter((e): e is CustomMessageEntry => e.type === 'custom_message' && e.customType === 'claude-keepalive');

// lets a turn the clock started run to the end; setImmediate is not mocked
async function elapse(h: Started, ms: number) {
	h.timers.tick(ms);
	for (let i = 0; i < 50; i++) await new Promise((resolve) => setImmediate(resolve));
	await h.session.waitForIdle();
}

// a first turn long enough that missing it from cache is past the noise floor
const firstTurn = (h: Harness) => h.session.prompt('x'.repeat(8000));

// replies stamped when they are served, as a provider's are, rather than when the test builds them
const reply = (text: string) => () => fauxAssistantMessage(text);

const answers = (h: Harness) => h.session.messages.flatMap((m) => (m.role === 'assistant' ? [m] : []));

test('pings shortly before the hour, and the ping reads the whole prompt from cache', async (t) => {
	await using h = await start(t);
	h.respond(reply('one'), reply('.'));
	await firstTurn(h);
	await elapse(h, PING_AFTER - 1);
	assert.equal(pings(h).length, 0);
	await elapse(h, 1);
	const [ping] = pings(h);
	assert.equal(ping?.display, false);
	const [first, pinged] = answers(h);
	assert.ok(first && pinged);
	const firstPrompt = first.usage.input + first.usage.cacheRead + first.usage.cacheWrite;
	assert.ok(pinged.usage.cacheRead >= firstPrompt, `read ${pinged.usage.cacheRead} of ${firstPrompt}`);
});

test('keeps pinging for four hours after your last turn, then stops', async (t) => {
	await using h = await start(t);
	h.respond(...Array.from({ length: 8 }, (_, i) => reply(i === 0 ? 'one' : '.')));
	await firstTurn(h);
	for (let i = 0; i < 6; i++) await elapse(h, PING_AFTER);
	assert.equal(pings(h).length, 4);
});

test('starts the four hours again from a turn of your own', async (t) => {
	await using h = await start(t);
	h.respond(...Array.from({ length: 12 }, (_, i) => reply(i === 0 || i === 5 ? 'answer' : '.')));
	await firstTurn(h);
	for (let i = 0; i < 4; i++) await elapse(h, PING_AFTER);
	await h.session.prompt('back');
	for (let i = 0; i < 6; i++) await elapse(h, PING_AFTER);
	assert.equal(pings(h).length, 8);
});

test('skips a ping the machine slept through, since the cache is gone by then', async (t) => {
	await using h = await start(t);
	h.respond(reply('one'), reply('.'));
	await firstTurn(h);
	// the timer runs on waking, two hours after the last request
	h.timers.setTime(Date.now() + 2 * 60 * MINUTE);
	await elapse(h, 0);
	await elapse(h, PING_AFTER);
	assert.equal(pings(h).length, 0);
});

test('pings on claude-native too', async (t) => {
	await using h = await start(t, { provider: 'claude-native' });
	h.respond(reply('one'), reply('.'));
	await firstTurn(h);
	await elapse(h, PING_AFTER);
	assert.equal(pings(h).length, 1);
});

// a session on two bridge models, switched with no message sent in between
async function switching(t: TestContext, ...ids: string[]) {
	const h = await start(t, { models: [{ id: 'opus' }, { id: 'sonnet' }], model: 'opus' });
	h.respond(reply('one'), reply('.'));
	await firstTurn(h);
	for (const id of ids) await h.session.setModel(h.session.modelRuntime.getModel('claude-bridge', id)!);
	await elapse(h, PING_AFTER);
	return h;
}

test('pings after switching to another model and back', async (t) => {
	await using h = await switching(t, 'sonnet', 'opus');
	assert.equal(pings(h).length, 1);
});

test('leaves the cache alone while another model is selected', async (t) => {
	await using h = await switching(t, 'sonnet');
	assert.equal(pings(h).length, 0);
});

test('leaves other providers to pi', async (t) => {
	await using h = await start(t, { provider: 'faux' });
	h.respond(reply('one'), reply('.'));
	await firstTurn(h);
	await elapse(h, PING_AFTER);
	assert.equal(pings(h).length, 0);
});

test('blocks tools in a ping', async (t) => {
	await using h = await start(t);
	h.respond(reply('one'), fauxAssistantMessage(fauxToolCall('other', {}), { stopReason: 'toolUse' }));
	await firstTurn(h);
	await elapse(h, PING_AFTER);
	assert.deepEqual(toolResults(h.session), [{ isError: true, text: 'tools are off in a cache keep-alive turn' }]);
});

test('lets your own turn after a ping use tools again', async (t) => {
	await using h = await start(t);
	h.respond(
		reply('one'),
		reply('.'),
		fauxAssistantMessage(fauxToolCall('other', {}), { stopReason: 'toolUse' }),
		reply('done'),
	);
	await firstTurn(h);
	await elapse(h, PING_AFTER);
	await h.session.prompt('back');
	assert.deepEqual(toolResults(h.session), [{ isError: false, text: 'ran' }]);
});

test('stops, and says so, when a ping misses the cache', async (t) => {
	using faux = scriptedFaux({ provider: 'claude-bridge', wrapStream: systemMessagesFirst });
	await using h = await start(t, { faux });
	h.respond(reply('one'), reply('.'), reply('.'));
	await firstTurn(h);
	// a tool turned off while idle changes the start of the prompt the ping sends
	deactivateTool(h.session, 'other');
	await elapse(h, PING_AFTER);
	await elapse(h, PING_AFTER);
	assert.equal(pings(h).length, 1);
	assert.match(h.notices.join('\n'), /missed the prompt cache/);
});
