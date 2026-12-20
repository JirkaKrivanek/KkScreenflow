const { app, BrowserWindow, ipcMain, Menu, nativeTheme, protocol, safeStorage, screen, shell } = require('electron');
const path = require('node:path');
const {
    isLanguage, isTheme, isProjectInspectorTab, normalizeProjectInspectorTab, isFrameColorTab, normalizeFrameColorTab,
} = require('./preferences-config.cjs');
const { createSettings } = require('./main/settings.cjs');
const { registerProjects } = require('./main/projects/ipc.cjs');
const { registerResolve } = require('./main/resolve/ipc.cjs');
const { createPreviewMedia, scheme } = require('./main/resolve/preview-media.cjs');
const { initialWindowBounds, rememberWindowState } = require('./main/window-position.cjs');
const { registerAi } = require('./main/ai/ipc.cjs');
const { registerAudioPermissions } = require('./main/audio/permissions.cjs');
const { normalizeEditorLayout } = require('./editor-layout.cjs');
const { matchBinding } = require('./keyboard-shortcuts.cjs');

const productName = 'Kk Screenflow';
app.setName(productName);
if (process.platform === 'darwin') process.title = productName;
protocol.registerSchemesAsPrivileged([{ scheme, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } }]);

app.whenReady().then(async () => {
    if (process.platform === 'darwin') {
        Menu.setApplicationMenu(Menu.buildFromTemplate([
            { role: 'appMenu', label: productName },
            { role: 'editMenu' },
            { role: 'windowMenu' },
        ]));
    }

    const settingsDirectory = path.join(app.getPath('userData'), 'com.kkscreenflow.resolve');
    const settings = createSettings(settingsDirectory);
    const defaultLanguage = app.getPreferredSystemLanguages().map((locale) => locale.split('-')[0]).find(isLanguage) ?? 'en';
    const defaultTheme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
    const storedLanguage = settings.read('language');
    const storedTheme = settings.read('theme');
    const language = isLanguage(storedLanguage) ? storedLanguage : defaultLanguage;
    const theme = isTheme(storedTheme) ? storedTheme : defaultTheme;
    const showEffectsPreview = settings.read('show-zoom-preview') === true;
    const snapping = settings.read('timeline-snapping') === true;
    const editorLayout = normalizeEditorLayout(settings.read('editor-layout'));
    const projectInspectorTab = normalizeProjectInspectorTab(settings.read('project-inspector-tab'));
    const frameColorTab = normalizeFrameColorTab(settings.read('frame-color-tab'));
    const savedWindow = settings.read('window-position');
    const bounds = initialWindowBounds(savedWindow, screen.getAllDisplays(), screen.getPrimaryDisplay());
    const entrypoint = path.join(__dirname, 'index.html');

    const mainWindow = new BrowserWindow({
        ...bounds,
        minWidth: Math.min(360, bounds.width),
        minHeight: Math.min(400, bounds.height),
        show: false,
        title: productName,
        backgroundColor: theme === 'dark' ? '#11131a' : '#f4f5fa',
        webPreferences: {
            preload: path.join(__dirname, 'preload.cjs'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
        },
    });
    registerAudioPermissions(mainWindow);

    let activeShortcuts = 'native';
    const shortcutScopes = new Set(['native', 'capture', 'editor', 'splitterX', 'splitterY', 'number', 'mediaTree']);
    let editorShortcuts;
    const ai = registerAi(ipcMain, settings, safeStorage, isMainFrame, entrypoint, path.join(settingsDirectory, 'voice-previews'),
        ({ editorShortcuts: value }) => editorShortcuts = value,
        { webContents: mainWindow.webContents, openExternal: (url) => shell.openExternal(url) });
    editorShortcuts = ai.read().editorShortcuts;
    mainWindow.webContents.on('before-input-event', (_event, input) => {
        const key = {
            key: input.key, metaKey: input.meta, ctrlKey: input.control, altKey: input.alt, shiftKey: input.shift,
        };
        const editorKey = !input.isComposing && (matchBinding(key, process.platform, editorShortcuts, activeShortcuts)
            || (activeShortcuts.startsWith('splitter') && matchBinding(key, process.platform, editorShortcuts)));
        mainWindow.webContents.setIgnoreMenuShortcuts(activeShortcuts === 'capture' || Boolean(editorKey));
    });
    mainWindow.webContents.on('did-start-loading', () => { activeShortcuts = 'native'; });

    function isMainFrame(event) {
        return event.sender === mainWindow.webContents && event.senderFrame?.parent === null;
    }

    function savePreference(event, key, value, isValid) {
        if (!isMainFrame(event) || !isValid(value)) throw new Error('Invalid preference request');
        settings.write(key, value);
    }

    ipcMain.handle('kk:language:set', (event, language) => savePreference(event, 'language', language, isLanguage));
    ipcMain.handle('kk:theme:set', (event, theme) => savePreference(event, 'theme', theme, isTheme));
    ipcMain.handle('kk:effects-preview:set', (event, enabled) =>
        savePreference(event, 'show-zoom-preview', enabled, (value) => typeof value === 'boolean'));
    ipcMain.handle('kk:timeline-snapping:set', (event, enabled) =>
        savePreference(event, 'timeline-snapping', enabled, (value) => typeof value === 'boolean'));
    ipcMain.handle('kk:editor-layout:set', (event, layout) =>
        savePreference(event, 'editor-layout', normalizeEditorLayout(layout), () => true));
    ipcMain.handle('kk:project-inspector-tab:set', (event, tab) =>
        savePreference(event, 'project-inspector-tab', tab, isProjectInspectorTab));
    ipcMain.handle('kk:frame-color-tab:set', (event, tab) =>
        savePreference(event, 'frame-color-tab', tab, isFrameColorTab));
    ipcMain.on('kk:interface:reload', (event) => {
        if (isMainFrame(event)) event.sender.reloadIgnoringCache();
    });
    ipcMain.on('kk:interface:shortcut-context', (event, context) => {
        if (isMainFrame(event) && shortcutScopes.has(context)) activeShortcuts = context;
    });

    const editorProject = registerProjects(mainWindow, settings, isMainFrame, ai, (...args) => sourceProperties(...args));
    const media = createPreviewMedia();
    mainWindow.webContents.session.protocol.handle(scheme, media.serve);
    const sourceProperties = registerResolve(settings, isMainFrame, media, editorProject, ai);
    mainWindow.once('ready-to-show', () => {
        mainWindow.show();
        mainWindow.setBounds(bounds);
        if (process.platform !== 'darwin' && savedWindow?.maximized === true) mainWindow.maximize();
        rememberWindowState(mainWindow, settings);
        if (savedWindow?.fullscreen === true) mainWindow.setFullScreen(true);
    });
    await mainWindow.loadFile(entrypoint, { query: {
        language, theme, showEffectsPreview: String(showEffectsPreview), snapping: String(snapping), editorLayout: JSON.stringify(editorLayout),
        editorShortcuts: JSON.stringify(editorShortcuts), projectInspectorTab, frameColorTab,
    } });
}).catch((error) => {
    console.error('Kk Screenflow could not open its window:', error);
    app.quit();
});

app.on('window-all-closed', () => app.quit());
