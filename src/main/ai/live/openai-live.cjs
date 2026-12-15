const { ReadableStream } = require('node:stream/web');
const { types } = require('node:util');
const { AiError, providerError } = require('../ai-errors.cjs');
const { createWebSocket } = require('../websocket.cjs');
const { pcmFormat } = require('./interface.cjs');

const endpoint = 'wss://api.openai.com/v1/live/sessions';
const modelId = 'gpt-live-1.1';
const bytesPerSecond = pcmFormat.sampleRate * pcmFormat.channels * 2;
const maxInputChunkBytes = 2 * bytesPerSecond;
const maxBufferedSendBytes = 256 * 1024;
const maxBufferedAudioBytes = 5 * bytesPerSecond;
const maxBufferedTranscriptBytes = 64 * 1024;
const maxMessageBytes = 1024 * 1024;

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
    });
    // A session can close before the caller starts awaiting its completion.
    promise.catch(() => {});
    return { promise, resolve, reject };
}

function outputStream(highWaterMark, size, errorCode) {
    let controller;
    const stream = new ReadableStream({
        start(value) { controller = value; },
        cancel() { controller = undefined; },
    }, { highWaterMark, size });
    return {
        stream,
        push(value) {
            if (!controller) return;
            if (size(value) > controller.desiredSize) throw new AiError(errorCode);
            controller.enqueue(value);
        },
        finish(error) {
            if (!controller) return;
            if (error) controller.error(error);
            else controller.close();
            controller = undefined;
        },
    };
}

function decodeAudio(delta) {
    if (typeof delta !== 'string' || !delta || delta.length % 4) {
        throw new AiError('ai-live-protocol');
    }
    const decoded = Buffer.from(delta, 'base64');
    if (!decoded.length || decoded.length % 2 || decoded.toString('base64') !== delta) {
        throw new AiError('ai-live-protocol');
    }
    return Uint8Array.from(decoded);
}

function decodeTranscript(event) {
    const { type, delta, start_ms: startMs, end_ms: endMs } = event;
    if (typeof delta !== 'string' || !Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs) ||
        startMs < 0 || endMs < startMs) {
        throw new AiError('ai-live-protocol');
    }
    return { speaker: type === 'session.input_transcript.delta' ? 'user' : 'assistant', text: delta, startMs, endMs };
}

