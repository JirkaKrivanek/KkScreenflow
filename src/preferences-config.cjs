const languages = { cs: 'Čeština', en: 'English' };
const themes = ['dark', 'light'];
const projectInspectorTabs = ['project', 'voices', 'interactions', 'music', 'frame', 'output'];
const mergedInspectorTabs = new Map([['languages', 'project'], ['instructions', 'voices']]);

const frameColorTabs = ['palettes', 'pencils', 'rgb'];
const isFrameColorTab = (value) => frameColorTabs.includes(value);
const normalizeFrameColorTab = (value) => isFrameColorTab(value) ? value : frameColorTabs[0];

const isLanguage = (value) => typeof value === 'string' && Object.hasOwn(languages, value);
const isTheme = (value) => themes.includes(value);

const isProjectInspectorTab = (value) => projectInspectorTabs.includes(value);
const normalizeProjectInspectorTab = (value) => isProjectInspectorTab(value)
    ? value : mergedInspectorTabs.get(value) ?? projectInspectorTabs[0];

module.exports = {
    languages, themes, projectInspectorTabs, isLanguage, isTheme, isProjectInspectorTab, normalizeProjectInspectorTab,
    frameColorTabs, isFrameColorTab, normalizeFrameColorTab,
};
