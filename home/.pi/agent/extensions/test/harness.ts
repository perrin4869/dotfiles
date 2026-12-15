import type { TUI } from '@earendil-works/pi-tui';
import {
	createFauxCore,
	fauxProvider,
	type FauxModelDefinition,
	type FauxProviderHandle,
	type FauxResponseStep,
	InMemoryCredentialStore,
	InMemoryModelsStore,
	type SimpleStreamOptions,
	type StreamFunction,
} from '@earendil-works/pi-ai';
import { createProvider, registerApiProvider, unregisterApiProviders } from '@earendil-works/pi-ai/compat';
import {
	type AgentSession,
	createAgentSession,
	DefaultResourceLoader,
	type ExtensionError,
	type ExtensionFactory,
	type ExtensionUIContext,
	ModelRuntime,
	SessionManager,
	SettingsManager,
} from '@earendil-works/pi-coding-agent';
import { findPackageJSON } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Type } from 'typebox';
import { Value } from 'typebox/value';

export const extension = (name: string) => join(import.meta.dirname, '..', `${name}.ts`);

const PiManifest = Type.Object({ pi: Type.Object({ extensions: Type.Array(Type.String(), { minItems: 1 }) }) });

// where an installed package lives, e.g. <repo>/node_modules/pi-memory
export function packageDir(name: string) {
	const manifest = findPackageJSON(name, import.meta.url);
	if (manifest === undefined) throw new Error(`${name} is not installed`);
	return dirname(manifest);
}

const fileUrl = (dir: string, path: string) => pathToFileURL(join(dir, path)).href;

// an installed package's package.json
export async function packageManifest(name: string): Promise<unknown> {
	const { default: manifest } = await import(fileUrl(packageDir(name), 'package.json'), { with: { type: 'json' } });
	return manifest;
}

// an installed package's pi extension entry point, as pi resolves it from the package's `pi.extensions` manifest
export async function packageExtension(name: string) {
	const manifest = await packageManifest(name);
	if (!Value.Check(PiManifest, manifest)) throw new Error(`${name} declares no pi extension`);
	return join(packageDir(name), manifest.pi.extensions[0]);
}

// a module inside an installed package, past its `exports` map, for contract tests against its internals
export const packageModule = <T>(name: string, path: string): Promise<T> => import(fileUrl(packageDir(name), path));

export type HarnessOptions = {
	extensions?: string[];
	factories?: ExtensionFactory[];
	// the scripted model; defaults to pi-ai's fauxProvider built from provider/models; see scriptedFaux
	faux?: FauxProviderHandle;
	provider?: string;
	models?: FauxModelDefinition[];
	model?: string;
	globalSettings?: object;
	projectSettings?: object;
	// pi leaves project settings out until the project is trusted
	projectTrusted?: boolean;
};

export type NotifyListener = ExtensionUIContext['notify'];

export type BindOptions = {
	// a TUI to install as the session's UI, for extensions that need one for widgets or terminal input
	tui?: TUI;
	// members to use instead of pi's do-nothing UI, such as notify or confirm
	ui?: Partial<ExtensionUIContext>;
	// receives errors thrown by extension handlers; by default they fail whatever fired the event
	onError?: (error: ExtensionError) => void;
};

// dispose with `using`, which disposes the session
export type Harness = AsyncDisposable & {
	session: AgentSession;
	respond: (...steps: FauxResponseStep[]) => void;
};

// Everything lives in memory, so these paths are never created: pi only needs them to look for resources there.
const agentDir = '/nonexistent/pi-test/agent';
// pi keys its extension factory cache by cwd and clears it when the cwd changes, so each harness gets a directory of its
// own and with it its own module instances, the way a session does
let harnesses = 0;
const cwdFor = () => `/nonexistent/pi-test/project/${harnesses++}`;

type SettingsStorage = Parameters<typeof SettingsManager.fromStorage>[0];

// pi's settings files, held in memory per scope. pi reads and writes through withLock: the callback receives the
// current contents and returns new ones to store, or undefined to leave them as they are.
function settingsStorage(files: Record<'global' | 'project', object>): SettingsStorage {
	const contents: Record<string, string | undefined> = {
		global: JSON.stringify(files.global),
		project: JSON.stringify(files.project),
	};
	return {
		withLock: (scope, access) => {
			contents[scope] = access(contents[scope]) ?? contents[scope];
		},
	};
}

