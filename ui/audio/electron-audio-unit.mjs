import { normalizeAudioSettings } from '../../src/audio-config.cjs';
import { AudioUnitError, pcmFormat } from './audio-unit.mjs';
import { createPlaybackQueue } from './playback-queue.mjs';

const capturePacketLimit = 12;

export async function listElectronAudioDevices(mediaDevices = globalThis.navigator?.mediaDevices) {
    try {
        const devices = await mediaDevices?.enumerateDevices() ?? [];
        const result = new Map();
        for (const { kind, deviceId, label } of devices) {
            if ((kind === 'audioinput' || kind === 'audiooutput') && deviceId && deviceId !== 'default') {
                result.set(`${kind}:${deviceId}`, { kind, deviceId, label });
            }
        }
        return [...result.values()];
    } catch {
        return [];
    }
}

function abortable(promise, signal) {
    if (signal.aborted) {
        promise.catch(() => {});
        return Promise.reject(signal.reason);
    }
    return new Promise((resolve, reject) => {
        const abort = () => reject(signal.reason);
        signal.addEventListener('abort', abort, { once: true });
        promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    });
}

function stopTracks(stream) {
    for (const track of stream.getTracks()) track.stop();
}

function startupError(error, code) {
    return error instanceof AudioUnitError ? error : new AudioUnitError(code, { cause: error });
}

/**
 * Settings changes to volume/gain apply immediately. Device selection and echo
 * cancellation apply at the next start of that direction. Call start methods
 * from a user action to satisfy the renderer's audio activation policy.
 *
 * @returns {import('./audio-unit.mjs').AudioUnit}
 */
