import { fauxAssistantMessage } from '@earendil-works/pi-ai';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { env } from 'node:process';
import { test } from 'node:test';
import { overrideEnv } from '#lib/env';
import { extension, type Harness, startSession } from './harness.ts';

const unset = () => overrideEnv({ TMPDIR: undefined, CLAUDE_CODE_TMPDIR: undefined });
const start = () => startSession({ extensions: [extension('session-tmpdir')] });
const dirOf = ({ session }: Harness) =>
	`/tmp/agents-${process.getuid?.()}/session-${session.sessionManager.getSessionId()}`;

test('gives a session a private TMPDIR, in and out of the sandbox, until it ends', async () => {
	using restoreEnv = unset();
	let dir: string;
	{
		await using harness = await start();
		dir = dirOf(harness);
		assert.deepEqual([env.TMPDIR, env.CLAUDE_CODE_TMPDIR], [dir, dir]);
		assert.equal((await stat(dir)).mode & 0o777, 0o700);
	}
	assert.deepEqual([env.TMPDIR, env.CLAUDE_CODE_TMPDIR], [undefined, undefined]);
	assert.equal(existsSync(dir), false, 'an unused directory is removed');
});

test('keeps what a session left behind', async () => {
	using restoreEnv = unset();
	await using cleanup = new AsyncDisposableStack();
	const harness = await start();
	const dir = dirOf(harness);
	cleanup.defer(() => rm(dir, { recursive: true }));
	await writeFile(join(dir, 'kept'), '');
	await harness[Symbol.asyncDispose]();
	assert.ok(existsSync(join(dir, 'kept')));
});

test('shares the directory with a subagent, which leaves it in place', async () => {
	using restoreEnv = unset();
	await using cleanup = new AsyncDisposableStack();
	const parent = await start();
	// pi compiles the child's extensions into the parent's TMPDIR, so ending the parent leaves it
	cleanup.defer(() => rm(dirOf(parent), { recursive: true, force: true }));
	cleanup.use(parent);
	{
		await using child = await start();
		assert.equal(env.TMPDIR, dirOf(parent));
		assert.equal(existsSync(dirOf(child)), false);
	}
	assert.equal(env.TMPDIR, dirOf(parent));
	assert.ok(existsSync(dirOf(parent)));
});

test('restores a directory wiped while the session runs', async () => {
	using restoreEnv = unset();
	await using harness = await start();
	await rm(dirOf(harness), { recursive: true });
	harness.respond(fauxAssistantMessage('done'));
	await harness.session.prompt('go');
	assert.ok(existsSync(dirOf(harness)));
});