type Stream = StreamFunction<string, SimpleStreamOptions>;

// pi-claude-bridge folds system messages into one leading prompt, so a prompt change re-bills everything after it
export const systemMessagesFirst =
	(stream: Stream): Stream =>
	(model, context, options) =>
		stream(
			model,
			{
				...context,
				messages: [
					...context.messages.filter((m) => m.role === 'system'),
					...context.messages.filter((m) => m.role !== 'system'),
				],
			},
			options,
		);

// a prompt the faux model counts as `tokens` tokens: it counts 4 characters to a token
export const fauxPrompt = (tokens: number) => 'x'.repeat(tokens * 4);

// A scripted model that also serves pi-ai's global completion functions (complete, completeSimple), which
// extensions such as pi-memory call directly; pi-ai resolves those through a registry only this constructor fills.
export function scriptedFaux(
	options: {
		provider?: string;
		models?: FauxModelDefinition[];
		// wraps the scripted model's stream functions, e.g. to change what it receives
		wrapStream?: (stream: Stream) => Stream;
	} = {},
): FauxProviderHandle & Disposable {
	const core = createFauxCore({ provider: options.provider ?? 'faux', models: options.models });
	const { wrapStream = (stream) => stream } = options;
	const api = { stream: wrapStream(core.stream), streamSimple: wrapStream(core.streamSimple) };
	const provider = createProvider({
		id: core.provider,
		auth: { apiKey: { name: 'Faux', resolve: () => Promise.resolve({ auth: { apiKey: 'test' } }) } },
		models: core.models,
		api,
	});
	// the API id is unique per core, so disposing one scripted model never unregisters another's
	registerApiProvider({ api: core.api, ...api }, core.api);
	// the core's own members are the rest of the handle: api, models, getModel, state, setResponses, …
	return Object.assign({}, core, { provider, [Symbol.dispose]: () => unregisterApiProviders(core.api) });
}

// a real in-process pi session, not yet started: extensions load from their files, the model is scripted
export async function createHarness(options: HarnessOptions): Promise<Harness> {
	const cwd = cwdFor();
	const faux = options.faux ?? fauxProvider({ provider: options.provider ?? 'faux', models: options.models });
	const settingsManager = SettingsManager.fromStorage(
		settingsStorage({ global: options.globalSettings ?? {}, project: options.projectSettings ?? {} }),
		{ projectTrusted: options.projectTrusted ?? true },
	);
	const resourceLoader = new DefaultResourceLoader({
		cwd,
		agentDir,
		settingsManager,
		additionalExtensionPaths: options.extensions ?? [],
		extensionFactories: [
			(pi) => pi.registerProvider(faux.provider),
			// a turn a prompt started fails here, where pi hands the error to the caller. A run sendMessage started, as a
			// keep-alive ping does, is not awaited by anyone in a test, nor is a request outside a turn, so both are
			// left to the harness's disposal
			(pi) => {
				let prompted = false;
				pi.on('before_agent_start', (event) => {
					prompted = event.messageType === 'user';
				});
				pi.on('turn_end', () => {
					if (prompted) checkScript();
				});
			},
			...(options.factories ?? []),
		],
		noSkills: true,
		noPromptTemplates: true,
		noThemes: true,
		noContextFiles: true,
	});
	await resourceLoader.reload();
	const loadErrors = resourceLoader.getExtensions().errors;
	if (loadErrors.length > 0) throw new Error(`extensions failed to load: ${JSON.stringify(loadErrors)}`);
	// in-memory stores, so nothing is written to agentDir; pi only switches to models whose provider has credentials
	const modelRuntime = await ModelRuntime.create({
		credentials: new InMemoryCredentialStore(),
		modelsStore: new InMemoryModelsStore(),
		modelsPath: null,
	});
	await modelRuntime.setRuntimeApiKey(faux.provider.id, 'test');

	const model = options.model === undefined ? faux.getModel() : faux.getModel(options.model);
	const { session } = await createAgentSession({
		cwd,
		agentDir,
		modelRuntime,
		resourceLoader,
		settingsManager,
		sessionManager: SessionManager.inMemory(cwd),
		model,
	});

	// past its script the faux replies with an error, and pi catches what a provider throws, so the harness counts requests
	let script = { from: faux.state.callCount, replies: 0 };
	// pi runs the turn again after a handler throws, so every prompted turn that ran out throws; disposal then leaves it
	// alone, and throws for the runs no turn reported
	let reported = false;
	const checkScript = (atDisposal = false) => {
		const requests = faux.state.callCount - script.from;
		if (requests <= script.replies || (atDisposal && reported)) return;
		reported = true;
		throw new Error(`the scripted model ran out: ${requests} requests for ${script.replies} scripted replies`);
	};
	const harness: Harness = {
		session,
		respond: (...steps) => {
			script = { from: faux.state.callCount, replies: steps.length };
			reported = false;
			faux.setResponses(steps);
		},
		// the faux belongs to whoever built it, so a scriptedFaux is disposed where it was created
		// session.dispose() does not fire session_shutdown, so this does what pi does when a session ends
		[Symbol.asyncDispose]: async () => {
			await session.abort();
			await session.extensionRunner.emit({ type: 'session_shutdown', reason: 'quit' });
			session.dispose();
			checkScript(true);
		},
	};
	return harness;
}

