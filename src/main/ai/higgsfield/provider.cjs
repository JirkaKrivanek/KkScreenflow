const { setTimeout: delay } = require('node:timers/promises');
const { AiError } = require('../ai-errors.cjs');
const { maxAudioBytes } = require('../wav-audio.cjs');
const { validHiggsfieldVoice, higgsfieldVoicePattern } = require('../model-catalog.cjs');
const { resource } = require('./oauth.cjs');

const activeJobs = new Set(['pending', 'waiting', 'queued', 'in_progress']);
const remoteModels = new Set(['elevenlabs_v4']);

function speechText(text, instructions) {
    // Narration text carries inline audio tags. Free-form project guidance is not spoken.
    const cues = (instructions ?? '').split(/\r?\n/u).map((line) => line.trim())
        .filter((line) => /^\[[^\[\]\r\n]{1,120}\]$/u.test(line)).slice(0, 3);
    return [...new Set(cues), text].join(' ');
}

function parseResult(response) {
    let value = response.structuredContent;
    if (!value) {
        for (const item of response.content ?? []) {
            if (item.type !== 'text') continue;
            try { value = JSON.parse(item.text); break; } catch { /* Widget text is not the tool payload. */ }
        }
    }
    if (response.isError || value?.error || !value || typeof value !== 'object') {
        throw new AiError('ai-higgsfield-request');
    }
    return value;
}

