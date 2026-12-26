import type { Authorizer } from '@gotgenes/pi-permission-system';
import { isAbsolute, resolve, sep } from 'node:path';
import { getuid } from 'node:process';
import { parseArgs } from 'node:util';
import { authorizerLink } from '#lib/authorizer-link';

// An authorizer link for pi-permission-system: allows a recursive rm inside the agents' temporary directory and denies
// it anywhere else. A link and not a pattern, since patterns expand no uid and a `*` in one also matches `..`.
const agentsTmp = () => `/tmp/agents-${getuid!()}`;

// words the shell passes on as written: no quote, escape, expansion, glob or operator
const PLAIN = /^[\w\s./+@%,:=-]+$/;

function staysInTmp(command: string) {
	if (!PLAIN.test(command)) return false;
	const [, ...args] = command.split(/\s+/);
	// no rm option takes a separate value, so every positional is a path
	const { positionals } = parseArgs({ args, strict: false, allowPositionals: true });
	return (
		positionals.length > 0 &&
		positionals.every((path) => isAbsolute(path) && resolve(path).startsWith(agentsTmp() + sep))
	);
}

const RECURSIVE_RM = /^rm\s+(?:-[rR]|--recursive)/;

const authorizer: Authorizer['authorize'] = async ({ accessIntent }) => {
	if (accessIntent?.surface !== 'bash') return { kind: 'defer' };
	const removals = (accessIntent.askingUnits ?? []).filter(({ command }) => RECURSIVE_RM.test(command));
	if (removals.length === 0) return { kind: 'defer' };
	if (!removals.every(({ command }) => staysInTmp(command)))
		return { kind: 'deny', reason: `rm -r is only allowed on literal absolute paths inside ${agentsTmp()}` };
	return { kind: 'allow_units', units: removals.map(({ command }) => command) };
};

export default authorizerLink('temp-rm', authorizer);
