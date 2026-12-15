const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { voiceWav } = require('./wav-audio.cjs');
const { AiError } = require('./ai-errors.cjs');

const previewTtlMs = 24 * 60 * 60 * 1000;

function createVoicePreviewCache(directory, { now = Date.now } = {}) {
    const pending = new Map();

    function localPath(modelId, voice, language) {
        const key = createHash('sha256').update(JSON.stringify([modelId, voice, language])).digest('hex');
        return path.join(directory, `${key}.wav`);
    }

    async function readFresh(file, modelId, voice) {
        try {
            const info = await fs.stat(file);
            if (info.mtimeMs + previewTtlMs > now()) return voiceWav(await fs.readFile(file), modelId, voice);
        } catch (error) {
            if (error.code === 'ENOENT') return null;
            if (!(error instanceof AiError)) throw error;
        }
        await fs.rm(file, { force: true });
        return null;
    }

    async function generate(file, modelId, voice, synthesize) {
        const existing = await readFresh(file, modelId, voice);
        if (existing) return existing;
        const result = await synthesize();
        await fs.mkdir(directory, { recursive: true, mode: 0o700 });
        const temporary = `${file}.${randomUUID()}.tmp`;
        try {
            await fs.writeFile(temporary, result.bytes, { mode: 0o600 });
            await fs.rename(temporary, file);
        } finally {
            await fs.rm(temporary, { force: true });
        }
        return result;
    }

    return {
        get(modelId, voice, language, synthesize, onModel) {
            const file = localPath(modelId, voice, language);
            let job = pending.get(file);
            if (!job) {
                job = { listeners: new Set() };
                const report = (model) => {
                    job.model = model;
                    for (const listener of job.listeners) listener(model);
                };
                job.result = generate(file, modelId, voice, () => synthesize(report)).finally(() => pending.delete(file));
                pending.set(file, job);
            }
            if (onModel) {
                job.listeners.add(onModel);
                if (job.model) onModel(job.model);
            }
            return job.result;
        },

        async prune() {
            const entries = await fs.readdir(directory, { withFileTypes: true }).catch((error) => {
                if (error.code === 'ENOENT') return [];
                throw error;
            });
            for (const entry of entries) {
                if (!entry.isFile() || !/^[a-f0-9]{64}\.wav$/u.test(entry.name)) continue;
                const file = path.join(directory, entry.name);
                if (pending.has(file)) continue;
                try {
                    const { mtimeMs } = await fs.stat(file);
                    if (mtimeMs + previewTtlMs <= now() && !pending.has(file)) await fs.rm(file, { force: true });
                } catch (error) {
                    if (error.code !== 'ENOENT') throw error;
                }
            }
        },
    };
}

module.exports = { createVoicePreviewCache, previewTtlMs };
