import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { getuid } from 'node:process';
import { test } from 'node:test';
import { Type } from 'typebox';
import { Value } from 'typebox/value';
import { overrideEnv } from '#lib/env';
import { extension, packageExtension, startSession } from './harness.ts';

const permissionSystem = await packageExtension('@gotgenes/pi-permission-system');

// an agent directory holding the tracked config, through a symlink, with the review log off so a run writes nothing
const AGENT_DIR = join(import.meta.dirname, 'fixtures', 'permission-config-agent');

const Decision = Type.Object({ surface: Type.String(), resolution: Type.String() });

// what each command decided, in order: one container per command, filled while that command's own tool call runs. The
// session's cwd does not exist, so a command that is allowed runs nothing.
async function decide(commands: string[]) {
	let asking: string[] = [];
	using restoreEnv = overrideEnv({ PI_CODING_AGENT_DIR: AGENT_DIR });
	await using harness = await startSession({
		extensions: [permissionSystem, extension('bash-syntax-link'), extension('temp-rm-link')],
		factories: [
			(pi) => {
				pi.events.on('permissions:decision', (event) => {
					if (Value.Check(Decision, event) && event.surface === 'bash') asking.push(event.resolution);
				});
			},
		],
	});
	const decisions: string[][] = [];
	for (const command of commands) {
		asking = [];
		harness.respond(
			fauxAssistantMessage(fauxToolCall('bash', { command }), { stopReason: 'toolUse' }),
			fauxAssistantMessage('done'),
		);
		await harness.session.prompt('go');
		decisions.push(asking);
	}
	return decisions;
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
	'gh auth token',
	'gh pr merge 7051 --squash',
	'gh api graphql -f query=mutation{mergePullRequest(input:{pullRequestId:"PR_x"})}',
];

test('lets the everyday toolchain run', async () => {
	assert.deepEqual(
		await decide(EVERYDAY),
		EVERYDAY.map(() => ['policy_allow']),
	);
});

test('settles an assignment and a loop instead of prompting about them', async () => {
	assert.deepEqual(await decide(['f=/path', 'for x in a b; do git add "$x"; done']), [
		['authorizer_allowed'],
		['authorizer_allowed'],
	]);
});

test('asks before work a mistake would have to undo', async () => {
	assert.deepEqual(
		await decide(UNDOABLE),
		UNDOABLE.map(() => ['user_denied']),
	);
});

test('denies what no prompt should reach', async () => {
	assert.deepEqual(
		await decide(FORBIDDEN),
		FORBIDDEN.map(() => ['policy_deny']),
	);
});

const TMP = `/tmp/agents-${getuid!()}`;

test('lets an rm that is not recursive run, whatever its dashes', async () => {
	const commands = ['rm -f a', 'rm my-file', 'rm -f "$file"', 'rm -- -r'];
	assert.deepEqual(
		await decide(commands),
		commands.map(() => ['authorizer_allowed']),
	);
});

test('lets a recursive rm run inside the agents temporary directory only', async () => {
	const allowed = [
		`rm -r ${TMP}/a`,
		`rm -rf ${TMP}/a/b ${TMP}/c`,
		`rm -r --interactive=never -- ${TMP}/a`,
		`rm -fr ${TMP}/a`,
	];
	const denied = [
		'rm -r build',
		'rm -rf build',
		'rm -fr build',
		'rm -f -r build',
		'rm -vR build',
		'rm build -r',
		'rm --recurs build',
		'rm a && rm -fr build',
		`rm -rf ${TMP}0/a`,
		`rm -rf ${TMP}/a/{a,b}`,
		'rm -rf $TMPDIR/a',
		`rm -rf "${TMP}/a"`,
		`rm -rf ${TMP}/a\\ /b`,
		`rm -rf ${TMP}/$(id)`,
		`rm -r ${TMP}/a -- -build`,
		// reaches it from any directory this deep, but the command may have changed to another
		`rm -r ${'../'.repeat(20)}${TMP.slice(1)}/a`,
		`rm -r --force build ${TMP}/a`,
		`rm -rf ${TMP}/../agents-other/a`,
		`rm -rf ${TMP}/`,
	];
	// external_directory refuses these before the bash rules are read
	const outside = [`rm -rf ${TMP}`, `rm -rf ${TMP}/a /etc`, `rm -rf ${TMP}/../a`, `rm -rf ${TMP}/a/..`];
	assert.deepEqual(await decide([...allowed, ...denied, ...outside]), [
		...allowed.map(() => ['authorizer_allowed']),
		...denied.map(() => ['authorizer_denied']),
		...outside.map(() => []),
	]);
});
