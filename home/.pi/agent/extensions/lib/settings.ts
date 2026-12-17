import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { env } from 'node:process';
import type { Static, TObject, TSchema } from 'typebox';
import { Value } from 'typebox/value';

// a predicate that is true only the first time it sees each value
function firstSeen() {
	const seen = new Set<string>();
	return (value: string) => {
		if (seen.has(value)) return false;
		seen.add(value);
		return true;
	};
}

// validation errors as `key.field message`, joined into one line
export const describeErrors = (key: string, schema: TSchema, value: unknown) =>
	Value.Errors(schema, value)
		.map(({ instancePath, message }) => `${key}${instancePath.replaceAll('/', '.')} ${message}`)
		.join('; ');

// The settings sections recorded in this process, keyed by section; only PI_SETTINGS_RECORD fills this, so nothing
// accumulates in pi itself. The slot is on globalThis through Symbol.for because pi loads extensions through its own
// module graph: a module-level one is an instance the extensions never fill.
const DEFINED = Symbol.for('pi-extensions:settings');

const definedMap = (): Map<string, TObject> | undefined => Reflect.get(globalThis, DEFINED);

/** @return the sections recorded so far; empty unless PI_SETTINGS_RECORD was set before pi loaded the extensions */
export function definedSettings(): Map<string, TObject> {
	const existing = definedMap();
	if (existing) return existing;
	const created = new Map<string, TObject>();
	Reflect.set(globalThis, DEFINED, created);
	return created;
}

// A reader for a top-level key of pi's settings.json owned by one of our extensions, for a section whose fields have
// no defaults: undefined until the settings set every field, with a warning when they set it invalidly.
// pi.getSettings() merges project settings over global ones, field by field, and only once the project is trusted.
export function defineOptionalSettings<T extends TObject>(key: string, schema: T) {
	if (env.PI_SETTINGS_RECORD !== undefined) definedSettings().set(key, schema);
	// warn once per problem rather than on every read
	const unreported = firstSeen();

	return (pi: ExtensionAPI, ctx: ExtensionContext): Static<T> | undefined => {
		// pi's Settings type lists only pi's own keys; getSettings() returns a copy, so Value.Default may fill it in place
		const raw: unknown = Reflect.get(pi.getSettings(), key);
		const section = Value.Default(schema, raw ?? {});
		if (Value.Check(schema, section)) return section;
		if (raw === undefined) return undefined;

		const problems = describeErrors(key, schema, section);
		if (unreported(problems)) ctx.ui.notify(`ignoring invalid settings: ${problems}`, 'warning');
		return undefined;
	};
}

// The same reader for a section with a default for every field, which invalid settings fall back to.
export function defineSettings<T extends TObject>(key: string, schema: T) {
	const read = defineOptionalSettings(key, schema);
	return (pi: ExtensionAPI, ctx: ExtensionContext): Static<T> => read(pi, ctx) ?? Value.Create(schema);
}
