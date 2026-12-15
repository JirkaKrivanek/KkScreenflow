import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { createElectronAudioUnit, listElectronAudioDevices } from '../ui/audio/electron-audio-unit.mjs';
import { createPlaybackQueue } from '../ui/audio/playback-queue.mjs';
import { pcmLevel, meterFloor, speakerTestSignal } from '../ui/audio/audio-test-signal.mjs';
import { normalizeAudioSettings } from '../src/audio-config.cjs';
import { registerAudioPermissions } from '../src/main/audio/permissions.cjs';

function fixture(settings, getUserMedia) {
    const contexts = [];
    const processors = [];
    const captureRequests = [];
    const track = Object.assign(new EventTarget(), {
        readyState: 'live',
        stopped: false,
        stop() { this.stopped = true; },
        getSettings: () => ({ deviceId: 'test-microphone' }),
    });
    const media = { getTracks: () => [track], getAudioTracks: () => [track] };
    const node = () => ({ connect: next => next, disconnect() {} });
    class Context {
        constructor({ sampleRate }) {
            this.sampleRate = sampleRate;
            this.state = 'suspended';
            this.sinkId = '';
            this.modules = [];
            this.gains = [];
            this.destination = node();
            this.audioWorklet = { addModule: async url => this.modules.push(url) };
            contexts.push(this);
        }
        async resume() { this.state = 'running'; }
        async close() { this.state = 'closed'; }
        async setSinkId(id) {
            if (id === 'missing') throw new DOMException('Unavailable', 'NotFoundError');
            this.sinkId = id;
        }
        createMediaStreamSource() { return node(); }
        createGain() {
            const gain = { ...node(), gain: {} };
            this.gains.push(gain);
            return gain;
        }
    }
    class WorkletNode {
        constructor(_context, name) {
            Object.assign(this, node());
            this.name = name;
            this.port = {
                close() {},
                postMessage: message => {
                    if (message.type === 'flush') queueMicrotask(() => this.port.onmessage?.({
                        data: { type: 'flushed', generation: message.generation },
                    }));
                },
            };
            processors.push(this);
        }
    }
    const unit = createElectronAudioUnit({
        settings,
        Context,
        WorkletNode,
        workletUrl: 'file:///audio-worklet.js',
        mediaDevices: {
            getUserMedia: async request => {
                captureRequests.push(request);
                if (getUserMedia) return getUserMedia(media);
                if (request.audio.deviceId?.exact === 'missing') throw new DOMException('Unavailable', 'NotFoundError');
                return media;
            },
        },
    });
    return { unit, contexts, processors, captureRequests, track };
}

test('playback and capture start independently and share the context until the last direction stops', async () => {
    const { unit, contexts, processors, captureRequests, track } = fixture({
        outputDeviceId: 'missing', inputDeviceId: 'missing', inputGainDb: 6, outputVolume: 0.4,
    });
    assert.deepEqual(await unit.startPlayback(), { deviceId: 'default' });
    assert.equal(captureRequests.length, 0);
    const { stream, deviceId } = await unit.startCapture();
    assert.equal(deviceId, 'test-microphone');
    assert.equal(contexts.length, 1);
    assert.deepEqual(contexts[0].modules, ['file:///audio-worklet.js']);
    assert.equal(captureRequests[0].audio.deviceId.exact, 'missing');
    assert.equal(captureRequests[1].audio.deviceId, undefined);
    assert.equal(captureRequests[1].video, false);
    assert.equal(captureRequests[1].audio.echoCancellation, true);

    const capture = processors.find(item => item.name === 'screenflow-capture');
    const reader = stream.getReader();
    const bytes = Uint8Array.of(12, 34, 56, 78);
    capture.port.onmessage({ data: bytes.buffer });
    assert.deepEqual((await reader.read()).value, bytes);
    unit.setMuted(true);
    capture.port.onmessage({ data: bytes.buffer });
    assert.deepEqual((await reader.read()).value, new Uint8Array(4));
    unit.configure({ inputGainDb: 0, outputVolume: 0.25 });
    assert.deepEqual(contexts[0].gains.map(gain => gain.gain.value), [0.25, 1]);
    await assert.rejects(() => unit.writePlayback(Uint8Array.of(1)), { code: 'invalid-pcm' });
    await unit.writePlayback(bytes);
    await unit.flushPlayback();
    await reader.cancel();
    assert.equal(track.stopped, true);
    assert.equal(contexts[0].state, 'running');
    await unit.stopPlayback();
    assert.equal(contexts[0].state, 'closed');
    await unit.close();
    await assert.rejects(() => unit.startPlayback(), { code: 'audio-closed' });
});

test('stopping an opening microphone also cleans up a stream granted later', async () => {
    let grant;
    const { unit, contexts, track } = fixture({}, media => new Promise(resolve => {
        grant = () => resolve(media);
    }));
    const capture = unit.startCapture();
    await unit.stopCapture();
    await assert.rejects(capture, { code: 'capture-stopped' });
    grant();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(track.stopped, true);
    assert.equal(contexts[0].state, 'closed');
});

