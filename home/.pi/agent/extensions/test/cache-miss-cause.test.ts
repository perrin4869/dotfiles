import { fauxAssistantMessage, type SimpleStreamOptions, type StreamFunction } from '@earendil-works/pi-ai';
import { type CustomEntry, initTheme, keyHint, keyText } from '@earendil-works/pi-coding-agent';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	deactivateTool,
	extension,
	type Harness,
	type HarnessOptions,
	scriptedFaux,
	startSession,
	stubTools,
} from './harness.ts';

const TYPE = 'cache-miss-cause';

type Stream = StreamFunction<string, SimpleStreamOptions>;

// pi-claude-bridge folds system messages into one leading prompt, so a prompt change re-bills everything after it
const systemMessagesFirst =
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

// a session with a tool its test can turn off between prompts, as an extension that toggles its tools does
const start = (options: Partial<HarnessOptions> = {}) =>
	startSession({
		extensions: [extension('cache-miss-cause')],
		factories: [stubTools('optional')],
		globalSettings: { notices: { cacheMisses: true } },
		...options,
	});

// two prompts, the first long enough that losing it from cache is past pi's noise floor
async function twoPrompts(h: Harness, between: () => void) {
	h.respond(fauxAssistantMessage('one'), fauxAssistantMessage('two'));
	// the faux model counts 4 characters as a token, so this is 2000 tokens, past pi's 1024-token noise floor
	await h.session.prompt('x'.repeat(8000));
	between();
	await h.session.prompt('again');
}

const causeEntries = (h: Harness) =>
	h.session.sessionManager.getEntries().filter((e): e is CustomEntry => e.type === 'custom' && e.customType === TYPE);

const causes = (h: Harness) => causeEntries(h).map((e) => e.data);

test('names the tools that changed when a miss follows a prompt change', async () => {
	using faux = scriptedFaux({ wrapStream: systemMessagesFirst });
	await using h = await start({ faux });
	await twoPrompts(h, () => deactivateTool(h.session, 'optional'));
	assert.deepEqual(causes(h), [{ change: 'tools -optional' }]);
});

test('says nothing when the prompt did not change', async () => {
	using faux = scriptedFaux({ wrapStream: systemMessagesFirst });
	await using h = await start({ faux });
	await twoPrompts(h, () => {});
	assert.deepEqual(causes(h), []);
});

test('says nothing when the provider patches the prompt in place and keeps its cache', async () => {
	await using h = await start();
	await twoPrompts(h, () => deactivateTool(h.session, 'optional'));
	assert.deepEqual(causes(h), []);
});

const rendered = async (cacheMisses: boolean) => {
	using faux = scriptedFaux({ wrapStream: systemMessagesFirst });
	await using h = await start({ faux, globalSettings: { notices: { cacheMisses } } });
	await twoPrompts(h, () => deactivateTool(h.session, 'optional'));
	const [entry] = causeEntries(h);
	assert.ok(entry);
	// the interactive UI loads a theme before it renders anything
	initTheme();
	const theme = h.session.extensionRunner.getUIContext().theme;
	const renderer = h.session.extensionRunner.getEntryRenderer(TYPE);
	return renderer?.(entry, { expanded: false, keyText, keyHint }, theme)?.render(80).join('\n');
};

test("shows the cause with pi's cache-miss notices, and hides it without them", async () => {
	assert.match((await rendered(true)) ?? '', /Cache miss after prompt change: tools -optional/);
	assert.equal(await rendered(false), undefined);
});
