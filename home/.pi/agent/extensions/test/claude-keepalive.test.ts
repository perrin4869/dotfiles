import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai';
import type { CustomMessageEntry } from '@earendil-works/pi-coding-agent';
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { promptTokens } from '#lib/cache';
import {
	deactivateTool,
	extension,
	fauxPrompt,
	type BindOptions,
	type Harness,
	type HarnessOptions,
	scriptedFaux,
	selectModel,
	startSession,
	stubTools,
	systemMessagesFirst,
	toolResults,
} from './harness.ts';

const MINUTE = 60_000;
const PING_AFTER = 55 * MINUTE;

type Clock = test.MockTimers;

// a clock under the test's control, reset when disposed; faux streams without timers, so only the extension's ping
// waits on it. Take it before the session, so the session clears its timer before the clock resets
function mockClock(): Clock {
	mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.UTC(2026, 11, 11) });
	return mock.timers;
}

// a session on a scripted provider named like the bridge
const start = (options: Partial<HarnessOptions & BindOptions> = {}) =>
	startSession({
		extensions: [extension('claude-keepalive')],
		factories: [stubTools('other')],
		provider: 'claude-bridge',
		...options,
	});

const pings = (h: Harness) =>
	h.session.sessionManager
		.getEntries()
		.filter((e): e is CustomMessageEntry => e.type === 'custom_message' && e.customType === 'claude-keepalive');

// a ping the clock sends marks the session busy before tick returns, so waitForIdle waits for its run
const elapse = (clock: Clock, h: Harness, ms: number) => (clock.tick(ms), h.session.waitForIdle());

// a first turn long enough that missing it from cache is past pi's 1024-token noise floor
const firstTurn = (h: Harness) => h.session.prompt(fauxPrompt(2000));

// replies stamped when they are served, as a provider's are, rather than when the test builds them
const reply = (text: string) => () => fauxAssistantMessage(text);

const answers = (h: Harness) => h.session.messages.flatMap((m) => (m.role === 'assistant' ? [m] : []));

test('pings shortly before the hour, and the ping reads the whole prompt from cache', async () => {
	using clock = mockClock();
	await using h = await start();
	h.respond(reply('one'), reply('.'));
	await firstTurn(h);
	await elapse(clock, h, PING_AFTER - 1);
	assert.equal(pings(h).length, 0);
	await elapse(clock, h, MINUTE);
	const [ping] = pings(h);
	assert.equal(ping?.display, false);
	const [first, pinged] = answers(h);
	assert.ok(first && pinged);
	const firstPrompt = promptTokens(first);
	assert.ok(pinged.usage.cacheRead >= firstPrompt, `read ${pinged.usage.cacheRead} of ${firstPrompt}`);
});

test('keeps pinging for four hours after your last turn, then stops', async () => {
	using clock = mockClock();
	await using h = await start();
	h.respond(reply('one'), ...Array.from({ length: 4 }, () => reply('.')));
	await firstTurn(h);
	for (let i = 0; i < 6; i++) await elapse(clock, h, PING_AFTER);
	assert.equal(pings(h).length, 4);
});

test('starts the four hours again from a turn of your own', async () => {
	using clock = mockClock();
	await using h = await start();
	h.respond(...Array.from({ length: 10 }, (_, i) => reply(i === 0 || i === 5 ? 'answer' : '.')));
	await firstTurn(h);
	for (let i = 0; i < 4; i++) await elapse(clock, h, PING_AFTER);
	await h.session.prompt('back');
	assert.equal(pings(h).length, 4);
	for (let i = 0; i < 6; i++) await elapse(clock, h, PING_AFTER);
	assert.equal(pings(h).length, 8);
});

// the extension's margin between the ping and expiry, and the lateness it allows: the margin less a tick
const MARGIN = 5 * MINUTE;
const LATE_WINDOW = MARGIN - MINUTE;

test('pings on the last tick the margin allows', async () => {
	using clock = mockClock();
	await using h = await start();
	h.respond(reply('one'), reply('.'));
	await firstTurn(h);
	// LATE_WINDOW past the deadline leaves exactly a tick of cache life for the ping's own turn
	clock.setTime(Date.now() + PING_AFTER + LATE_WINDOW);
	await elapse(clock, h, 0);
	assert.equal(pings(h).length, 1);
});

