import type { Authorizer } from '@gotgenes/pi-permission-system';
import { realpath } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { Parser } from 'web-tree-sitter';
import { scoped } from '#lib/session-scope';
import { getParser } from '#lib/tree-sitter';

// An authorizer link for pi-permission-system: allows a recursive rm inside the agents' temporary directory and denies
// it anywhere else. A link and not a pattern, since patterns expand no uid and a `*` in one also matches `..`.
const LINK = 'temp-rm';

const agentsTmp = () => `/tmp/agents-${process.getuid?.()}`;

const FLAG = /^-(?:[a-zA-Z]+|-[a-z-]+)$/;
// an absolute path the shell passes on as written: no glob, brace, expansion, quote or escape
const LITERAL_PATH = /^\/[\w./+@%,:=-]+$/;

// the arguments of a unit that is one plain rm command
function rmArguments(parser: Parser, unit: string): string[] | undefined {
	using trees = new DisposableStack();
	const root = trees.adopt(parser.parse(unit), (parsed) => parsed?.delete())?.rootNode;
	if (root === undefined || root.hasError || root.namedChildren.length !== 1) return undefined;
	const command = root.namedChildren[0];
	if (command?.type !== 'command') return undefined;
	const [name, ...args] = command.namedChildren;
	return name?.text === 'rm' ? args.map((arg) => arg.text) : undefined;
}

// rm follows a symlink in the middle of a path, so where the parent really is decides
async function insideTmp(path: string) {
	const target = resolve(path);
	const parent = await realpath(dirname(target)).catch(() => undefined);
	return parent !== undefined && join(parent, target.slice(dirname(target).length)).startsWith(agentsTmp() + sep);
}

async function staysInTmp(args: string[]) {
	const paths = args.filter((arg) => !FLAG.test(arg));
	if (paths.length === 0 || !paths.every((path) => LITERAL_PATH.test(path))) return false;
	return (await Promise.all(paths.map(insideTmp))).every(Boolean);
}

const RECURSIVE_RM = /^rm\s+(?:-[rR]|--recursive)/;

const authorizer: Authorizer['authorize'] = async ({ accessIntent }) => {
	if (accessIntent?.surface !== 'bash') return { kind: 'defer' };
	const removals = (accessIntent.askingUnits ?? []).filter(({ command }) => RECURSIVE_RM.test(command));
	if (removals.length === 0) return { kind: 'defer' };
	const bash = await getParser().catch(() => undefined);
	for (const { command } of removals) {
		const args = bash && rmArguments(bash, command);
		if (!args || !(await staysInTmp(args)))
			return { kind: 'deny', reason: `rm -r is only allowed on literal absolute paths inside ${agentsTmp()}` };
	}
	return { kind: 'allow_units', units: removals.map(({ command }) => command) };
};

export default scoped((pi, scope) => {
	// every extension has had its session_start by now, so the service is published and no tool can have asked yet
	const stop = pi.on('before_agent_start', async (_event, ctx) => {
		const service = await import('@gotgenes/pi-permission-system')
			.then(({ getPermissionsService }) => getPermissionsService(ctx.sessionManager.getSessionId()))
			.catch(() => undefined);
		// pi-permission-system itself warns about a link the chain names and nobody registered
		if (!service) return;
		scope.defer(service.registerAuthorizer(LINK, authorizer));
		stop();
	});
});
