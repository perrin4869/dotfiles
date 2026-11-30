import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai';
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtempDisposable } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Type } from 'typebox';
import { Value } from 'typebox/value';
import { overrideEnv } from '#lib/env';
import { extension, packageExtension, startSession } from './harness.ts';

const permissionSystem = await packageExtension('@gotgenes/pi-permission-system');

// the tracked config, which is the policy these tests hold to
const TRACKED = join(import.meta.dirname, '../pi-permission-system/config.json');

const Decision = Type.Object({ surface: Type.String(), resolution: Type.String() });

// what each command decided, in order, through a real session in an agent directory holding a copy of the config and
// nothing else. The session's cwd does not exist, so an allowed command runs nothing.
async function decide(commands: string[], agentDir: string) {
	const verdicts = commands.map((): string[] => []);
	let decided = 0;
	using restoreEnv = overrideEnv({ PI_CODING_AGENT_DIR: agentDir });
	await using harness = await startSession({
		extensions: [permissionSystem, extension('bash-syntax-link')],
		factories: [
			(pi) => {
				pi.events.on('permissions:decision', (event) => {
					if (Value.Check(Decision, event) && event.surface === 'bash') verdicts[decided]?.push(event.resolution);
				});
			},
		],
	});
	for (const command of commands) {
		harness.respond(
			fauxAssistantMessage(fauxToolCall('bash', { command }), { stopReason: 'toolUse' }),
			fauxAssistantMessage('done'),
		);
		await harness.session.prompt('go');
		decided++;
	}
	return verdicts;
}

// the tracked config, where a session started in that directory loads it
async function writeConfig(agentDir: string) {
	await mkdir(join(agentDir, 'extensions/pi-permission-system'), { recursive: true });
	await copyFile(TRACKED, join(agentDir, 'extensions/pi-permission-system/config.json'));
}

const EVERYDAY = [
	'git status',
	'git commit -m x',
	'git switch -c y',
	'gh pr view 7077',
	'npm test',
	'npx tsc -p .',
	'node --test',
	'make test',
	'mkdir -p a',
	'cp a b',
	'mv a b',
	'rm a',
	'sed -i s/a/b/ f',
	'jq .x f',
	'echo hi',
	'sleep 1',
];

const UNDOABLE = [
	'git push origin master',
	'git reset --hard HEAD~1',
	'git clean -fd',
	'git restore f',
	'git checkout -- f',
	'git stash clear',
	'npm publish',
	'find . -delete',
	'curl example.com',
	'sh -c x',
	'eval x',
];

const FORBIDDEN = [
	'rm -r build',
	'rm -rf build',
	'gh auth token',
	'gh pr merge 7051 --squash',
	'gh api graphql -f query=mutation{mergePullRequest(input:{pullRequestId:"PR_x"})}',
];

test('lets the everyday toolchain run', async () => {
	await using agent = await mkdtempDisposable(join(tmpdir(), 'pi-permission-config-'));
	await writeConfig(agent.path);
	assert.deepEqual(
		await decide(EVERYDAY, agent.path),
		EVERYDAY.map(() => ['policy_allow']),
	);
});

test('settles an assignment and a loop instead of prompting about them', async () => {
	await using agent = await mkdtempDisposable(join(tmpdir(), 'pi-permission-config-'));
	await writeConfig(agent.path);
	assert.deepEqual(await decide(['f=/path', 'for x in a b; do git add "$x"; done'], agent.path), [
		['authorizer_allowed'],
		['authorizer_allowed'],
	]);
});

test('asks before work a mistake would have to undo', async () => {
	await using agent = await mkdtempDisposable(join(tmpdir(), 'pi-permission-config-'));
	await writeConfig(agent.path);
	assert.deepEqual(
		await decide(UNDOABLE, agent.path),
		UNDOABLE.map(() => ['user_denied']),
	);
});

test('denies what no prompt should reach', async () => {
	await using agent = await mkdtempDisposable(join(tmpdir(), 'pi-permission-config-'));
	await writeConfig(agent.path);
	assert.deepEqual(
		await decide(FORBIDDEN, agent.path),
		FORBIDDEN.map(() => ['policy_deny']),
	);
});
