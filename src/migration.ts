import { normalizePath, Plugin } from "obsidian";

/** Plugin id used before the 2.0.0 rename to Ariadne. */
const LEGACY_PLUGIN_ID = "foot-prints";

/**
 * Reads the settings and history that Foot Prints (the plugin's name before
 * 2.0.0) saved, so they carry over to Ariadne on first load. Returns null when
 * there is nothing to migrate or the old file can't be read.
 */
export async function loadLegacyData(plugin: Plugin): Promise<unknown> {
	const { adapter } = plugin.app.vault;
	const path = normalizePath(`${plugin.app.vault.configDir}/plugins/${LEGACY_PLUGIN_ID}/data.json`);
	try {
		if (!(await adapter.exists(path))) return null;
		const parsed: unknown = JSON.parse(await adapter.read(path));
		return parsed && typeof parsed === "object" ? parsed : null;
	} catch (error) {
		console.warn("Ariadne: could not read Foot Prints data to migrate", error);
		return null;
	}
}
