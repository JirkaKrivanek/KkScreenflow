import { mount } from 'svelte';
import ProjectManager from './project-manager/ProjectManager.svelte';
import NotificationHost from './components/notifications/NotificationHost.svelte';
import { notify } from './components/notifications/notifications.mjs';
import { locales } from './locales/index.mjs';
import { createPreferences } from './preferences.mjs';
import { decodeHiggsfieldAudio } from './audio/higgsfield-decode.mjs';
import './theme.css';

window.kkAi?.installHiggsfieldDecoder(decodeHiggsfieldAudio);

const preferences = createPreferences(window.location.search, window.kkPreferences);
const target = document.getElementById('app');
let lastSaveError = false;
mount(NotificationHost, { target, props: { preferences } });
preferences.subscribe(({ language, theme, saveError }) => {
    document.documentElement.lang = language;
    document.documentElement.dataset.theme = theme;
    if (saveError && !lastSaveError) notify(locales[language].saveError, { type: 'error' });
    lastSaveError = saveError;
});

function reloadInterface({ language, theme, showEffectsPreview, snapping, editorLayout, editorShortcuts, projectInspectorTab, frameColorTab }) {
    const url = new URL(window.location.href);
    url.searchParams.set('language', language);
    url.searchParams.set('theme', theme);
    url.searchParams.set('showEffectsPreview', String(showEffectsPreview));
    url.searchParams.set('snapping', String(snapping));
    url.searchParams.set('editorLayout', JSON.stringify(editorLayout));
    url.searchParams.set('editorShortcuts', JSON.stringify(editorShortcuts));
    url.searchParams.set('projectInspectorTab', projectInspectorTab);
    url.searchParams.set('frameColorTab', frameColorTab);
    window.history.replaceState(window.history.state, '', url);
    if (window.kkInterface) window.kkInterface.reload();
    else window.location.reload();
}

mount(ProjectManager, {
    target,
    props: {
        preferences, projects: window.kkProjects, resolve: window.kkResolve, ai: window.kkAi, platform: window.kkInterface?.platform,
        buildInfo: __SCREENFLOW_BUILD__, onReload: reloadInterface,
    },
});
