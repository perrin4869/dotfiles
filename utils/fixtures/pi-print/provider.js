// Registers the stub endpoint so a print run can answer without credentials or network. The port is
// the one stub.mjs in this directory listens on.
export default function (pi) {
	pi.registerProvider('stub', {
		baseUrl: 'http://127.0.0.1:6555/v1',
		api: 'openai-completions',
		apiKey: 'stub',
		models: [
			{
				id: 'stub',
				name: 'Stub',
				reasoning: false,
				input: ['text'],
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
				contextWindow: 128000,
				maxTokens: 8192,
			},
		],
	});
}