test('skips a tick past the lateness the margin allows', async () => {
	using clock = mockClock();
	await using h = await start();
	h.respond(reply('one'));
	await firstTurn(h);
	// a second past it, the ping would reach a cache with less than a tick left
	clock.setTime(Date.now() + PING_AFTER + LATE_WINDOW + 1);
	await elapse(clock, h, 0);
	assert.equal(pings(h).length, 0);
});

test('skips a ping the machine slept through, since the cache is gone by then', async () => {
	using clock = mockClock();
	await using h = await start();
	h.respond(reply('one'));
	await firstTurn(h);
	// the timer runs on waking, two hours after the last request
	clock.setTime(Date.now() + 2 * 60 * MINUTE);
	await elapse(clock, h, PING_AFTER);
	assert.equal(pings(h).length, 0);
});

test('pings on claude-native too', async () => {
	using clock = mockClock();
	await using h = await start({ provider: 'claude-native' });
	h.respond(reply('one'), reply('.'));
	await firstTurn(h);
	await elapse(clock, h, PING_AFTER);
	assert.equal(pings(h).length, 1);
});

// a session on two bridge models, switched with no message sent in between
async function switching(clock: Clock, ...ids: string[]) {
	const h = await start({ models: [{ id: 'opus' }, { id: 'sonnet' }], model: 'opus' });
	h.respond(reply('one'), reply('.'));
	await firstTurn(h);
	for (const id of ids) await selectModel(h.session, id);
	await elapse(clock, h, PING_AFTER);
	return h;
}

test('pings after switching to another model and back', async () => {
	using clock = mockClock();
	await using h = await switching(clock, 'sonnet', 'opus');
	assert.equal(pings(h).length, 1);
});

test('leaves the cache alone while another model is selected', async () => {
	using clock = mockClock();
	await using h = await switching(clock, 'sonnet');
	assert.equal(pings(h).length, 0);
});

test('pings while plan-router answers on a Claude model', async () => {
	using clock = mockClock();
	await using h = await start({
		extensions: [extension('claude-keepalive'), extension('plan-router')],
		models: [{ id: 'opus' }, { id: 'sonnet' }],
		projectSettings: { planRouter: { plan: 'claude-bridge/opus', execute: 'claude-bridge/sonnet' } },
	});
	await selectModel(h.session, 'auto', 'plan-router');
	h.respond(reply('one'), reply('.'));
	await firstTurn(h);
	await elapse(clock, h, PING_AFTER);
	assert.equal(pings(h).length, 1);
});

test('leaves other providers to pi', async () => {
	using clock = mockClock();
	await using h = await start({ provider: 'faux' });
	h.respond(reply('one'));
	await firstTurn(h);
	await elapse(clock, h, PING_AFTER);
	assert.equal(pings(h).length, 0);
});

test('blocks tools in a ping', async () => {
	using clock = mockClock();
	await using h = await start();
	h.respond(reply('one'), fauxAssistantMessage(fauxToolCall('other', {}), { stopReason: 'toolUse' }));
	await firstTurn(h);
	await elapse(clock, h, PING_AFTER);
	assert.deepEqual(toolResults(h.session), [{ isError: true, text: 'tools are off in a cache keep-alive turn' }]);
});

test('lets your own turn after a ping use tools again', async () => {
	using clock = mockClock();
	await using h = await start();
	h.respond(
		reply('one'),
		reply('.'),
		fauxAssistantMessage(fauxToolCall('other', {}), { stopReason: 'toolUse' }),
		reply('done'),
	);
	await firstTurn(h);
	await elapse(clock, h, PING_AFTER);
	await h.session.prompt('back');
	assert.deepEqual(toolResults(h.session), [{ isError: false, text: 'ran' }]);
});

test('stops, and says so, when a ping misses the cache', async () => {
	using clock = mockClock();
	using faux = scriptedFaux({ provider: 'claude-bridge', wrapStream: systemMessagesFirst });
	const notices: string[] = [];
	await using h = await start({ faux, ui: { notify: (message) => void notices.push(message) } });
	h.respond(reply('one'), reply('.'));
	await firstTurn(h);
	// a tool turned off while idle changes the start of the prompt the ping sends
	deactivateTool(h.session, 'other');
	await elapse(clock, h, PING_AFTER);
	assert.equal(pings(h).length, 1);
	assert.match(notices.join('\n'), /missed the prompt cache/);
	const reported = [...notices];
	await elapse(clock, h, PING_AFTER);
	assert.equal(pings(h).length, 1);
	assert.deepEqual(notices, reported);
});
