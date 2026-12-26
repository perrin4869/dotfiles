import type { Authorizer } from '@gotgenes/pi-permission-system';
import { Type } from 'typebox';
import { Value } from 'typebox/value';
import { scoped } from './session-scope.ts';

const Ready = Type.Object({ sessionId: Type.String() });

// an extension that adds a link to pi-permission-system's authorizerChain, under the name config.json lists. In a
// project that leaves the package out, the event never comes
export const authorizerLink = (name: string, authorize: Authorizer['authorize']) =>
	scoped((pi, scope) => {
		const stop = scope.defer(
			pi.events.on('permissions:ready', async (data) => {
				// it repeats, and a second registration throws
				stop();
				const { sessionId } = Value.Parse(Ready, data);
				// the package ships TypeScript, which node will not load from node_modules, and the schema script runs in node
				const { getPermissionsService } = await import('@gotgenes/pi-permission-system');
				const service = getPermissionsService(sessionId);
				if (!service) throw new Error(`${name}: pi-permission-system published no service`);
				scope.defer(service.registerAuthorizer(name, authorize));
			}),
		);
	});
