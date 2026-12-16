import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { findModel, ModelRef } from '#lib/models';
import { latestEntry } from '#lib/session';
import { defineSettings } from '#lib/settings';

// Claude Code's opusplan for pi-plan-mode: a model to select that answers on one model while planning and on another
// otherwise. Selecting any other model turns it off.
const readSettings = defineSettings(
	'opusplan',
	Type.Object({
		plan: ModelRef('claude-bridge/claude-opus-5-5'),
		execute: ModelRef('claude-bridge/claude-sonnet-5-5'),
	}),
);

const OPUSPLAN = { provider: 'opusplan', id: 'opusplan' };

// pi-plan-mode appends its whole state as one of these custom entries whenever it changes. Neither is exported, so
// both mirror its source; only `enabled` matters here:
// https://github.com/narumiruna/pi-extensions/blob/%40narumitw/pi-plan-mode%400.59.5/packages/pi-plan-mode/src/plan-mode.ts#L106
// https://github.com/narumiruna/pi-extensions/blob/%40narumitw/pi-plan-mode%400.59.5/packages/pi-plan-mode/src/state.ts#L51
const PLAN_STATE_ENTRY = 'plan-mode-state';
const PlanState = Type.Object({ enabled: Type.Boolean() });

const isPlanning = (ctx: ExtensionContext) => latestEntry(ctx, PLAN_STATE_ENTRY, PlanState)?.enabled ?? false;

const isSelected = (ctx: ExtensionContext) => ctx.model?.provider === OPUSPLAN.provider && ctx.model.id === OPUSPLAN.id;

export default function (pi: ExtensionAPI) {
	// reports a bad plan model when opusplan is selected rather than whenever planning begins
	function checkModels(ctx: ExtensionContext) {
		const { plan, execute } = readSettings(pi, ctx);
		for (const ref of new Set([plan, execute]))
			if (!findModel(ctx, ref)) ctx.ui.notify(`opusplan: ${ref} is not a known model`, 'warning');
	}

	pi.registerVirtualModel({
		...OPUSPLAN,
		name: 'opusplan',
		// passed through; pi clamps it to what the routed model supports
		thinkingLevels: ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
		route(request, ctx) {
			const settings = readSettings(pi, ctx);
			const ref = isPlanning(ctx) ? settings.plan : settings.execute;
			const model = findModel(ctx, ref);
			if (!model) throw new Error(`opusplan: ${ref} is not a known model`);
			return { model, thinkingLevel: request.thinkingLevel };
		},
	});

	pi.on('session_start', (_event, ctx) => {
		if (isSelected(ctx)) checkModels(ctx);
	});

	pi.on('model_select', (_event, ctx) => {
		if (isSelected(ctx)) checkModels(ctx);
	});
}
