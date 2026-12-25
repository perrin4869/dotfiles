#!/usr/bin/env node
// Answers pi's chat-completions requests with a fixed reply, so a print run needs neither
// credentials nor network. The port is the one models.json here points at.
import { createServer } from 'node:http';

const PORT = 6555;

const chunk = (delta, finish) =>
	`data: ${JSON.stringify({
		id: 'stub',
		object: 'chat.completion.chunk',
		created: 0,
		model: 'stub',
		choices: [{ index: 0, delta, finish_reason: finish }],
	})}\n\n`;

const server = createServer((request, response) => {
	request.resume();
	request.on('end', () => {
		if (!request.url.endsWith('/chat/completions')) {
			response.writeHead(404).end();
			return;
		}
		response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
		response.end(`${chunk({ role: 'assistant', content: 'stub reply' }, null)}${chunk({}, 'stop')}data: [DONE]\n\n`);
	});
});

server.on('error', (error) => {
	console.error(`stub: ${error.message}`);
	process.exit(1);
});
server.listen(PORT, '127.0.0.1');

