import assert from 'node:assert/strict';
import { env } from 'node:process';
import { test } from 'node:test';
import { overrideEnv } from '#lib/env';
import { extension, startSession } from './harness.ts';

test('turns the external diff off for the git pi runs', async () => {
	using restore = overrideEnv({ GIT_EXTERNAL_DIFF: 'difft' });
	await using h = await startSession({ extensions: [extension('git-plain-diff')] });
	assert.equal(env.GIT_EXTERNAL_DIFF, undefined);
});
