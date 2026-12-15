const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const test = require('node:test');
const { createOpenAiLiveProvider } = require('../src/main/ai/live/openai-live.cjs');

class MockWebSocket extends EventEmitter {
    bufferedAmount = 0;
    sent = [];
    closeCode = undefined;
    terminated = false;

    send(message, callback) {
        this.sent.push(JSON.parse(message));
        if (this.holdWrite) this.lastCallback = callback;
        else callback();
    }

    close(code) {
        this.closeCode = code;
        this.emit('close');
    }

    terminate() {
        this.terminated = true;
        this.emit('close');
    }

    receive(event) {
        this.emit('message', Buffer.from(JSON.stringify(event)), false);
    }

    start() {
        this.emit('open');
        this.receive({ type: 'session.started', session: { id: 'sess_test' } });
    }

    finish(usage) {
        this.receive({ type: 'session.closed', session: { id: 'sess_test' }, reason: 'close_requested', usage });
    }
}

function setupTest(options) {
    const socket = new MockWebSocket();
    let handshake;
    const provider = createOpenAiLiveProvider({
        ...options,
        connectWebSocket(url, config) {
            handshake = { url, config };
            return socket;
        },
    });
    return {
        socket,
        provider,
        get handshake() { return handshake; },
        open(options) { return provider.open({ apiKey: 'test-key', ...options }); },
    };
}

test('opens the authenticated primary WebSocket and waits for session.started', async () => {
    const live = setupTest();
    const connecting = live.open({ voice: 'cedar', instructions: 'Mluv česky.' });
    assert.equal(live.provider.modelId, 'gpt-live-1.1');
    assert.equal(live.handshake.url, 'wss://api.openai.com/v1/live/sessions');
    assert.deepEqual(live.handshake.config.headers, { Authorization: 'Bearer test-key' });
    live.socket.emit('open');
    assert.deepEqual(live.socket.sent, [{
        type: 'session.start',
        session: {
            model: 'gpt-live-1.1',
            audio: { format: { type: 'audio/pcm', rate: 24000 }, output: { voice: 'cedar' } },
            instructions: 'Mluv česky.',
            store: false,
        },
    }]);
    let started = false;
    connecting.then(() => { started = true; });
    await new Promise(setImmediate);
    assert.equal(started, false);
    live.socket.receive({ type: 'session.started', session: { id: 'sess_test' } });
    const session = await connecting;
    assert.equal(session.id, 'sess_test');
    assert.deepEqual(session.format, { encoding: 'pcm16le', channels: 1, sampleRate: 24000 });
    live.socket.finish();
    await session.closed;
    assert.equal(live.socket.closeCode, 1000);
});

test('exchanges aligned PCM bytes and gives both transcript speakers independently of audio', async () => {
    const live = setupTest();
    const connecting = live.open();
    live.socket.start();
    const session = await connecting;
    const input = Uint8Array.of(9, 0, 128, 255, 127, 9).subarray(1, 5);
    await session.sendAudio(input);
    assert.deepEqual(live.socket.sent[1], { type: 'session.input_audio.append', audio: 'AID/fw==' });
    await assert.rejects(session.sendAudio(Uint8Array.of(0)), { code: 'ai-live-invalid-audio' });

    const audio = session.audio.getReader();
    const transcript = session.transcript.getReader();
    live.socket.receive({ type: 'session.input_transcript.delta', delta: 'Dobrý ', start_ms: 10, end_ms: 180 });
    live.socket.receive({ type: 'session.output_audio.delta', delta: 'AID/fw==' });
    live.socket.receive({ type: 'session.output_transcript.delta', delta: 'Ahoj', start_ms: 200, end_ms: 540 });

    assert.deepEqual((await audio.read()).value, input);
    assert.deepEqual((await transcript.read()).value, {
        speaker: 'user', text: 'Dobrý ', startMs: 10, endMs: 180,
    });
    assert.deepEqual((await transcript.read()).value, {
        speaker: 'assistant', text: 'Ahoj', startMs: 200, endMs: 540,
    });

    const closing = session.close();
    assert.equal(session.close(), closing);
    assert.deepEqual(live.socket.sent[2], { type: 'session.close' });
    assert.equal(live.socket.sent.length, 3);
    await assert.rejects(session.sendAudio(input), { code: 'ai-live-session-closed' });
    live.socket.receive({ type: 'session.output_audio.delta', delta: 'AAA=' });
    const usage = { input_audio_tokens: 40, output_audio_tokens: 26 };
    live.socket.finish(usage);
    assert.deepEqual(await closing, { reason: 'close_requested', sessionId: 'sess_test', usage });
    assert.deepEqual((await audio.read()).value, Uint8Array.of(0, 0));
    assert.equal((await audio.read()).done, true);
    assert.equal((await transcript.read()).done, true);
});

