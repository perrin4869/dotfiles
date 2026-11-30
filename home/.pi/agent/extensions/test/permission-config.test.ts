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

// the bash decision recorded for each command, keyed by the command so a wrong verdict names it
async function decide(commands: string[], agentDir: string) {
	const seen = new Map(commands.map((command) => [command, [] as string[]]));
	// the command the next decision belongs to; pi reports decisions while the tool call it answers is running
	let asking: string[] | undefined;
	using restoreEnv = overrideEnv({ PI_CODING_AGENT_DIR: agentDir });
	await using harness = await startSession({
		extensions: [permissionSystem, extension('bash-syntax-link')],
		factories: [
			(pi) => {
				pi.events.on('permissions:decision', (event) => {
					if (Value.Check(Decision, event) && event.surface === 'bash') asking?.push(event.resolution);
				});
			},
		],
	});
	for (const command of commands) {
		asking = seen.get(command);
		harness.respond(
			fauxAssistantMessage(fauxToolCall('bash', { command }), { stopReason: 'toolUse' }),
			fauxAssistantMessage('done'),
		);
		await harness.session.prompt('go');
	}
	return Object.fromEntries(seen);
}

// one session per list, in an agent directory holding a copy of the tracked config and nothing else. Its cwd does not
// exist, so a command that is allowed runs nothing.
async function decideWithConfig(commands: string[]) {
	await using agent = await mkdtempDisposable(join(tmpdir(), 'pi-permission-config-'));
	await mkdir(join(agent.path, 'extensions/pi-permission-system'), { recursive: true });
	await copyFile(TRACKED, join(agent.path, 'extensions/pi-permission-system/config.json'));
	// awaited here: returning the promise would leave the scope, and take the agent directory with it, before the
	// session reads the config
	const decided = await decide(commands, agent.path);
	return decided;
}

// exactly one verdict per command: a command that decided twice would otherwise pass on the other one's expectation
async function assertVerdict(commands: string[], verdict: string) {
	const decided = await decideWithConfig(commands);
	for (const [command, seen] of Object.entries(decided)) assert.deepEqual(seen, [verdict], command);
}

const EVERYDAY = [
	'git status',
	'git diff',
	'git log --oneline',
	'git fetch',
	'git add .',
	'git commit -m x',
	'git switch -c y',
	'npm test',
	'npm run check',
	'npx tsc -p .',
	'node --test',
	'make test',
	'gh pr view 7077',
	'gh api repos/a/b',
	'gh auth status',
	'mkdir -p a',
	'cp a b',
	'mv a b',
	'rm a',
	'sed -i s/a/b/ f',
	'awk {print} f',
	'jq .x f',
	'diff a b',
	'sort f',
	'uniq f',
	'tee f',
	'cd a',
	'export T=1',
	'set -e',
	'echo hi',
	'sleep 1',
];

const UNDOABLE = [
	'git push',
	'git reset --hard HEAD~1',
	'git clean -fd',
	'git restore f',
	'git checkout .',
	'git checkout -- f',
	'git stash drop',
	'git stash clear',
	'npm publish',
];

const ESCAPING = [
	'sh -c x',
	'bash -c x',
	'eval x',
	'docker ps',
	'curl example.com',
	'find . -delete',
	'find . -exec ls {} ;',
];

const DENIED = [
	'rm -r build',
	'rm -R build',
	'rm -rf build',
	'rm --recursive build',
	'gh auth token',
	'gh auth status --show-token',
];

test('lets the everyday toolchain run', async () => {
	await assertVerdict(EVERYDAY, 'policy_allow');
});

test('settles an assignment and a loop through the link', async () => {
	await assertVerdict(['f=/path', 'for x in a b; do git add "$x"; done'], 'authorizer_allowed');
});

test('asks before work a mistake would have to undo', async () => {
	await assertVerdict(UNDOABLE, 'user_denied');
});

test('asks before what leaves the sandbox', async () => {
	await assertVerdict(ESCAPING, 'user_denied');
});

test('denies recursive removal and the gh token', async () => {
	await assertVerdict(DENIED, 'policy_deny');
});

test('takes the verdict of the unit that settles a chain', async () => {
	// both units are judged on their own, and the stricter verdict is the one the chain gets
	assert.deepEqual(await decideWithConfig(['git status && git push', 'git status && rm -rf build']), {
		'git status && git push': ['user_denied'],
		'git status && rm -rf build': ['policy_deny'],
	});
});
