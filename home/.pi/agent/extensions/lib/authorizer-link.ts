import type { Authorizer } from '@gotgenes/pi-permission-system';
import { scoped } from './session-scope.ts';

// an extension that adds a link to pi-permission-system's authorizerChain, under the name config.json lists
export const authorizerLink = (name: string, authorize: Authorizer['authorize']) =>
	scoped((pi, scope) => {
		// every extension has had its session_start by now, so the service is published and no tool can have asked yet
		const stop = pi.on('before_agent_start', async (_event, ctx) => {
			// this fires on every prompt, and a second registration throws
			stop();
			// a project may leave the package out, and then there is no chain to link into
			if (!pi.getCommands().some((command) => command.name.startsWith('permission-system:'))) return;
			// the package ships TypeScript, which node will not load from node_modules, and the schema script runs in node
			const { getPermissionsService } = await import('@gotgenes/pi-permission-system');
			const service = getPermissionsService(ctx.sessionManager.getSessionId());
			if (!service)
				throw new Error(
					`${name}: pi-permission-system is loaded but published no service, so the link is not registered`,
				);
			scope.defer(service.registerAuthorizer(name, authorize));
		});
	});