function mediaUrl(address, base) {
    let url;
    try { url = new URL(address, base); } catch { throw new AiError('ai-higgsfield-media'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.port
        || !(url.hostname === 'higgsfield.ai' || url.hostname.endsWith('.higgsfield.ai')
            || /^[a-z0-9]+\.cloudfront\.net$/u.test(url.hostname))) {
        throw new AiError('ai-higgsfield-media-address');
    }
    return url;
}

async function fetchMedia(address, fetchResponse, signal, cancellation) {
    let url = mediaUrl(address);
    let response;
    try {
        for (let redirects = 0; ; redirects += 1) {
            response = await fetchResponse(url, { signal, redirect: 'manual' });
            if (![301, 302, 303, 307, 308].includes(response.status)) break;
            const location = response.headers.get('location');
            await response.body?.cancel();
            if (!location || redirects === 2) throw new AiError('ai-higgsfield-media', `HTTP ${response.status}`);
            url = mediaUrl(location, url);
        }
        if (!response.ok || !response.body) {
            await response.body?.cancel();
            throw new AiError('ai-higgsfield-media', `HTTP ${response.status}`);
        }
        const parts = [];
        let size = 0;
        for await (const chunk of response.body) {
            size += chunk.length;
            if (size > maxAudioBytes) throw new AiError('ai-output-too-large');
            parts.push(Buffer.from(chunk));
        }
        if (!size) throw new AiError('ai-empty-output');
        return Buffer.concat(parts, size);
    } catch (error) {
        if (cancellation?.aborted) throw new AiError('ai-cancelled');
        if (signal.aborted) throw new AiError('ai-timeout');
        if (error instanceof AiError) throw error;
        const cause = error.cause?.code;
        throw new AiError('ai-network-failed', typeof cause === 'string' && /^[A-Z0-9_]{1,48}$/u.test(cause) ? cause : undefined);
    }
}

function previewAudio(bytes) {
    const header = bytes.toString('ascii', 0, 4);
    if (header === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE') return 'audio/wav';
    if (header === 'OggS') return 'audio/ogg';
    if (bytes.toString('ascii', 4, 8) === 'ftyp') return 'audio/mp4';
    if (header.startsWith('ID3') || (bytes[0] === 255 && (bytes[1] & 224) === 224)) return 'audio/mpeg';
    throw new AiError('ai-higgsfield-preview-format');
}

function createHiggsfieldProvider(session, decode, {
    fetchResponse = globalThis.fetch,
    dependencies = () => require('../../../higgsfield-deps.cjs'),
} = {}) {
    let catalog;
    let catalogExpiresAt;
    let catalogRequest;

    function clearCatalog() {
        catalog = undefined;
        catalogRequest = undefined;
    }

    async function withClient(signal, operation) {
        const { Client, StreamableHTTPClientTransport, UnauthorizedError } = dependencies();
        const token = await session.accessToken();
        const client = new Client({ name: 'Kk Screenflow', version: '1' });
        const transport = new StreamableHTTPClientTransport(new URL(resource), {
            requestInit: { headers: { Authorization: `Bearer ${token}` } },
            fetch: (url, init) => fetchResponse(url, {
                ...init, signal: AbortSignal.any([signal, init?.signal,
                    init?.method === 'DELETE' && AbortSignal.timeout(2000)].filter(Boolean)), redirect: 'error',
            }),
        });
        try {
            await client.connect(transport, { signal, timeout: 20_000 });
            return await operation(async (name, args, timeout = 20_000) =>
                parseResult(await client.callTool({ name, arguments: args }, undefined, { signal, timeout })));
        } catch (error) {
            if (signal.aborted) throw new AiError('ai-cancelled');
            if (error instanceof UnauthorizedError || error.code === 401) {
                clearCatalog();
                session.disconnect();
                throw new AiError('ai-higgsfield-reconnect');
            }
            if (error instanceof AiError) throw error;
            throw new AiError('ai-higgsfield-request');
        } finally {
            if (transport.sessionId && !signal.aborted) {
                await transport.terminateSession().catch(() => {});
            }
            await client.close().catch(() => {});
        }
    }

    function voices() {
        if (!session.connected()) throw new AiError('ai-higgsfield-reconnect');
        if (catalog && Date.now() < catalogExpiresAt) return catalog;
        if (!catalogRequest) {
            const pending = withClient(AbortSignal.timeout(90_000), async (call) => {
                const voices = new Map();
                const seen = new Set();
                let cursor;
                do {
                    if (seen.has(cursor)) throw new AiError('ai-higgsfield-request');
                    seen.add(cursor);
                    const page = await call('list_voices', { size: 100, ...(cursor ? { cursor } : {}) });
                    if (!Array.isArray(page.voices)) throw new AiError('ai-higgsfield-request');
                    for (const item of page.voices) {
                        const id = `${item.voice_type}_${item.voice_id}`;
                        const label = typeof item.name === 'string' ? item.name.trim().slice(0, 130) : '';
                        if (!validHiggsfieldVoice(id) || !label) continue;
                        const gender = ['male', 'female'].includes(item.gender) ? item.gender : undefined;
                        voices.set(id, { id, label, gender, previewUrl: item.preview_url });
                    }
                    cursor = page.has_more ? page.next_cursor : undefined;
                } while (cursor);
                if (catalogRequest === pending) {
                    catalog = voices;
                    catalogExpiresAt = Date.now() + 120_000;
                }
                return voices;
            }).finally(() => { if (catalogRequest === pending) catalogRequest = undefined; });
            catalogRequest = pending;
        }
        return catalogRequest;
    }

    async function previewSpeech({ modelId, voice }) {
        const item = (await voices()).get(voice);
        if (!item) throw new AiError('ai-voice-required');
        const signal = AbortSignal.timeout(30_000);
        if (!item.previewUrl) throw new AiError('ai-higgsfield-preview-missing');
        let bytes;
        try {
            bytes = await fetchMedia(item.previewUrl, fetchResponse, signal);
        } catch (error) {
            if (!['HTTP 403', 'HTTP 404', 'HTTP 410'].includes(error.detail)) throw error;
            clearCatalog();
            const refreshed = (await voices()).get(voice)?.previewUrl;
            if (!refreshed || refreshed === item.previewUrl) throw error;
            bytes = await fetchMedia(refreshed, fetchResponse, signal);
        }
        const contentType = previewAudio(bytes);
        return { bytes: Uint8Array.from(bytes), contentType, modelId, voice };
    }

    async function synthesizeSpeech({ modelId, text, voice, instructions, signal: cancellation }) {
        const fields = higgsfieldVoicePattern.exec(voice);
        const script = speechText(text, instructions);
        if (!fields || !remoteModels.has(modelId) || script.length > 10_000) throw new AiError('ai-invalid-input');
        const limit = AbortSignal.timeout(180_000);
        const signal = cancellation ? AbortSignal.any([limit, cancellation]) : limit;
        const [, voice_type, voice_id] = fields;
        try {
            const address = await withClient(signal, async (call) => {
                const submission = await call('generate_audio', { params: {
                    model: modelId, prompt: script, dialogue: [{ text: script, voice_type, voice_id }],
                    use_credits: true, use_unlim: false, use_free_gens: false,
                } }, 35_000);
                const job = submission.results?.[0];
                if (!job?.id) throw new AiError('ai-higgsfield-request');
                if (job.status === 'completed' && job.results?.rawUrl) return job.results.rawUrl;
                while (true) {
                    const result = await call('jobs_wait', { jobs: [{ index: 0, job_id: job.id }], timeout_seconds: 10 });
                    const current = result.jobs?.find(({ job_id }) => job_id === job.id);
                    if (current?.status === 'completed' && current.result_url) return current.result_url;
                    if (!activeJobs.has(current?.status) && !current?.retryable) throw new AiError('ai-higgsfield-request');
                    await delay(1000, undefined, { signal });
                }
            });
            return decode(await fetchMedia(address, fetchResponse, signal, cancellation), modelId, voice, signal);
        } catch (error) {
            if (cancellation?.aborted) throw new AiError('ai-cancelled');
            if (limit.aborted) throw new AiError('ai-timeout');
            throw error;
        }
    }

    return {
        clearCatalog,
        async listVoices() {
            return [...(await voices()).values()].map(({ id, label, gender }) => ({ id, label, gender }));
        },
        previewSpeech,
        synthesizeSpeech,
    };
}

module.exports = { createHiggsfieldProvider, speechText };
