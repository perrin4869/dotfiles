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
	selectModel,
	startSession,
} from './harness.ts';

// plan-router reads pi-plan-mode's state from its session entries, so these run against the real package
const planMode = await packageExtension('@narumitw/pi-plan-mode');
const models = [{ id: 'start' }, { id: 'plan' }, { id: 'execute' }];
const SETTINGS = { planRouter: { plan: 'faux/plan', execute: 'faux/execute' } };

const start = (options: Partial<HarnessOptions & BindOptions> = {}) =>
	startSession({
		extensions: [planMode, extension('plan-router')],
		models,
		model: 'start',
		projectSettings: SETTINGS,
		...options,
	});

const selectRouter = (h: Harness) => selectModel(h.session, 'auto', 'plan-router');

// the model that answered a turn, which differs from the selection while the router routes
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
	await selectRouter(h);
	assert.equal(await turn(h), 'execute');
	assert.equal(h.session.model?.id, 'auto');
});

test('answers on the plan model while planning', async () => {
	await using h = await start();
	await selectRouter(h);
	await h.session.prompt('/plan start');
	assert.equal(await turn(h), 'plan');
	await h.session.prompt('/plan exit');
	assert.equal(await turn(h), 'execute');
});

test('selecting the model it answers on turns it off', async () => {
	await using h = await start();
	await selectRouter(h);
	assert.equal(await turn(h), 'execute');
	await selectModel(h.session, 'execute', 'faux');
	await h.session.prompt('/plan start');
	assert.equal(await turn(h), 'execute');
});

test('project settings override global ones per field', async () => {
	await using h = await start({ globalSettings: SETTINGS, projectSettings: { planRouter: { execute: 'faux/start' } } });
	await selectRouter(h);
	assert.equal(await turn(h), 'start');
	await h.session.prompt('/plan start');
	assert.equal(await turn(h), 'plan');
});

test('ignores the settings of an untrusted project', async () => {
	await using h = await start({
		globalSettings: { planRouter: { plan: 'faux/plan', execute: 'faux/start' } },
		projectSettings: SETTINGS,
		projectTrusted: false,
	});
	await selectRouter(h);
	assert.equal(await turn(h), 'start');
});

test('stays selected through /reload', async () => {
	await using h = await start();
	await selectRouter(h);
	await h.session.reload();
	assert.equal(await turn(h), 'execute');
});

test('warns about an unknown model when selected', async () => {
	const notify = mock.fn<NotifyListener>();
	await using h = await start({
		projectSettings: { planRouter: { plan: 'faux/missing', execute: 'faux/execute' } },
		ui: { notify },
	});
	assert.equal(notify.mock.callCount(), 0);
	await selectRouter(h);
	assert.deepEqual(
		notify.mock.calls.map((call) => call.arguments),
		[['plan-router: faux/missing is not a known model', 'warning']],
	);
});

test('warns when plan and execute are the same model', async () => {
	const notify = mock.fn<NotifyListener>();
	await using h = await start({
		projectSettings: { planRouter: { plan: 'faux/plan', execute: 'faux/plan' } },
		ui: { notify },
	});
	await selectRouter(h);
	assert.deepEqual(
		notify.mock.calls.map((call) => call.arguments),
		[['plan-router: plan and execute are both faux/plan; select it directly instead', 'warning']],
	);
});

test('warns until both models are set, and fails the requests', async () => {
	const notify = mock.fn<NotifyListener>();
	await using h = await start({ projectSettings: {}, ui: { notify } });
	await selectRouter(h);
	assert.deepEqual(
		notify.mock.calls.map((call) => call.arguments),
		[['plan-router: set planRouter.plan and planRouter.execute in settings', 'warning']],
	);
	await h.session.prompt('go');
	const last = h.session.messages.findLast((m) => m.role === 'assistant');
	assert.equal(last?.role === 'assistant' && last.stopReason, 'error');
	assert.match(
		last?.role === 'assistant' ? (last.errorMessage ?? '') : '',
		/set planRouter\.plan and planRouter\.execute/,
	);
});

test('treats a section with one model as invalid', async () => {
	const notify = mock.fn<NotifyListener>();
	await using h = await start({ projectSettings: { planRouter: { plan: 'faux/plan' } }, ui: { notify } });
	await selectRouter(h);
	assert.deepEqual(
		notify.mock.calls.map((call) => call.arguments),
		[
			['ignoring invalid settings: planRouter must have required properties execute', 'warning'],
			['plan-router: set planRouter.plan and planRouter.execute in settings', 'warning'],
		],
	);
});

test('fails the request when the model to answer on is unknown', async () => {
	await using h = await start({ projectSettings: { planRouter: { plan: 'faux/plan', execute: 'faux/missing' } } });
	await selectRouter(h);
	await h.session.prompt('go');
	const last = h.session.messages.findLast((m) => m.role === 'assistant');
	assert.equal(last?.role === 'assistant' && last.stopReason, 'error');
	assert.match(last?.role === 'assistant' ? (last.errorMessage ?? '') : '', /faux\/missing is not a known model/);
});

test('warns once about invalid settings', async () => {
	const notify = mock.fn<NotifyListener>();
	await using h = await start({ projectSettings: { planRouter: { plan: 'no-provider' } }, ui: { notify } });
	await selectRouter(h);
	// routing the request reads the settings again
	await h.session.prompt('go');
	assert.equal(notify.mock.calls.filter((call) => call.arguments[0].startsWith('ignoring invalid settings')).length, 1);
});