/** @returns {import('./interface.cjs').LiveVoiceProvider} */
function createOpenAiLiveProvider({ connectWebSocket = createWebSocket, startTimeoutMs = 15_000, closeTimeoutMs = 15_000 } = {}) {
    return Object.freeze({ modelId, open });

    async function open({ apiKey, voice = 'marin', instructions, signal } = {}) {
        if (typeof apiKey !== 'string' || !apiKey.trim()) throw new AiError('ai-authentication');
        if (typeof voice !== 'string' || !voice.trim() || (instructions !== undefined && typeof instructions !== 'string')) {
            throw new AiError('ai-invalid-request');
        }
        if (signal?.aborted) throw new AiError('ai-cancelled');

        let socket;
        try {
            socket = connectWebSocket(endpoint, {
                headers: { Authorization: `Bearer ${apiKey.trim()}` },
                perMessageDeflate: false,
                handshakeTimeout: startTimeoutMs,
                maxPayload: maxMessageBytes,
            });
        } catch {
            throw new AiError('ai-network-failed');
        }

        const ready = deferred();
        const closed = deferred();
        const audio = outputStream(maxBufferedAudioBytes, (chunk) => chunk.byteLength, 'ai-live-audio-backpressure');
        const transcript = outputStream(maxBufferedTranscriptBytes,
            (chunk) => 32 + Buffer.byteLength(chunk.text), 'ai-live-transcript-backpressure');

        let phase = 'connecting';
        let sessionId;
        let timer = setTimeout(() => finish(new AiError('ai-timeout')), startTimeoutMs);
        const pendingWrites = new Set();
        let pendingSendBytes = 0;

        function settleWrite(write) {
            if (!pendingWrites.delete(write)) return false;
            pendingSendBytes -= write.size;
            return true;
        }

        function finish(error, result) {
            if (phase === 'ended') return;
            phase = 'ended';
            clearTimeout(timer);
            signal?.removeEventListener('abort', cancel);
            audio.finish(error);
            transcript.finish(error);
            for (const write of pendingWrites) {
                settleWrite(write);
                write.reject(error ?? new AiError('ai-live-session-closed'));
            }
            if (error) {
                ready.reject(error);
                closed.reject(error);
            } else {
                closed.resolve(result);
            }
            try {
                if (error) socket.terminate();
                else socket.close(1000);
            } catch {
                // The socket might have already closed.
            }
        }

        function sendCommand(event) {
            try {
                socket.send(JSON.stringify(event), (error) => {
                    if (error) finish(new AiError('ai-network-failed'));
                });
            } catch {
                finish(new AiError('ai-network-failed'));
            }
        }

        async function sendAudio(chunk) {
            if (phase !== 'active') throw new AiError('ai-live-session-closed');
            if (!types.isUint8Array(chunk) || chunk.byteLength === 0 || chunk.byteLength % 2 ||
                chunk.byteLength > maxInputChunkBytes) {
                throw new AiError('ai-live-invalid-audio');
            }
            const audio = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).toString('base64');
            const message = JSON.stringify({ type: 'session.input_audio.append', audio });
            const size = Buffer.byteLength(message);
            if (Math.max(socket.bufferedAmount ?? 0, pendingSendBytes) + size > maxBufferedSendBytes) {
                throw new AiError('ai-live-audio-backpressure');
            }

            await new Promise((resolve, reject) => {
                const write = { size, reject };
                pendingWrites.add(write);
                pendingSendBytes += size;
                try {
                    socket.send(message, (error) => {
                        if (error) finish(new AiError('ai-network-failed'));
                        else if (settleWrite(write)) resolve();
                    });
                } catch {
                    finish(new AiError('ai-network-failed'));
                }
            });
        }

        function close() {
            if (phase === 'active') {
                phase = 'closing';
                timer = setTimeout(() => finish(new AiError('ai-live-close-timeout')), closeTimeoutMs);
                sendCommand({ type: 'session.close' });
            }
            return closed.promise;
        }

        function cancel() {
            finish(new AiError('ai-cancelled'));
        }

        function processEvent(event) {
            if (!event || typeof event.type !== 'string') throw new AiError('ai-live-protocol');
            if (event.type === 'error') throw providerError(undefined, event.error?.code);

            if (phase === 'starting' && event.type === 'session.started') {
                sessionId = event.session?.id;
                if (typeof sessionId !== 'string' || !sessionId) throw new AiError('ai-live-protocol');
                clearTimeout(timer);
                phase = 'active';
                ready.resolve(Object.freeze({
                    id: sessionId, format: pcmFormat,
                    audio: audio.stream, transcript: transcript.stream,
                    sendAudio, close, cancel, closed: closed.promise,
                }));
                return;
            }
            if (phase !== 'active' && phase !== 'closing') {
                if (event.type === 'session.closed') throw new AiError('ai-live-session-closed');
                return;
            }

            switch (event.type) {
                case 'session.output_audio.delta':
                    audio.push(decodeAudio(event.delta));
                    break;
                case 'session.input_transcript.delta':
                case 'session.output_transcript.delta':
                    transcript.push(decodeTranscript(event));
                    break;
                case 'session.closed':
                    if (event.session?.id !== sessionId || typeof event.reason !== 'string') {
                        throw new AiError('ai-live-protocol');
                    }
                    finish(undefined, { reason: event.reason, sessionId, usage: event.usage ?? null });
                    break;
                default:
                    // Other events describe conversation functions outside this audio and transcript interface.
                    break;
            }
        }

        socket.on('open', () => {
            if (phase !== 'connecting') return;
            phase = 'starting';
            const session = {
                model: modelId,
                audio: {
                    format: { type: 'audio/pcm', rate: pcmFormat.sampleRate },
                    output: { voice: voice.trim() },
                },
                store: false,
            };
            if (instructions?.trim()) session.instructions = instructions;
            sendCommand({ type: 'session.start', session });
        });
        socket.on('message', (raw, isBinary) => {
            if (phase === 'ended') return;
            try {
                if (isBinary) throw new AiError('ai-live-protocol');
                processEvent(JSON.parse(String(raw)));
            } catch (error) {
                finish(error instanceof AiError ? error : new AiError('ai-live-protocol'));
            }
        });
        socket.on('unexpected-response', (_request, response) => {
            response.resume();
            finish(providerError(response.statusCode));
        });
        socket.on('error', () => finish(new AiError('ai-network-failed')));
        socket.on('close', () => finish(new AiError('ai-live-disconnected')));
        signal?.addEventListener('abort', cancel, { once: true });
        if (signal?.aborted) cancel();
        return ready.promise;
    }
}

module.exports = { createOpenAiLiveProvider };