export function createElectronAudioUnit({
    settings: initialSettings,
    mediaDevices = globalThis.navigator?.mediaDevices,
    Context = globalThis.AudioContext,
    WorkletNode = globalThis.AudioWorkletNode,
    workletUrl,
} = {}) {
    let settings = normalizeAudioSettings(initialSettings);
    let lease = null;
    let capture = null;
    let playback = null;
    let muted = false;
    let closed = false;

    function getContext() {
        if (lease) return lease;
        if (!Context || !WorkletNode) throw new AudioUnitError('audio-unavailable');
        const url = workletUrl ?? new URL('audio-worklet.js', globalThis.document.baseURI);
        const context = new Context({ sampleRate: pcmFormat.sampleRate, latencyHint: 'interactive' });
        const ready = Promise.resolve().then(() => {
            if (context.sampleRate !== pcmFormat.sampleRate || !context.audioWorklet) {
                throw new AudioUnitError('audio-format-unavailable');
            }
            return context.audioWorklet.addModule(String(url));
        });
        lease = { context, ready, sinkReady: Promise.resolve() };
        return lease;
    }

    async function releaseContext() {
        if (!lease || capture || playback) return;
        const { context } = lease;
        lease = null;
        if (context.state !== 'closed') await context.close();
    }

    function updateLevels() {
        if (capture?.gain) capture.gain.gain.value = 10 ** (settings.inputGainDb / 20);
        if (playback?.gain) playback.gain.gain.value = settings.outputVolume;
    }

    async function openInput(options, signal) {
        if (!mediaDevices?.getUserMedia) throw new AudioUnitError('microphone-unavailable');
        const { inputDeviceId, echoCancellation } = options;
        const constraints = { channelCount: { ideal: 1 }, echoCancellation, autoGainControl: false, noiseSuppression: true };
        let stream;
        try {
            stream = await mediaDevices.getUserMedia({
                audio: inputDeviceId === 'default' ? constraints : { ...constraints, deviceId: { exact: inputDeviceId } },
                video: false,
            });
        } catch (error) {
            if (inputDeviceId === 'default' || !['NotFoundError', 'OverconstrainedError'].includes(error.name)) throw error;
            signal.throwIfAborted();
            stream = await mediaDevices.getUserMedia({ audio: constraints, video: false });
        }
        if (signal.aborted) {
            stopTracks(stream);
            throw signal.reason;
        }
        return stream;
    }

    async function stopCapture(error) {
        const active = capture;
        if (!active) return;
        capture = null;
        active.abort.abort(error ?? new AudioUnitError('capture-stopped'));
        if (active.controller) {
            if (error) active.controller.error(error);
            else active.controller.close();
        }
        if (active.processor) {
            active.processor.onprocessorerror = null;
            active.processor.port.onmessage = null;
            active.processor.port.close();
            active.processor.disconnect();
        }
        active.source?.disconnect();
        active.gain?.disconnect();
        if (active.media) {
            for (const track of active.media.getTracks()) {
                if (active.ended) track.removeEventListener('ended', active.ended);
                track.stop();
            }
        }
        await releaseContext();
    }

    async function initCapture(active, options) {
        try {
            const { context, ready } = getContext();
            const { signal } = active.abort;
            const media = openInput(options, signal).then(stream => {
                if (signal.aborted) {
                    stopTracks(stream);
                    throw signal.reason;
                }
                active.media = stream;
                return stream;
            });
            const [stream] = await abortable(Promise.all([media, ready, context.resume()]), signal);
            signal.throwIfAborted();
            const track = stream.getAudioTracks()[0];
            if (track?.readyState !== 'live') throw new AudioUnitError('microphone-unavailable');
            active.ended = () => {
                if (capture === active) void stopCapture(new AudioUnitError('microphone-ended')).catch(() => {});
            };
            const output = new ReadableStream({
                start(controller) {
                    active.controller = controller;
                },
                cancel() {
                    active.controller = null;
                    if (capture === active) return stopCapture();
                },
            }, { highWaterMark: capturePacketLimit });
            active.source = context.createMediaStreamSource(stream);
            active.gain = context.createGain();
            active.processor = new WorkletNode(context, 'screenflow-capture', {
                numberOfInputs: 1,
                numberOfOutputs: 1,
                outputChannelCount: [1],
                channelCount: 1,
                channelCountMode: 'explicit',
            });
            active.processor.onprocessorerror = () => {
                if (capture === active) void stopCapture(new AudioUnitError('capture-failed')).catch(() => {});
            };
            active.processor.port.onmessage = ({ data }) => {
                if (capture !== active) return;
                if (active.controller.desiredSize <= 0) {
                    void stopCapture(new AudioUnitError('capture-backpressure')).catch(() => {});
                    return;
                }
                active.controller.enqueue(muted ? new Uint8Array(data.byteLength) : new Uint8Array(data));
            };
            track.addEventListener('ended', active.ended);
            updateLevels();
            // The worklet deliberately emits silence to the destination.
            active.source.connect(active.gain).connect(active.processor).connect(context.destination);
            return { stream: output, deviceId: track.getSettings().deviceId || 'default' };
        } catch (error) {
            if (capture === active) await stopCapture().catch(() => {});
            throw startupError(error, 'capture-failed');
        }
    }

    async function selectOutput(context, selectedId, signal) {
        signal.throwIfAborted();
        if (!context.setSinkId) return 'default';
        const sinkId = selectedId === 'default' ? '' : selectedId;
        try {
            if ((context.sinkId ?? '') !== sinkId) await context.setSinkId(sinkId);
            return selectedId;
        } catch (error) {
            if (!sinkId || !['NotFoundError', 'NotAllowedError', 'InvalidAccessError', 'SecurityError'].includes(error.name)) throw error;
            signal.throwIfAborted();
            if (context.sinkId) await context.setSinkId('');
            return 'default';
        }
    }

    async function stopPlayback() {
        const active = playback;
        if (!active) return;
        playback = null;
        active.abort.abort(new AudioUnitError('playback-stopped'));
        active.queue?.close();
        if (active.processor) {
            active.processor.onprocessorerror = null;
            active.processor.disconnect();
        }
        active.gain?.disconnect();
        await releaseContext();
    }

    async function initPlayback(active, outputId) {
        try {
            const current = getContext();
            const { context, ready } = current;
            const { signal } = active.abort;
            const sink = current.sinkReady.then(() => selectOutput(context, outputId, signal));
            // setSinkId can still finish as a new playback session starts.
            current.sinkReady = sink.catch(() => {});
            const [deviceId] = await abortable(Promise.all([sink, ready, context.resume()]), signal);
            signal.throwIfAborted();
            active.gain = context.createGain();
            active.processor = new WorkletNode(context, 'screenflow-playback', {
                numberOfInputs: 0,
                numberOfOutputs: 1,
                outputChannelCount: [1],
            });
            active.queue = createPlaybackQueue(active.processor.port);
            active.processor.onprocessorerror = () => {
                active.queue.close('playback-failed');
                if (playback === active) void stopPlayback().catch(() => {});
            };
            updateLevels();
            active.processor.connect(active.gain).connect(context.destination);
            return { deviceId };
        } catch (error) {
            if (playback === active) await stopPlayback().catch(() => {});
            throw startupError(error, 'playback-failed');
        }
    }

    return {
        format: pcmFormat,
        async startCapture() {
            if (closed) throw new AudioUnitError('audio-closed');
            if (capture) return capture.ready;
            const active = { abort: new AbortController() };
            capture = active;
            active.ready = initCapture(active, settings);
            return active.ready;
        },
        stopCapture: () => stopCapture(),
        async startPlayback() {
            if (closed) throw new AudioUnitError('audio-closed');
            if (playback) return playback.ready;
            const active = { abort: new AbortController() };
            playback = active;
            active.ready = initPlayback(active, settings.outputDeviceId);
            return active.ready;
        },
        async writePlayback(chunk) {
            const active = playback;
            if (!active) throw new AudioUnitError('playback-closed');
            await active.ready;
            return active.queue.write(chunk);
        },
        async drainPlayback() {
            const active = playback;
            if (!active) throw new AudioUnitError('playback-closed');
            await active.ready;
            return active.queue.drain();
        },
        async flushPlayback() {
            const active = playback;
            if (!active) throw new AudioUnitError('playback-closed');
            await active.ready;
            return active.queue.flush();
        },
        stopPlayback,
        configure(changes) {
            settings = normalizeAudioSettings({ ...settings, ...changes });
            updateLevels();
            return { ...settings };
        },
        setMuted(value) {
            muted = Boolean(value);
        },
        async close() {
            closed = true;
            await Promise.all([stopCapture(), stopPlayback()]);
        },
    };
}
