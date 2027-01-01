const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kkPreferences', {
    setLanguage: (language) => ipcRenderer.invoke('kk:language:set', language),
    setTheme: (theme) => ipcRenderer.invoke('kk:theme:set', theme),
    setShowEffectsPreview: (enabled) => ipcRenderer.invoke('kk:effects-preview:set', enabled),
    setSnapping: (enabled) => ipcRenderer.invoke('kk:timeline-snapping:set', enabled),
    setEditorLayout: (layout) => ipcRenderer.invoke('kk:editor-layout:set', layout),
    setFrameColorTab: (tab) => ipcRenderer.invoke('kk:frame-color-tab:set', tab),
    setProjectInspectorTab: (tab) => ipcRenderer.invoke('kk:project-inspector-tab:set', tab),
});

contextBridge.exposeInMainWorld('kkInterface', {
    reload: () => ipcRenderer.send('kk:interface:reload'),
    setShortcutContext: (context) => ipcRenderer.send('kk:interface:shortcut-context', context),
    platform: process.platform,
});

let nextRequestId = 0;
async function invokeWithUpdates(channel, args, updateChannel, onUpdate) {
    if (typeof onUpdate !== 'function') return ipcRenderer.invoke(channel, ...args);
    const requestId = ++nextRequestId;
    const receive = (_event, id, update) => {
        if (id === requestId) onUpdate(update);
    };
    ipcRenderer.on(updateChannel, receive);
    try {
        return await ipcRenderer.invoke(channel, ...args, requestId);
    } finally {
        ipcRenderer.removeListener(updateChannel, receive);
    }
}

function invokeAi(channel, request, onModel) {
    return invokeWithUpdates(channel, [request], 'kk:ai:model', onModel);
}

contextBridge.exposeInMainWorld('kkAi', {
    readSettings: () => ipcRenderer.invoke('kk:ai:settings-read'),
    saveSettings: (settings) => ipcRenderer.invoke('kk:ai:settings-save', settings),
    connectHiggsfield: () => ipcRenderer.invoke('kk:ai:higgsfield-connect'),
    disconnectHiggsfield: () => ipcRenderer.invoke('kk:ai:higgsfield-disconnect'),
    installHiggsfieldDecoder: (decode) => {
        const channel = 'kk:ai:higgsfield-decode';
        ipcRenderer.on(channel, async (_event, id, bytes) => {
            let pcm;
            try { pcm = await decode(bytes); } catch { /* The main process reports invalid audio. */ }
            ipcRenderer.send(channel, id, pcm ?? null);
        });
    },
    saveShortcuts: (shortcuts) => ipcRenderer.invoke('kk:ai:shortcuts-save', shortcuts),
    publishVoiceInstruction: (instruction) => ipcRenderer.invoke('kk:ai:publish-voice-instruction', instruction),
    correctText: (request, onModel) => invokeAi('kk:ai:correct', request, onModel),
    translateText: (request, onModel) => invokeAi('kk:ai:translate', request, onModel),
    listVoices: (request) => ipcRenderer.invoke('kk:ai:voices', request),
    previewVoice: (request, onModel) => invokeAi('kk:ai:voice-preview', request, onModel),
    synthesizeSpeech: (request, onModel) => invokeAi('kk:ai:synthesize', request, onModel),
});

contextBridge.exposeInMainWorld('kkProjects', {
    getRecent: () => ipcRenderer.invoke('kk:projects:recent'),
    forgetRecent: (directory, id) => ipcRenderer.invoke('kk:projects:forget-recent', directory, id),
    chooseParent: (title) => ipcRenderer.invoke('kk:projects:choose-parent', title),
    create: (parent, name, firstVersionName) => ipcRenderer.invoke('kk:projects:create', parent, name, firstVersionName),
    chooseCloneSource: (title) => ipcRenderer.invoke('kk:projects:choose-clone-source', title),
    prepareRecentClone: (directory, id) => ipcRenderer.invoke('kk:projects:prepare-recent-clone', directory, id),
    clone: (request) => ipcRenderer.invoke('kk:projects:clone', request),
    pickAndOpen: (title) => ipcRenderer.invoke('kk:projects:pick-and-open', title),
    openRecent: (directory) => ipcRenderer.invoke('kk:projects:open-recent', directory),
    readEditor: (projectId) => ipcRenderer.invoke('kk:projects:read-editor', projectId),
    saveVoicePickerModel: (projectId, modelId) => ipcRenderer.invoke('kk:projects:voice-picker', projectId, modelId),
    saveTimelineView: (projectId, view) => ipcRenderer.send('kk:projects:timeline-view', projectId, view),
    edit: (projectId, action, edit) => ipcRenderer.invoke('kk:projects:edit', projectId, action, edit),
    narrationPlan: (projectId, target) => ipcRenderer.invoke('kk:projects:narration-plan', projectId, target),
    startNarration: (projectId, mode, target) => ipcRenderer.invoke('kk:projects:narration-start', projectId, mode, target),
    narrationProgress: (projectId, runId) => ipcRenderer.invoke('kk:projects:narration-progress', projectId, runId),
    cancelNarration: (projectId, runId) => ipcRenderer.invoke('kk:projects:narration-cancel', projectId, runId),
    narrationRecordings: (projectId) => ipcRenderer.invoke('kk:projects:narration-recordings', projectId),
    narrationAudio: (projectId, eventId, language) => ipcRenderer.invoke('kk:projects:narration-audio', projectId, eventId, language),
});

contextBridge.exposeInMainWorld('kkResolve', {
    openSourcePicker: (editorId, mode) => ipcRenderer.invoke('kk:resolve:open-source-picker', editorId, mode),
    savePickerView: (token, view) => ipcRenderer.invoke('kk:resolve:save-picker-view', token, view),
    createTimeline: (poolId, clipId, name, request, onProgress) => invokeWithUpdates('kk:resolve:create-timeline',
        [poolId, clipId, name, request], 'kk:resolve:timeline-progress', onProgress),
    getTimelineBuildHistory: (projectId, poolId, clipId) => ipcRenderer.invoke('kk:resolve:timeline-build-history', projectId, poolId, clipId),
    openPreview: (poolId, clipId) => ipcRenderer.invoke('kk:resolve:preview-open', poolId, clipId),
    indexPreview: (token) => ipcRenderer.invoke('kk:resolve:preview-index', token),
    closePreview: (token) => ipcRenderer.send('kk:resolve:preview-close', token),
});
