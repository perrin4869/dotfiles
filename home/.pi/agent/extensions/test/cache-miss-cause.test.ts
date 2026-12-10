import { fauxAssistantMessage } from '@earendil-works/pi-ai';
import { type CustomEntry, initTheme, keyHint, keyText } from '@earendil-works/pi-coding-agent';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	extension,
	type Harness,
	type HarnessOptions,
	scriptedFaux,
	startSession,
	stubTools,
	systemMessagesFirst,
} from './harness.ts';

const TYPE = 'cache-miss-cause';

// a session with a tool its test can turn off between prompts, as an extension that toggles its tools does
const start = (options: Partial<HarnessOptions> = {}) =>
	startSession({
		extensions: [extension('cache-miss-cause')],
		factories: [stubTools('optional')],
		globalSettings: { notices: { cacheMisses: true } },
		...options,
	});

// turns the stub tool off through pi's own tool selection, between the two prompts
const dropTool = (h: Harness) => () =>
	h.session.setActiveToolsByName(h.session.getActiveToolNames().filter((name) => name !== 'optional'));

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
	using faux = scriptedFaux({ transcript: systemMessagesFirst });
	await using h = await start({ faux });
	await twoPrompts(h, dropTool(h));
	assert.deepEqual(causes(h), [{ change: 'tools -optional' }]);
});

test('says nothing when the prompt did not change', async () => {
	using faux = scriptedFaux({ transcript: systemMessagesFirst });
	await using h = await start({ faux });
	await twoPrompts(h, () => {});
	assert.deepEqual(causes(h), []);
});

test('says nothing when the provider patches the prompt in place and keeps its cache', async () => {
	await using h = await start();
	await twoPrompts(h, dropTool(h));
	assert.deepEqual(causes(h), []);
});

const rendered = async (cacheMisses: boolean) => {
	using faux = scriptedFaux({ transcript: systemMessagesFirst });
	await using h = await start({ faux, globalSettings: { notices: { cacheMisses } } });
	await twoPrompts(h, dropTool(h));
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
