const languages = { cs: 'Čeština', en: 'English' };
const themes = ['dark', 'light'];
const projectInspectorTabs = ['project', 'voices', 'instructions', 'languages', 'frame', 'music', 'interactions', 'output'];

const frameColorTabs = ['palettes', 'pencils', 'rgb'];
const isFrameColorTab = (value) => frameColorTabs.includes(value);
const normalizeFrameColorTab = (value) => isFrameColorTab(value) ? value : frameColorTabs[0];

const isLanguage = (value) => typeof value === 'string' && Object.hasOwn(languages, value);
const isTheme = (value) => themes.includes(value);

const isProjectInspectorTab = (value) => projectInspectorTabs.includes(value);
const normalizeProjectInspectorTab = (value) => isProjectInspectorTab(value) ? value : projectInspectorTabs[0];

module.exports = {
    languages, themes, projectInspectorTabs, isLanguage, isTheme, isProjectInspectorTab, normalizeProjectInspectorTab,
    frameColorTabs, isFrameColorTab, normalizeFrameColorTab,
};
