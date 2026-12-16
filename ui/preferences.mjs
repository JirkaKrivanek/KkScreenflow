import { get, writable } from 'svelte/store';
import config from '../src/preferences-config.cjs';
import layoutConfig from '../src/editor-layout.cjs';
import shortcutConfig from '../src/keyboard-shortcuts.cjs';

function readLayout(value) {
    try { return layoutConfig.normalizeEditorLayout(JSON.parse(value)); }
    catch { return layoutConfig.normalizeEditorLayout(null); }
}

function readShortcuts(value) {
    try { return shortcutConfig.readOverrides(JSON.parse(value), { preservePrevious: true }) ?? {}; }
    catch { return {}; }
}

export function createPreferences(search, bridge) {
    const params = new URLSearchParams(search);
    const language = params.get('language');
    const theme = params.get('theme');
    const state = writable({
        language: config.isLanguage(language) ? language : 'en',
        theme: config.isTheme(theme) ? theme : 'dark',
        showEffectsPreview: params.get('showEffectsPreview') === 'true',
        snapping: params.get('snapping') === 'true',
        editorLayout: readLayout(params.get('editorLayout')),
        projectInspectorTab: config.normalizeProjectInspectorTab(params.get('projectInspectorTab')),
        frameColorTab: config.normalizeFrameColorTab(params.get('frameColorTab')),
        editorShortcuts: readShortcuts(params.get('editorShortcuts')),
        saveError: false,
    });

    async function change(key, value, persist) {
        state.update((current) => ({ ...current, [key]: value, saveError: false }));
        try {
            await persist?.(value);
        } catch {
            if (get(state)[key] === value) {
                state.update((current) => ({ ...current, saveError: true }));
            }
        }
    }

    return {
        subscribe: state.subscribe,
        setLanguage: (language) => change('language', language, bridge?.setLanguage),
        setTheme: (theme) => change('theme', theme, bridge?.setTheme),
        setShowEffectsPreview: (enabled) => change('showEffectsPreview', enabled, bridge?.setShowEffectsPreview),
        setSnapping: (enabled) => change('snapping', enabled, bridge?.setSnapping),
        setEditorLayout: (layout) => change('editorLayout', layout, bridge?.setEditorLayout),
        setProjectInspectorTab: (tab) => change('projectInspectorTab', tab, bridge?.setProjectInspectorTab),
        setFrameColorTab: (tab) => change('frameColorTab', tab, bridge?.setFrameColorTab),
        setEditorShortcuts: (editorShortcuts) => state.update((current) => ({ ...current, editorShortcuts })),
    };
}
