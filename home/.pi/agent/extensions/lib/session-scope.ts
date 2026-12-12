import type { ExtensionAPI, ExtensionFactory } from '@earendil-works/pi-coding-agent';

type OnDispose = () => PromiseLike<void> | void;

// what an extension holds for its session; both return their argument, so a cleanup can also be called directly
export type Scope = Pick<AsyncDisposableStack, 'use'> & { defer: <T extends OnDispose>(onDispose: T) => T };

// an extension that holds things for its session: what it adds to the scope is released, last first, when the session
// ends. pi loads an extension instance per session, so a scope per instance is one per session
export const scoped =
	(factory: (pi: ExtensionAPI, scope: Scope) => void): ExtensionFactory =>
	(pi) => {
		const stack = new AsyncDisposableStack();
		pi.on('session_shutdown', () => stack.disposeAsync());
		factory(pi, {
			use: stack.use.bind(stack),
			defer: (onDispose) => {
				stack.defer(onDispose);
				return onDispose;
			},
		});
	};
