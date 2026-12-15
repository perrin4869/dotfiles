import { fauxAssistantMessage } from '@earendil-works/pi-ai';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startSession } from './harness.ts';

// the faux answers a request with nothing queued with an error reply, so a short script shows only at these points
test('throws on disposal when the scripted model outran its replies', async () => {
	const h = await startSession({});
	h.respond(fauxAssistantMessage('one'));
	await h.session.prompt('first');
	await h.session.prompt('second');
	await assert.rejects(async () => h[Symbol.asyncDispose](), /ran out: 2 requests for 1 scripted replies/);
});

test('throws on respond() when the script was outrun before it', async () => {
	const h = await startSession({});
	h.respond(fauxAssistantMessage('one'));
	await h.session.prompt('first');
	await h.session.prompt('second');
	assert.throws(() => h.respond(fauxAssistantMessage('three')), /ran out: 2 requests for 1 scripted replies/);
	await assert.rejects(async () => h[Symbol.asyncDispose](), /ran out/);
});

test('allows replies left over', async () => {
	await using h = await startSession({});
	h.respond(fauxAssistantMessage('one'), fauxAssistantMessage('two'), fauxAssistantMessage('three'));
	await h.session.prompt('first');
});
