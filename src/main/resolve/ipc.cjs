const { app, ipcMain } = require('electron');
const { createResolveBridge, ResolveError } = require('./bridge.cjs');
const { createResolveTimelines } = require('./timelines.cjs');
const { createPickerState } = require('./picker-state.cjs');
const { ProjectError } = require('../projects/files.cjs');

function registerResolve(settings, isMainFrame, media, editorProject, ai) {
    const bridge = createResolveBridge();
    const timelines = createResolveTimelines(bridge.getResolve, editorProject, ai, settings);
    const picker = createPickerState(settings);
    const binPicker = createPickerState(settings, 'output-bin-picker');
    const musicPicker = createPickerState(settings, 'music-picker');
    const backgroundPicker = createPickerState(settings, 'background-picker');
    let pickerRequest = 0;

    function handleRequest(channel, operation, fallback = 'media-pool-failed') {
        ipcMain.handle(channel, async (event, ...args) => {
            if (!isMainFrame(event)) throw new Error('Invalid Resolve request');
            try {
                return { value: await operation(event, ...args) };
            } catch (error) {
                const known = error instanceof ResolveError || error instanceof ProjectError;
                if (channel === 'kk:resolve:create-timeline') {
                    return { error: known ? error.code : fallback, details: known ? error.details : [error.message] };
                }
                if (known) return { error: error.code };
                console.warn(`${channel} failed:`, error.message);
                return { error: fallback };
            }
        });
    }

    function handle(channel, operation, fallback) {
        handleRequest(channel, (_event, ...args) => operation(...args), fallback);
    }

    handle('kk:resolve:open-source-picker', async (editorId, mode = 'video') => {
        if (typeof editorId !== 'string' || editorId.length > 64 || !editorId) throw new ResolveError('media-pool-failed');
        if (mode === true) mode = 'bins';
        if (mode === false) mode = 'video';
        if (!['video', 'audio', 'bins', 'background'].includes(mode)) throw new ResolveError('media-pool-failed');
        const request = ++pickerRequest;
        const tree = await timelines.readSourceTree(mode);
        if (request !== pickerRequest) throw new ResolveError('media-pool-failed');
        const state = { video: picker, audio: musicPicker, bins: binPicker, background: backgroundPicker }[mode];
        return { ...tree, ...state.open(editorId, tree.poolId) };
    });
    handle('kk:resolve:save-picker-view', (token, view) => {
        picker.save(token, view);
        binPicker.save(token, view);
        musicPicker.save(token, view);
        backgroundPicker.save(token, view);
    });
    handleRequest('kk:resolve:create-timeline', (event, poolId, clipId, name, request, requestId) => {
        const onProgress = Number.isSafeInteger(requestId) ? (progress) => {
            if (isMainFrame(event) && !event.senderFrame.detached) {
                event.senderFrame.send('kk:resolve:timeline-progress', requestId, progress);
            }
        } : undefined;
        return timelines.createTimeline(poolId, clipId, name, request, onProgress);
    }, 'timeline-create-failed');
    handle('kk:resolve:timeline-build-history', timelines.getBuildHistory, 'timeline-create-failed');
    handle('kk:resolve:preview-open', async (poolId, clipId) => media.open(await timelines.sourceProperties(poolId, clipId)), 'preview-file-unavailable');
    handle('kk:resolve:preview-index', (token) => media.index(token), 'preview-file-unavailable');
    ipcMain.on('kk:resolve:preview-close', (event, token) => {
        if (isMainFrame(event)) media.close(token);
    });
    app.once('will-quit', () => bridge.close());
    return timelines.sourceProperties;
}

module.exports = { registerResolve };