// binds the extensions, which fires session_start; startSession does it right away, createHarness leaves it to the test
export function bindExtensions(harness: Harness, { tui, ui: overrides, onError = rethrow }: BindOptions = {}) {
	const { session } = harness;
	// pi's own do-nothing UI, which it uses until one is bound
	const ui = session.extensionRunner.getUIContext();
	// With a TUI, the two members that need one are wired to it the way pi's interactive UI does: a widget factory
	// receives the TUI, and raw input goes to the TUI's own listener list, ahead of any focused component.
	const terminal: Partial<ExtensionUIContext> = tui
		? {
				setWidget: (_key, content) => {
					if (typeof content === 'function') content(tui, ui.theme);
				},
				onTerminalInput: (handler) => tui.addInputListener(handler),
			}
		: {};
	return session.bindExtensions({ uiContext: { ...ui, ...terminal, ...overrides }, onError });
}

// pi reports errors thrown by extension handlers to onError and carries on; rethrowing rejects whatever fired the
// event, so the test fails where the handler did
function rethrow(error: ExtensionError): never {
	throw new Error(`${error.extensionPath} failed on ${error.event}: ${error.error}`, { cause: error });
}

// a started session, for the tests that need nothing between creating and starting it
export async function startSession(options: HarnessOptions & BindOptions) {
	// disposes the session if starting it fails
	await using cleanup = new AsyncDisposableStack();
	const harness = cleanup.use(await createHarness(options));
	await bindExtensions(harness, options);
	cleanup.move();
	return harness;
}

// Pretend the extension that registered this tool came from a package, e.g. 'npm:@narumitw/pi-lsp@1.0.0'. pi shares
// the extension's source with all its tools and the session, so this relabels the whole extension, in place; call it
// before bindExtensions, since extensions may read tool sources on session_start.
export function setToolSource(session: AgentSession, name: string, source: string) {
	const tool = session.extensionRunner.getAllRegisteredTools().find(({ definition }) => definition.name === name);
	if (tool === undefined) throw new Error(`no extension registered ${name}`);
	tool.sourceInfo.source = source;
}

// stand-ins for other packages' tools, accepting any input
export function stubTools(...names: string[]): ExtensionFactory {
	return (pi) => {
		for (const name of names) {
			pi.registerTool({
				name,
				label: name,
				description: name,
				parameters: Type.Object({}, { additionalProperties: true }),
				execute: () => Promise.resolve({ content: [{ type: 'text', text: 'ran' }], details: {} }),
			});
		}
	};
}

// turns a tool off through pi's own tool selection, as an extension that toggles its tools does
export const deactivateTool = (session: AgentSession, name: string) =>
	session.setActiveToolsByName(session.getActiveToolNames().filter((active) => active !== name));

export function toolResults(session: AgentSession) {
	return session.messages.flatMap((m) =>
		m.role === 'toolResult'
			? [{ isError: m.isError, text: m.content.map((c) => (c.type === 'text' ? c.text : '')).join('') }]
			: [],
	);
}
