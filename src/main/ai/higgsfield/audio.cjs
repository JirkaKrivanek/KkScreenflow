const { randomUUID } = require('node:crypto');
const { AiError } = require('../ai-errors.cjs');
const { maxAudioBytes, pcmToWav, voiceWav } = require('../wav-audio.cjs');

const channel = 'kk:ai:higgsfield-decode';

function createHiggsfieldDecoder(ipcMain, isTrustedFrame, webContents) {
    const pending = new Map();
    ipcMain.on(channel, (event, id, pcm) => {
        if (!isTrustedFrame(event)) return;
        const finish = pending.get(id);
        if (!finish) return;
        if (!(pcm instanceof Uint8Array) || !pcm.length || pcm.length > maxAudioBytes || pcm.length % 2) {
            finish(new AiError('ai-empty-output'));
            return;
        }
        finish(null, pcmToWav([Buffer.from(pcm)], pcm.length));
    });

    function decode(bytes, signal) {
        return new Promise((resolve, reject) => {
            const id = randomUUID();
            const timer = setTimeout(() => finish(new AiError('ai-timeout')), 20_000);
            const cancel = () => finish(new AiError('ai-cancelled'));
            function finish(error, wav) {
                pending.delete(id);
                clearTimeout(timer);
                signal?.removeEventListener('abort', cancel);
                if (error) reject(error);
                else resolve(wav);
            }
            if (signal?.aborted) { cancel(); return; }
            pending.set(id, finish);
            signal?.addEventListener('abort', cancel, { once: true });
            try {
                webContents.send(channel, id, Uint8Array.from(bytes));
            } catch {
                finish(new AiError('ai-empty-output'));
            }
        });
    }

    return async (bytes, modelId, voice, signal) => {
        const wav = bytes.toString('ascii', 0, 4) === 'RIFF' ? bytes : await decode(bytes, signal);
        return voiceWav(wav, modelId, voice);
    };
}

module.exports = { createHiggsfieldDecoder };
