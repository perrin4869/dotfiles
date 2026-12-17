import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { findModel, ModelRef } from '#lib/models';
import { latestEntry } from '#lib/session';
import { defineOptionalSettings } from '#lib/settings';

// A model to select that answers on one model while pi-plan-mode is planning and on another otherwise, like Claude
// Code's opusplan for any provider. Selecting any other model turns it off.
// no defaults: which models suit each phase depends on the user's plans and providers
const readSettings = defineOptionalSettings('planRouter', Type.Object({ plan: ModelRef, execute: ModelRef }));
const UNSET = 'plan-router: set planRouter.plan and planRouter.execute in settings';

const MODEL = { provider: 'plan-router', id: 'auto' };

// pi-plan-mode appends its whole state as one of these custom entries whenever it changes. Neither is exported, so
// both mirror its source; only `enabled` matters here:
// https://github.com/narumiruna/pi-extensions/blob/%40narumitw/pi-plan-mode%400.59.5/packages/pi-plan-mode/src/plan-mode.ts#L106
// https://github.com/narumiruna/pi-extensions/blob/%40narumitw/pi-plan-mode%400.59.5/packages/pi-plan-mode/src/state.ts#L51
const PLAN_STATE_ENTRY = 'plan-mode-state';
const PlanState = Type.Object({ enabled: Type.Boolean() });

const isPlanning = (ctx: ExtensionContext) => latestEntry(ctx, PLAN_STATE_ENTRY, PlanState)?.enabled ?? false;

const isSelected = (ctx: ExtensionContext) => ctx.model?.provider === MODEL.provider && ctx.model.id === MODEL.id;

export default function (pi: ExtensionAPI) {
	// reports a bad plan model when it is selected rather than whenever planning begins
	function checkModels(ctx: ExtensionContext) {
		const settings = readSettings(pi, ctx);
		if (!settings) {
			ctx.ui.notify(UNSET, 'warning');
			return;
		}
		const refs = new Set([settings.plan, settings.execute]);
		if (refs.size === 1)
			ctx.ui.notify(`plan-router: plan and execute are both ${settings.plan}; select it directly instead`, 'warning');
		for (const ref of refs)
			if (!findModel(ctx, ref)) ctx.ui.notify(`plan-router: ${ref} is not a known model`, 'warning');
	}

	pi.registerVirtualModel({
		...MODEL,
		name: 'plan router',
		// passed through; pi clamps it to what the routed model supports
		thinkingLevels: ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
		route(request, ctx) {
			const settings = readSettings(pi, ctx);
			if (!settings) throw new Error(UNSET);
			const ref = isPlanning(ctx) ? settings.plan : settings.execute;
			const model = findModel(ctx, ref);
			if (!model) throw new Error(`plan-router: ${ref} is not a known model`);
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
