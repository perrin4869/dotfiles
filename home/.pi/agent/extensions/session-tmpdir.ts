import { mkdir, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { env } from 'node:process';
import { overrideEnv } from '#lib/env';
import { scoped } from '#lib/session-scope';

// the only directory in /tmp the sandbox runtime makes writable
const agentsTmp = () => `/tmp/agents-${process.getuid?.()}`;

const makePrivate = (dir: string) => mkdir(dir, { recursive: true, mode: 0o700 });

// a TMPDIR per session, named after it and shared by its subagents; what a session leaves in it stays
export default scoped((pi, scope) => {
	pi.on('session_start', async (_event, ctx) => {
		// a subagent, in this process or its own, finds its parent's
		if (env.CLAUDE_CODE_TMPDIR) return;
		const dir = join(agentsTmp(), `session-${ctx.sessionManager.getSessionId()}`);
		await makePrivate(dir);
		// rmdir takes only an empty directory
		scope.defer(() => rmdir(dir).catch(() => undefined));
		// the sandbox runtime replaces TMPDIR in the commands it wraps with CLAUDE_CODE_TMPDIR
		scope.use(overrideEnv({ TMPDIR: dir, CLAUDE_CODE_TMPDIR: dir }));
		// wiping the agents' directory by hand takes a running session's with it
		pi.on('before_agent_start', async () => {
			await makePrivate(dir);
		});
	});
});