test('flushing a full playback queue discards blocked chunks and ignores consumption from a previous generation', async () => {
    const messages = [];
    const port = { postMessage: message => messages.push(message), close() {} };
    const queue = createPlaybackQueue(port);
    await queue.write(new Uint8Array(96000));
    const blocked = queue.write(Uint8Array.of(1, 0));
    const flushing = queue.flush();
    await assert.rejects(blocked, { code: 'playback-flushed' });
    const flush = messages.at(-1);
    assert.deepEqual(flush, { type: 'flush', generation: 1 });
    port.onmessage({ data: { type: 'flushed', generation: 1 } });
    await flushing;
    await queue.write(new Uint8Array(96000));
    const waiting = queue.write(Uint8Array.of(3, 0));
    port.onmessage({ data: { type: 'consumed', generation: 0, bytes: 96000 } });
    assert.equal(messages.length, 3);
    port.onmessage({ data: { type: 'consumed', generation: 1, bytes: 96000 } });
    await waiting;
    queue.close();
    await assert.rejects(() => queue.write(Uint8Array.of(1, 0)), { code: 'playback-closed' });
});

test('worklet sends 20 ms of little-endian PCM and never sends input to the local speaker', async () => {
    const processors = new Map();
    const code = await readFile(new URL('../src/audio-worklet.js', import.meta.url), 'utf8');
    const audio = runInNewContext(`${code}\nFloat32Array`, {
        AudioWorkletProcessor: class { port = { postMessage() {} }; },
        registerProcessor: (name, Processor) => processors.set(name, Processor),
        sampleRate: 24000,
    });
    const capture = new (processors.get('screenflow-capture'))();
    const playback = new (processors.get('screenflow-playback'))();
    const samples = new audio(480);
    samples.set([-1, -0.5, 0.5, 1]);
    const silent = new audio(480);
    let packet;
    capture.port.postMessage = bytes => { packet = bytes; };
    capture.process([[samples]], [[silent]]);
    assert.equal(silent.some(Boolean), false);
    assert.equal(packet.byteLength, 960);
    const pcm = new DataView(packet);
    assert.deepEqual([0, 2, 4, 6].map(offset => pcm.getInt16(offset, true)), [-32768, -16384, 16384, 32767]);
    playback.port.onmessage({ data: { type: 'append', generation: 0, buffer: packet } });
    const speakers = new audio(480);
    playback.process([], [[speakers]]);
    assert.deepEqual([...speakers.subarray(0, 2)], [-1, -0.5]);
    assert.equal(speakers[3], 1);
});

test('diagnostic playback drains only after consumption and the meter tracks PCM amplitude', async () => {
    const port = { postMessage() {}, close() {} };
    const queue = createPlaybackQueue(port);
    const tone = speakerTestSignal(24000);
    assert.equal(pcmLevel(new Uint8Array(960)), meterFloor);
    assert.ok(pcmLevel(tone) < -10 && pcmLevel(tone) > -20);
    await queue.write(tone);
    let drained = false;
    const pending = queue.drain().then(() => drained = true);
    await Promise.resolve();
    assert.equal(drained, false);
    port.onmessage({ data: { type: 'consumed', generation: 0, bytes: tone.length } });
    await pending;
    assert.equal(drained, true);
    queue.close();
});

test('device discovery and malformed settings fall back to safe defaults', async () => {
    const mic = { kind: 'audioinput', deviceId: 'mic', label: 'Microphone' };
    assert.deepEqual(await listElectronAudioDevices({
        enumerateDevices: async () => [mic, mic, { ...mic, deviceId: 'default' }, { ...mic, kind: 'videoinput' }],
    }), [mic]);
    assert.deepEqual(await listElectronAudioDevices({ enumerateDevices: async () => { throw Error('permissions'); } }), []);
    assert.deepEqual(normalizeAudioSettings({ inputGainDb: 80, outputVolume: -5, outputDeviceId: '' }), {
        inputDeviceId: 'default', outputDeviceId: 'default', inputGainDb: 24, outputVolume: 0, echoCancellation: true,
    });
});

test('only the local editor main frame can request microphone or speaker selection', () => {
    let check;
    let request;
    const url = new URL('../src/index.html?theme=dark', import.meta.url).href;
    const contents = {
        getURL: () => url,
        session: {
            setPermissionCheckHandler: handler => { check = handler; },
            setPermissionRequestHandler: handler => { request = handler; },
        },
    };
    registerAudioPermissions({ webContents: contents });
    const local = {
        isMainFrame: true,
        requestingUrl: url,
    };
    assert.equal(check(contents, 'media', 'file:///', { ...local, mediaType: 'audio' }), true);
    assert.equal(check(contents, 'media', 'file:///', { ...local, mediaType: 'video' }), false);
    assert.equal(check(contents, 'speaker-selection', 'file:///', local), true);
    assert.equal(check({}, 'speaker-selection', 'file:///', local), false);
    assert.equal(check(contents, 'speaker-selection', 'file:///', { ...local, isMainFrame: false }), false);
    assert.equal(check(contents, 'speaker-selection', 'file:///', { ...local, requestingUrl: 'https://example.com' }), false);
    request(contents, 'media', result => assert.equal(result, true), { ...local, mediaTypes: ['audio'] });
    request(contents, 'media', result => assert.equal(result, false), { ...local, mediaTypes: ['audio', 'video'] });
    request(contents, 'display-capture', result => assert.equal(result, false), local);
});
