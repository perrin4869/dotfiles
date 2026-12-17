import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { findModel, ModelRef } from '#lib/models';
import { latestEntry } from '#lib/session';
import { defineSettings } from '#lib/settings';

// A model to select that answers on one model while pi-plan-mode is planning and on another otherwise, like Claude
// Code's opusplan for any provider. Selecting any other model turns it off.
const readSettings = defineSettings(
	'planRouter',
	Type.Object({
		// no defaults: which models suit each phase depends on the user's plans and providers
		plan: Type.Optional(ModelRef),
		execute: Type.Optional(ModelRef),
	}),
);

const MODEL = { provider: 'plan-router', id: 'auto' };
const PHASES = ['plan', 'execute'] as const;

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
		for (const phase of PHASES)
			if (settings[phase] === undefined) ctx.ui.notify(`plan-router: planRouter.${phase} is not set`, 'warning');
		const refs = new Set(PHASES.flatMap((phase) => settings[phase] ?? []));
		if (refs.size === 1 && settings.plan === settings.execute)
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
			const phase = isPlanning(ctx) ? 'plan' : 'execute';
			const ref = readSettings(pi, ctx)[phase];
			if (ref === undefined) throw new Error(`plan-router: planRouter.${phase} is not set`);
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
