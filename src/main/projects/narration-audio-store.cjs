const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { ProjectError, isRecord, readManifest, replaceManifest } = require('./files.cjs');
const { wavDuration, maxAudioBytes } = require('../ai/wav-audio.cjs');
const { isEventId } = require('../../click-event.cjs');
const { projectLanguageCodes } = require('../../project-languages.cjs');

const format = 'kk-screenflow/voiceover-audio';
const languages = new Set(projectLanguageCodes);
const audioName = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.wav$/u;
const audioKey = (id, language) => `${id}/${language}`;

async function statIfPresent(file) {
    try {
        return await fs.lstat(file);
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        return null;
    }
}

async function openAudioStore(directory, versionId) {
    const root = path.join(directory, versionId, 'voiceover-audio');
    const indexPath = path.join(root, 'index.json');
    const storage = await statIfPresent(root);
    if (storage && !storage.isDirectory()) throw new ProjectError('voiceover-storage-failed');
    const document = await statIfPresent(indexPath)
        ? await readManifest(indexPath, format, 'voiceover-storage-failed')
        : { format, schemaVersion: 1, items: {} };
    if (!isRecord(document.items)) throw new ProjectError('voiceover-storage-failed');
    const pairs = await Promise.all(Object.entries(document.items).map(async ([key, value]) => {
        const [id, language, extra] = key.split('/');
        if (extra !== undefined || !isEventId(id) || !languages.has(language) || !isRecord(value)
            || typeof value.file !== 'string' || !audioName.test(value.file)
            || typeof value.signature !== 'string' || !Number.isFinite(value.duration)) return null;
        const info = await statIfPresent(path.join(root, value.file));
        return info?.isFile() && info.size >= 44 && info.size <= maxAudioBytes + 4096 ? [key, value] : null;
    }));
    let items = Object.fromEntries(pairs.filter(Boolean));

    return {
        get items() { return items; },

        async read(id, language) {
            const entry = items[audioKey(id, language)];
            if (!entry) throw new ProjectError('voiceover-audio-missing');
            const bytes = await fs.readFile(path.join(root, entry.file));
            wavDuration(bytes);
            return { bytes: Uint8Array.from(bytes), contentType: 'audio/wav' };
        },

        async replace({ id, language, signature }, audio, signal) {
            signal.throwIfAborted();
            const bytes = Buffer.from(audio.bytes);
            const duration = wavDuration(bytes);
            const key = audioKey(id, language);
            const previous = items[key];
            const file = `${randomUUID()}.wav`;
            const filename = path.join(root, file);
            await fs.mkdir(root, { recursive: true });
            if (!(await fs.lstat(root)).isDirectory()) throw new ProjectError('voiceover-storage-failed');
            await fs.writeFile(filename, bytes, { flag: 'wx' });
            const next = { ...items, [key]: { file, signature, duration } };
            try {
                signal.throwIfAborted();
                await replaceManifest(indexPath, { ...document, items: next });
            } catch (error) {
                await fs.rm(filename, { force: true }).catch(() => {});
                throw error;
            }
            items = next;
            if (previous && !Object.values(next).some((entry) => entry.file === previous.file)) {
                await fs.rm(path.join(root, previous.file), { force: true }).catch((error) => {
                    console.warn('Could not remove the previous voiceover audio:', error.code);
                });
            }
        },
    };
}

module.exports = { openAudioStore, audioKey };
