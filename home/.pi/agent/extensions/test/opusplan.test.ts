import { fauxAssistantMessage } from '@earendil-works/pi-ai';
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import {
	type BindOptions,
	extension,
	type Harness,
	type HarnessOptions,
	type NotifyListener,
	packageExtension,
	startSession,
} from './harness.ts';

// opusplan reads pi-plan-mode's state from its session entries, so these run against the real package
const planMode = await packageExtension('@narumitw/pi-plan-mode');
const models = [{ id: 'start' }, { id: 'plan' }, { id: 'execute' }];
const SETTINGS = { opusplan: { plan: 'faux/plan', execute: 'faux/execute' } };

const start = (options: Partial<HarnessOptions & BindOptions> = {}) =>
	startSession({
		extensions: [planMode, extension('opusplan')],
		models,
		model: 'start',
		projectSettings: SETTINGS,
		...options,
	});

async function selectOpusplan(h: Harness) {
	const model = h.session.modelRuntime.getModel('opusplan', 'opusplan');
	assert.ok(model);
	await h.session.setModel(model);
}

// the model that answered a turn, which differs from the selection while opusplan routes
async function turn(h: Harness) {
	h.respond(fauxAssistantMessage('ok'));
	await h.session.prompt('go');
	const last = h.session.messages.findLast((m) => m.role === 'assistant');
	return last?.role === 'assistant' ? last.model : undefined;
}

test('does nothing unless selected', async () => {
	await using h = await start();
	assert.equal(await turn(h), 'start');
});

test('answers on the execute model outside plan mode', async () => {
	await using h = await start();
	await selectOpusplan(h);
	assert.equal(await turn(h), 'execute');
	assert.equal(h.session.model?.id, 'opusplan');
});

test('answers on the plan model while planning', async () => {
	await using h = await start();
	await selectOpusplan(h);
	await h.session.prompt('/plan start');
	assert.equal(await turn(h), 'plan');
	await h.session.prompt('/plan exit');
	assert.equal(await turn(h), 'execute');
});

test('selecting the model it answers on turns it off', async () => {
	await using h = await start();
	await selectOpusplan(h);
	assert.equal(await turn(h), 'execute');
	// a faux model, since the session is on opusplan's provider
	const model = h.session.modelRuntime.getModel('faux', 'execute');
	assert.ok(model);
	await h.session.setModel(model);
	await h.session.prompt('/plan start');
	assert.equal(await turn(h), 'execute');
});

test('project settings override global ones per field', async () => {
	await using h = await start({ globalSettings: SETTINGS, projectSettings: { opusplan: { execute: 'faux/start' } } });
	await selectOpusplan(h);
	assert.equal(await turn(h), 'start');
	await h.session.prompt('/plan start');
	assert.equal(await turn(h), 'plan');
});

test('ignores the settings of an untrusted project', async () => {
	await using h = await start({
		globalSettings: { opusplan: { execute: 'faux/start' } },
		projectSettings: SETTINGS,
		projectTrusted: false,
	});
	await selectOpusplan(h);
	assert.equal(await turn(h), 'start');
});

test('stays selected through /reload', async () => {
	await using h = await start();
	await selectOpusplan(h);
	await h.session.reload();
	assert.equal(await turn(h), 'execute');
});

test('warns about an unknown model when selected', async () => {
	const notify = mock.fn<NotifyListener>();
	await using h = await start({
		projectSettings: { opusplan: { plan: 'faux/missing', execute: 'faux/execute' } },
		ui: { notify },
	});
	assert.equal(notify.mock.callCount(), 0);
	await selectOpusplan(h);
	assert.deepEqual(
		notify.mock.calls.map((call) => call.arguments),
		[['opusplan: faux/missing is not a known model', 'warning']],
	);
});

test('fails the request when the model to answer on is unknown', async () => {
	await using h = await start({ projectSettings: { opusplan: { plan: 'faux/plan', execute: 'faux/missing' } } });
	await selectOpusplan(h);
	await h.session.prompt('go');
	const last = h.session.messages.findLast((m) => m.role === 'assistant');
	assert.equal(last?.role === 'assistant' && last.stopReason, 'error');
	assert.match(last?.role === 'assistant' ? (last.errorMessage ?? '') : '', /faux\/missing is not a known model/);
});

test('warns once about invalid settings and falls back to the defaults', async () => {
	const notify = mock.fn<NotifyListener>();
	await using h = await start({ projectSettings: { opusplan: { plan: 'no-provider' } }, ui: { notify } });
	await selectOpusplan(h);
	await selectOpusplan(h);
	assert.equal(notify.mock.calls.filter((call) => call.arguments[0].startsWith('ignoring invalid settings')).length, 1);
});
