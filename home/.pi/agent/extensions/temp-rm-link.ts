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

// no rm option takes a separate value, so every positional is a path
function parseRm(command: string) {
	const [, ...args] = command.split(/\s+/);
	return parseArgs({ args, strict: false, allowPositionals: true });
}

// -r, -R and --recursive, which rm also takes shortened, wherever they are among the arguments
const isRecursive = (command: string) =>
	Object.keys(parseRm(command).values).some((flag) => flag === 'R' || 'recursive'.startsWith(flag));

const staysInTmp = (command: string) =>
	PLAIN.test(command) &&
	parseRm(command).positionals.every((path) => isAbsolute(path) && resolve(path).startsWith(agentsTmp() + sep));

const authorizer: Authorizer['authorize'] = async ({ accessIntent }) => {
	if (accessIntent?.surface !== 'bash') return { kind: 'defer' };
	// the config asks about every rm with a dash in it, since a pattern cannot tell a flag from a file name
	const removals = (accessIntent.askingUnits ?? []).filter(({ command }) => /^rm\s/.test(command));
	if (removals.length === 0) return { kind: 'defer' };
	return removals.some(({ command }) => isRecursive(command) && !staysInTmp(command))
		? { kind: 'deny', reason: `rm -r is only allowed on literal absolute paths inside ${agentsTmp()}` }
		: { kind: 'allow_units', units: removals.map(({ command }) => command) };
};

export default authorizerLink('temp-rm', authorizer);
