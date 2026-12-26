import type { Authorizer } from '@gotgenes/pi-permission-system';
import { resolve, sep } from 'node:path';
import { getuid } from 'node:process';
import { authorizerLink } from '#lib/authorizer-link';

// An authorizer link for pi-permission-system: allows a recursive rm inside the agents' temporary directory and denies
// it anywhere else. A link and not a pattern, since patterns expand no uid and a `*` in one also matches `..`.
const agentsTmp = () => `/tmp/agents-${getuid!()}`;

const FLAG = /^-(?:[a-zA-Z]+|-[a-z-]+)$/;
// an absolute path the shell passes on as written: no glob, brace, expansion, quote or escape
const LITERAL_PATH = /^\/[\w./+@%,:=-]+$/;

// every word is plain, so splitting on whitespace reads the command as the shell does
function staysInTmp(command: string) {
	const paths = command
		.split(/\s+/)
		.slice(1)
		.filter((word) => !FLAG.test(word));
	return (
		paths.length > 0 && paths.every((path) => LITERAL_PATH.test(path) && resolve(path).startsWith(agentsTmp() + sep))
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
