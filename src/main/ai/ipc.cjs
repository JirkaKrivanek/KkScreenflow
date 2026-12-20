const { fileURLToPath } = require('node:url');
const { AiError } = require('./ai-errors.cjs');
const { createAiSettings } = require('./ai-settings.cjs');
const { createAiService, defaultProviders } = require('./ai-service.cjs');
const { createVoicePreview } = require('./voice-preview.cjs');
const { createVoicePreviewCache } = require('./voice-preview-cache.cjs');
const { createLiveVoiceService } = require('./live/live-service.cjs');
const { createLiveVoicePreview } = require('./live/voice-preview.cjs');
const { createHiggsfieldAuth } = require('./higgsfield/oauth.cjs');
const { createHiggsfieldProvider } = require('./higgsfield/provider.cjs');
const { createHiggsfieldDecoder } = require('./higgsfield/audio.cjs');

function registerAi(ipcMain, settings, safeStorage, isMainFrame, entrypoint, previewDirectory, onSaved, desktop) {
    const higgsfield = desktop && createHiggsfieldAuth(settings, safeStorage, desktop.openExternal);
    const aiSettings = createAiSettings(settings, safeStorage, higgsfield);
    try {
        aiSettings.seedVoiceInstructions();
    } catch (error) {
        console.warn('Could not seed the voice instruction library:', error.code);
    }
    function isTrustedFrame(event) {
        if (!isMainFrame(event)) return false;
        try {
            return fileURLToPath(event.senderFrame.url) === entrypoint;
        } catch {
            return false;
        }
    }

    const providers = defaultProviders();
    if (higgsfield) {
        const decoder = createHiggsfieldDecoder(ipcMain, isTrustedFrame, desktop.webContents);
        providers.higgsfield = createHiggsfieldProvider(higgsfield, decoder);
    }
    const service = createAiService(aiSettings, providers);

    function handle(channel, operation) {
        ipcMain.handle(`kk:ai:${channel}`, async (event, request, requestId) => {
            if (!isTrustedFrame(event)) return { error: 'ai-invalid-input' };
            try {
                const onModel = Number.isSafeInteger(requestId) ? ({ modelId, effort }) => {
                    if (isTrustedFrame(event)) event.senderFrame.send('kk:ai:model', requestId, { modelId, effort });
                } : undefined;
                return { value: await operation(request, onModel) };
            } catch (error) {
                if (!(error instanceof AiError)) return { error: 'ai-operation-failed' };
                return { error: error.code, ...(error.detail ? { detail: error.detail } : {}) };
            }
        });
    }

    handle('settings-read', aiSettings.read);
    if (higgsfield) {
        handle('higgsfield-connect', async () => {
            await higgsfield.connect();
            return aiSettings.read();
        });
        handle('higgsfield-disconnect', () => {
            higgsfield.disconnect();
            providers.higgsfield.clearCatalog();
            return aiSettings.read();
        });
    }
    function save(request) {
        const value = aiSettings.save(request);
        onSaved?.(value);
        return value;
    }

    handle('settings-save', save);
    handle('shortcuts-save', (editorShortcuts) => save({
        preferences: { ...aiSettings.read(), editorShortcuts },
    }).editorShortcuts);
    handle('publish-voice-instruction', aiSettings.publishVoiceInstruction);
    handle('correct', service.correctText);
    handle('translate', service.translateText);
    handle('voices', service.listVoices);
    handle('synthesize', (request, onModel) => service.synthesizeSpeech(request, undefined, onModel));
    if (previewDirectory) {
        const cache = createVoicePreviewCache(previewDirectory);
        const prune = () => cache.prune().catch(() => {});
        void prune();
        setInterval(prune, 60 * 60 * 1000).unref();
        handle('voice-preview', createVoicePreview(service, cache, createLiveVoicePreview(service, createLiveVoiceService(aiSettings))));
    }

    return { ...aiSettings, service };
}

module.exports = { registerAi };
