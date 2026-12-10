import {
	createFauxCore,
	fauxAssistantMessage,
	type SimpleStreamOptions,
	type StreamFunction,
} from '@earendil-works/pi-ai';
import { createProvider } from '@earendil-works/pi-ai/compat';
import { type CustomEntry, type ExtensionAPI, initTheme, keyHint, keyText } from '@earendil-works/pi-coding-agent';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Type } from 'typebox';
import { extension, type Harness, type HarnessFaux, type HarnessOptions, startSession } from './harness.ts';

const TYPE = 'cache-miss-cause';

type Stream = StreamFunction<string, SimpleStreamOptions>;

// moves every system message to the front of the prompt, as pi-claude-bridge does, instead of patching it in place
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

// a scripted model behind a folding provider, so a prompt change re-bills everything after it
function foldingFaux(): HarnessFaux {
	const core = createFauxCore({ provider: 'faux' });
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

// a session whose test can register a tool between prompts, as an extension reloading with a new tool does
async function start(options: Partial<HarnessOptions> = {}) {
	let api: ExtensionAPI | undefined;
	const h = await startSession({
		extensions: [extension('cache-miss-cause')],
		factories: [(pi) => void (api = pi)],
		globalSettings: { notices: { cacheMisses: true } },
		...options,
	});
	const addTool = () =>
		api?.registerTool({
			name: 'late',
			label: 'late',
			description: 'late',
			parameters: Type.Object({}),
			execute: () => Promise.resolve({ content: [], details: {} }),
		});
	return Object.assign(h, { addTool });
}

// two prompts, the first long enough that losing it from cache is past pi's noise floor
async function twoPrompts(h: Harness, between: () => void) {
	h.respond(fauxAssistantMessage('one'), fauxAssistantMessage('two'));
	await h.session.prompt('x'.repeat(8000));
	between();
	await h.session.prompt('again');
}

const causeEntries = (h: Harness) =>
	h.session.sessionManager.getEntries().filter((e): e is CustomEntry => e.type === 'custom' && e.customType === TYPE);

const causes = (h: Harness) => causeEntries(h).map((e) => e.data);

test('names the tools that changed when a miss follows a prompt change', async () => {
	await using h = await start({ faux: foldingFaux() });
	await twoPrompts(h, h.addTool);
	assert.deepEqual(causes(h), [{ change: 'tools +late' }]);
});

test('says nothing when the prompt did not change', async () => {
	await using h = await start({ faux: foldingFaux() });
	await twoPrompts(h, () => {});
	assert.deepEqual(causes(h), []);
});

test('says nothing when the provider patches the prompt in place and keeps its cache', async () => {
	await using h = await start();
	await twoPrompts(h, h.addTool);
	assert.deepEqual(causes(h), []);
});

const rendered = async (cacheMisses: boolean) => {
	await using h = await start({ faux: foldingFaux(), globalSettings: { notices: { cacheMisses } } });
	await twoPrompts(h, h.addTool);
	const [entry] = causeEntries(h);
	assert.ok(entry);
	// the interactive UI loads a theme before it renders anything
	initTheme();
	const theme = h.session.extensionRunner.getUIContext().theme;
	const renderer = h.session.extensionRunner.getEntryRenderer(TYPE);
	return renderer?.(entry, { expanded: false, keyText, keyHint }, theme)?.render(80).join('\n');
};

test("shows the cause with pi's cache-miss notices, and hides it without them", async () => {
	assert.match((await rendered(true)) ?? '', /Cache miss after prompt change: tools \+late/);
	assert.equal(await rendered(false), undefined);
});
