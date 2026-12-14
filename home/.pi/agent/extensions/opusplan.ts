import type { ExtensionAPI, ExtensionContext, ModelChangeEntry, SessionEntry } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { findModel, ModelRef, modelRef } from '#lib/models';
import { latestEntry } from '#lib/session';
import { defineSettings } from '#lib/settings';

// Claude Code's opusplan for pi-plan-mode: one model while planning, another otherwise.
// Enable per project with `"opusplan": { "enabled": true }` in .pi/settings.json, or with /opusplan; switching models
// disables it until /opusplan, for the rest of the session.
const readSettings = defineSettings(
	'opusplan',
	Type.Object({
		enabled: Type.Boolean({ default: false }),
		plan: ModelRef('claude-bridge/claude-opus-5-5'),
		execute: ModelRef('claude-bridge/claude-sonnet-5-5'),
	}),
);

// pi-plan-mode appends its whole state as one of these custom entries whenever it changes. Neither is exported, so
// both mirror its source; only `enabled` matters here:
// https://github.com/narumiruna/pi-extensions/blob/%40narumitw/pi-plan-mode%400.59.5/packages/pi-plan-mode/src/plan-mode.ts#L106
// https://github.com/narumiruna/pi-extensions/blob/%40narumitw/pi-plan-mode%400.59.5/packages/pi-plan-mode/src/state.ts#L51
const PLAN_STATE_ENTRY = 'plan-mode-state';
const PlanState = Type.Object({ enabled: Type.Boolean() });

const isPlanning = (ctx: ExtensionContext) => latestEntry(ctx, PLAN_STATE_ENTRY, PlanState)?.enabled ?? false;

// /opusplan and model switches are recorded in the session, so they survive /reload, which restarts this extension
const STATE_ENTRY = 'opusplan-state';
const State = Type.Object({ enabled: Type.Boolean() });

const isModelChange = (e: SessionEntry): e is ModelChangeEntry => e.type === 'model_change';
const isState = (e: SessionEntry) => e.type === 'custom' && e.customType === STATE_ENTRY;

// pi records every model selection but emits model_select only for a different model, so selecting the current model
// shows up only as a model_change entry naming the same model as the one before it
function reselectedModel(ctx: ExtensionContext) {
	const branch = ctx.sessionManager.getBranch();
	const since = branch.findLastIndex(isState);
	let previous: ModelChangeEntry | undefined;
	for (const [i, entry] of branch.entries()) {
		if (!isModelChange(entry)) continue;
		if (i > since && previous?.provider === entry.provider && previous.modelId === entry.modelId) return true;
		previous = entry;
	}
	return false;
}

export default function (pi: ExtensionAPI) {
	const isEnabled = (ctx: ExtensionContext) =>
		latestEntry(ctx, STATE_ENTRY, State)?.enabled ?? readSettings(pi, ctx).enabled;
	const record = (enabled: boolean) => pi.appendEntry(STATE_ENTRY, { enabled });
	// pi reports opusplan's own switches as model_select too
	let switching = false;

	async function follow(ctx: ExtensionContext) {
		const settings = readSettings(pi, ctx);
		const ref = isPlanning(ctx) ? settings.plan : settings.execute;
		if (ctx.model && modelRef(ctx.model) === ref) return;
		const model = findModel(ctx, ref);
		switching = true;
		try {
			if (!model || !(await pi.setModel(model))) ctx.ui.notify(`opusplan: cannot use ${ref}`, 'warning');
		} finally {
			switching = false;
		}
	}

	// reports a bad plan model when the session starts rather than whenever planning begins
	function checkModels(ctx: ExtensionContext) {
		const { plan, execute } = readSettings(pi, ctx);
		for (const ref of new Set([plan, execute]))
			if (!findModel(ctx, ref)) ctx.ui.notify(`opusplan: ${ref} is not a known model`, 'warning');
	}

	pi.registerCommand('opusplan', {
		description: 'Enable opusplan: plan on one model, implement on another; switching models disables it',
		handler: async (_args, ctx) => {
			record(true);
			ctx.ui.notify('opusplan enabled', 'info');
			checkModels(ctx);
			await follow(ctx);
		},
	});

	function disable(ctx: ExtensionContext) {
		record(false);
		ctx.ui.notify('opusplan disabled', 'info');
	}

	pi.on('model_select', (event, ctx) => {
		if (!switching && event.source !== 'restore' && isEnabled(ctx)) disable(ctx);
	});

	pi.on('session_start', (_event, ctx) => {
		if (isEnabled(ctx)) checkModels(ctx);
	});

	pi.on('before_agent_start', async (_event, ctx) => {
		if (!isEnabled(ctx)) return;
		if (reselectedModel(ctx)) disable(ctx);
		else await follow(ctx);
	});
}
