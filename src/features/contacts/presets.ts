/**
 * The presets over the PRM settings (server docs/plans/prm-channels.md §11). The server keeps the
 * same table (uwumail-store prm/presets.rs); a missing key counts as its "balanced" value.
 * shortcut: mirrored here instead of read from the server; read it once the server hands it out.
 */

export type Preset = "off" | "balanced" | "on";
export type PresetState = Preset | "custom";
export type AiChoice = "off" | "local" | "claude";

/** Each setting with its value in off, balanced, on. */
export const CONTACT_PRESETS = {
  "prm.afterMeeting": [false, true, true],
  "prm.chatImport": [false, true, true],
  "prm.callLog": [false, false, true],
  "prm.photos": [false, false, true],
  "prm.ai.notes": ["off", "claude", "claude"],
  "prm.ai.chats": ["off", "local", "claude"],
  "prm.ai.mail": ["off", "local", "local"],
  "prm.payments": [false, true, true],
  "prm.rhythm": ["off", "weekly", "weekly"],
  "prm.cheatSheet": [false, true, true],
} as const satisfies Record<string, readonly [unknown, unknown, unknown]>;

export type PrmSettingKey = keyof typeof CONTACT_PRESETS;
const PRESETS: Preset[] = ["off", "balanced", "on"];

/** A preset table: each setting with its value in off, balanced, on. */
type Table = Record<string, readonly [unknown, unknown, unknown]>;

/** The value a setting has: stored, else its balanced default. */
export function tableValue<T extends Table>(table: T, values: Record<string, unknown>, key: keyof T & string): unknown {
  return key in values ? values[key] : table[key]![1];
}

/** The preset the settings match, else "custom". */
export function tablePreset(table: Table, values: Record<string, unknown>): PresetState {
  const keys = Object.keys(table);
  return (
    PRESETS.find((_, index) => keys.every((key) => tableValue(table, values, key) === table[key]![index])) ?? "custom"
  );
}

/** Every write of a preset, in one patch. */
export function tablePatch(table: Table, preset: Preset): Record<string, unknown> {
  const index = PRESETS.indexOf(preset);
  return Object.fromEntries(Object.entries(table).map(([key, values]) => [key, values[index]]));
}

export const settingValue = (values: Record<string, unknown>, key: PrmSettingKey) =>
  tableValue(CONTACT_PRESETS, values, key);
export const currentPreset = (values: Record<string, unknown>) => tablePreset(CONTACT_PRESETS, values);
export const presetPatch = (preset: Preset) => tablePatch(CONTACT_PRESETS, preset);