test('cancelling an unused stream does not interrupt the other output or transport', async () => {
    const live = setupTest();
    const connecting = live.open();
    live.socket.start();
    const session = await connecting;
    await session.audio.cancel();
    for (let i = 0; i < 10; i += 1) {
        live.socket.receive({ type: 'session.output_audio.delta', delta: Buffer.alloc(48_000).toString('base64') });
    }
    const reader = session.transcript.getReader();
    live.socket.receive({ type: 'session.output_transcript.delta', delta: 'Ahoj', start_ms: 200, end_ms: 540 });
    assert.equal((await reader.read()).value.text, 'Ahoj');
    live.socket.finish();
    assert.equal((await reader.read()).done, true);
    await session.closed;
});

test('bounds queued input and fails on unread audio overflow', async () => {
    const live = setupTest();
    const connecting = live.open();
    live.socket.start();
    const session = await connecting;
    live.socket.holdWrite = true;
    const heldWrite = session.sendAudio(new Uint8Array(96_000));
    const secondWrite = session.sendAudio(new Uint8Array(96_000));
    await assert.rejects(session.sendAudio(new Uint8Array(96_000)), { code: 'ai-live-audio-backpressure' });
    const audioError = { code: 'ai-live-audio-backpressure' };
    const delta = Buffer.alloc(96_000).toString('base64');
    for (let i = 0; i < 3; i += 1) live.socket.receive({ type: 'session.output_audio.delta', delta });
    await Promise.all([
        assert.rejects(session.closed, audioError),
        assert.rejects(session.audio.getReader().read(), audioError),
        assert.rejects(heldWrite, audioError),
        assert.rejects(secondWrite, audioError),
    ]);
    assert.equal(live.socket.terminated, true);
});

test('rejects startup errors, invalid protocol messages and missing finalization', async (context) => {
    await context.test('HTTP auth error', async () => {
        const live = setupTest();
        const connecting = live.open();
        live.socket.emit('unexpected-response', {}, { statusCode: 401, resume() {} });
        await assert.rejects(connecting, { code: 'ai-authentication' });
    });
    await context.test('invalid PCM response', async () => {
        const live = setupTest();
        const connecting = live.open();
        live.socket.start();
        const session = await connecting;
        live.socket.receive({ type: 'session.output_audio.delta', delta: 'AA==' });
        await assert.rejects(session.closed, { code: 'ai-live-protocol' });
        assert.equal(live.socket.terminated, true);
    });
    await context.test('socket ended before finalization', async () => {
        const live = setupTest();
        const connecting = live.open();
        live.socket.start();
        const session = await connecting;
        live.socket.emit('close', 1000);
        await assert.rejects(session.closed, { code: 'ai-live-disconnected' });
    });
    await context.test('finalization timed out', async () => {
        const live = setupTest({ closeTimeoutMs: 5 });
        const connecting = live.open();
        live.socket.start();
        const session = await connecting;
        await assert.rejects(session.close(), { code: 'ai-live-close-timeout' });
        assert.equal(live.socket.terminated, true);
    });
});

test('aborts both startup and an already active session', async () => {
    const pending = setupTest();
    const pendingAbort = new AbortController();
    const connecting = pending.open({ signal: pendingAbort.signal });
    pendingAbort.abort();
    await assert.rejects(connecting, { code: 'ai-cancelled' });
    assert.equal(pending.socket.terminated, true);

    const live = setupTest();
    const linked = live.open();
    live.socket.start();
    const session = await linked;
    const read = session.transcript.getReader().read();
    session.cancel();
    await assert.rejects(read, { code: 'ai-cancelled' });
    await assert.rejects(session.closed, { code: 'ai-cancelled' });
    assert.equal(live.socket.terminated, true);
});
