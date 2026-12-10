import {
	createFauxCore,
	fauxAssistantMessage,
	fauxToolCall,
	type SimpleStreamOptions,
	type StreamFunction,
} from '@earendil-works/pi-ai';
import { createProvider } from '@earendil-works/pi-ai/compat';
import type { CustomMessageEntry, ExtensionAPI } from '@earendil-works/pi-coding-agent';
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { Type } from 'typebox';
import {
	extension,
	type Harness,
	type HarnessFaux,
	type HarnessOptions,
	startSession,
	stubTools,
	toolResults,
} from './harness.ts';

const MINUTE = 60_000;
const PING_AFTER = 55 * MINUTE;

type Stream = StreamFunction<string, SimpleStreamOptions>;

// moves every system message to the front of the prompt, as pi-claude-bridge does, so a prompt change misses the cache
const fold =
	(stream: Stream): Stream =>
	(model, context, options) =>
		stream(
			model,
			{
				...context,
				messages: [
					...context.messages.filter((m) => m.role === 'system'),
					...context.messages.filter((m) => m.role !== 'system'),
				],
			},
			options,
		);

function foldingFaux(provider: string): HarnessFaux {
	const core = createFauxCore({ provider });
	return {
		provider: createProvider({
			id: core.provider,
			auth: { apiKey: { name: 'Faux', resolve: () => Promise.resolve({ auth: { apiKey: 'test' } }) } },
			models: core.models,
			api: { stream: fold(core.stream), streamSimple: fold(core.streamSimple) },
		}),
		getModel: (id?: string) => (id === undefined ? core.getModel() : core.getModel(id)),
		setResponses: (steps) => core.setResponses(steps),
	};
}

// a session on a scripted provider named like the bridge, with the clock under the test's control
async function start(options: Partial<HarnessOptions> = {}) {
	// resets the clock and ends the session if starting fails, and otherwise when the test is done
	await using stack = new AsyncDisposableStack();
	// faux streams without timers, so only the extension's ping waits on the mocked clock
	mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2026, 11, 11) });
	stack.defer(() => mock.timers.reset());
	let api: ExtensionAPI | undefined;
	const notices: string[] = [];
	const { session, respond } = stack.use(
		await startSession({
			extensions: [extension('bridge-keepalive')],
			factories: [stubTools('other'), (pi) => void (api = pi)],
			provider: 'claude-bridge',
			ui: { notify: (message) => void notices.push(message) },
			...options,
		}),
	);
	const addTool = () =>
		api?.registerTool({
			name: 'late',
			label: 'late',
			description: 'late',
			parameters: Type.Object({}),
			execute: () => Promise.resolve({ content: [], details: {} }),
		});
	return Object.assign(stack.move(), { session, respond, notices, addTool });
}

const pings = (h: Harness) =>
	h.session.sessionManager
		.getEntries()
		.filter((e): e is CustomMessageEntry => e.type === 'custom_message' && e.customType === 'bridge-keepalive');

// lets a turn the clock started run to the end; setImmediate is not mocked
async function elapse(h: Harness, ms: number) {
	mock.timers.tick(ms);
	for (let i = 0; i < 50; i++) await new Promise((resolve) => setImmediate(resolve));
	await h.session.waitForIdle();
}

// a first turn long enough that missing it from cache is past the noise floor
const firstTurn = (h: Harness) => h.session.prompt('x'.repeat(8000));

// replies stamped when they are served, as a provider's are, rather than when the test builds them
const reply = (text: string) => () => fauxAssistantMessage(text);

const answers = (h: Harness) => h.session.messages.flatMap((m) => (m.role === 'assistant' ? [m] : []));

test('pings shortly before the hour, and the ping reads the whole prompt from cache', async () => {
	await using h = await start();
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

test('keeps pinging for four hours after your last turn, then stops', async () => {
	await using h = await start();
	h.respond(...Array.from({ length: 8 }, (_, i) => reply(i === 0 ? 'one' : '.')));
	await firstTurn(h);
	for (let i = 0; i < 6; i++) await elapse(h, PING_AFTER);
	assert.equal(pings(h).length, 4);
});

test('starts the four hours again from a turn of your own', async () => {
	await using h = await start();
	h.respond(...Array.from({ length: 12 }, (_, i) => reply(i === 0 || i === 5 ? 'answer' : '.')));
	await firstTurn(h);
	for (let i = 0; i < 4; i++) await elapse(h, PING_AFTER);
	await h.session.prompt('back');
	for (let i = 0; i < 6; i++) await elapse(h, PING_AFTER);
	assert.equal(pings(h).length, 8);
});

test('skips a ping the machine slept through, since the cache is gone by then', async () => {
	await using h = await start();
	h.respond(reply('one'), reply('.'));
	await firstTurn(h);
	// the timer runs on waking, two hours after the last request
	mock.timers.setTime(Date.now() + 2 * 60 * MINUTE);
	await elapse(h, 0);
	await elapse(h, PING_AFTER);
	assert.equal(pings(h).length, 0);
});

test('leaves other providers to pi', async () => {
	await using h = await start({ provider: 'faux' });
	h.respond(reply('one'), reply('.'));
	await firstTurn(h);
	await elapse(h, PING_AFTER);
	assert.equal(pings(h).length, 0);
});

test('blocks tools in a ping', async () => {
	await using h = await start();
	h.respond(reply('one'), fauxAssistantMessage(fauxToolCall('other', {}), { stopReason: 'toolUse' }));
	await firstTurn(h);
	await elapse(h, PING_AFTER);
	assert.deepEqual(toolResults(h.session), [{ isError: true, text: 'tools are off in a cache keep-alive turn' }]);
});

test('stops, and says so, when a ping misses the cache', async () => {
	await using h = await start({ faux: foldingFaux('claude-bridge') });
	h.respond(reply('one'), reply('.'), reply('.'));
	await firstTurn(h);
	// a tool registered while idle changes the start of the prompt the ping sends
	h.addTool();
	await elapse(h, PING_AFTER);
	await elapse(h, PING_AFTER);
	assert.equal(pings(h).length, 1);
	assert.match(h.notices.join('\n'), /missed the prompt cache/);
});
