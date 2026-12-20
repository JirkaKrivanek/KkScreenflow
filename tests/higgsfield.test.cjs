const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHiggsfieldAuth, resource } = require('../src/main/ai/higgsfield/oauth.cjs');
const { createHiggsfieldProvider } = require('../src/main/ai/higgsfield/provider.cjs');

const client = require('../docs/oauth/higgsfield-client.json');
const issuer = 'https://higgsfield.ai/_clerk';
const voiceId = '30fc8796-ceb6-4a66-b3a7-4a145ef7f346';
const voice = `preset_${voiceId}`;
const modelId = 'elevenlabs_v4';
const audioUrl = 'https://d1xarpci4ikg0w.cloudfront.net/test.mp3';

test('Higgsfield uses CIMD with PKCE and persists and refreshes the session', async () => {
    let saved;
    let state;
    let now = 0;
    let grants = 0;
    const session = createHiggsfieldAuth({
        read: () => saved,
        write: (_key, value) => { saved = value; },
    }, {
        isEncryptionAvailable: () => true,
        encryptString: (value) => Buffer.from(value),
        decryptString: (value) => value.toString(),
    }, async (address) => {
        const url = new URL(address);
        assert.equal(url.searchParams.get('state'), state);
        assert.equal(url.searchParams.get('client_id'), client.client_id);
        assert.equal(url.searchParams.get('resource'), resource);
        assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
        assert.equal(url.searchParams.get('redirect_uri'), client.redirect_uris[0]);
    }, {
        now: () => now,
        listen: async (value) => {
            state = value;
            return { code: Promise.resolve('fixture-code'), close() {} };
        },
        fetchResponse: async (address, init) => {
            const url = new URL(address);
            if (url.href === client.client_id) return Response.json(client);
            if (url.pathname === '/.well-known/oauth-protected-resource/mcp') {
                return Response.json({ resource, authorization_servers: [issuer] });
            }
            if (url.pathname === '/.well-known/oauth-authorization-server/_clerk') {
                return Response.json({
                    issuer, authorization_endpoint: `${issuer}/oauth/authorize`, token_endpoint: `${issuer}/oauth/token`,
                    response_types_supported: ['code'], code_challenge_methods_supported: ['S256'],
                    client_id_metadata_document_supported: true, token_endpoint_auth_methods_supported: ['none'],
                });
            }
            assert.equal(url.href, `${issuer}/oauth/token`);
            const form = new URLSearchParams(init.body);
            assert.equal(form.get('client_id'), client.client_id);
            assert.equal(form.get('resource'), resource);
            if (grants++ === 0) {
                assert.equal(form.get('grant_type'), 'authorization_code');
                assert.equal(form.get('code'), 'fixture-code');
                assert.ok(form.get('code_verifier'));
                return Response.json({ access_token: 'first', refresh_token: 'refresh', token_type: 'Bearer', expires_in: 600 });
            }
            assert.equal(form.get('grant_type'), 'refresh_token');
            assert.equal(form.get('refresh_token'), 'refresh');
            return Response.json({ access_token: 'refreshed', token_type: 'Bearer', expires_in: 600 });
        },
    });
    assert.equal(session.connected(), false);
    assert.deepEqual(await session.connect(), { connected: true });
    assert.equal(await session.accessToken(), 'first');
    now = 590_000;
    assert.deepEqual(await Promise.all([session.accessToken(), session.accessToken()]), ['refreshed', 'refreshed']);
    assert.equal(grants, 2);
    assert.deepEqual(session.disconnect(), { connected: false });
    await assert.rejects(session.accessToken(), { code: 'ai-higgsfield-reconnect' });
});

function providerFixture({ status = 'completed', resultUrl = audioUrl } = {}) {
    const calls = [];
    let connected = true;
    const provider = createHiggsfieldProvider({
        connected: () => connected,
        accessToken: async () => 'fixture-token',
        disconnect: () => { connected = false; },
    }, (bytes, model, voice) => ({ bytes: bytes.toString(), model, voice }), {
        async fetchResponse(address, init) {
            const url = new URL(address);
            if (url.href === audioUrl) {
                assert.equal(new Headers(init.headers).get('authorization'), null);
                return new Response('fixture-audio');
            }
            assert.equal(url.href, resource);
            assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture-token');
            if (init.method === 'GET') return new Response(null, { status: 405 });
            const message = JSON.parse(init.body);
            const { id, method, params } = message;
            if (method === 'initialize') return Response.json({
                jsonrpc: '2.0', id, result: { protocolVersion: params.protocolVersion,
                    capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } },
            });
            if (method === 'notifications/initialized') return new Response(null, { status: 202 });
            calls.push(params);
            let result;
            if (params.name === 'list_voices') {
                result = params.arguments.cursor
                    ? { voices: [{ voice_type: 'element', voice_id: voiceId, name: 'Custom' }] }
                    : { has_more: true, next_cursor: 'next',
                        voices: [{ voice_type: 'preset', voice_id: voiceId, name: 'Arthur', gender: 'male', preview_url: audioUrl }] };
            } else if (params.name === 'generate_audio') {
                result = { results: [{ id: 'job-id', status: 'pending' }] };
            } else {
                assert.deepEqual(params.arguments.jobs, [{ index: 0, job_id: 'job-id' }]);
                result = { jobs: [{ job_id: 'job-id', status, result_url: resultUrl }] };
            }
            return Response.json({ jsonrpc: '2.0', id, result: { content: [], structuredContent: result } });
        },
    });
    return { provider, calls };
}

test('Higgsfield lists both pages, previews without generating and submits narration with the selected voice', async () => {
    const { provider, calls } = providerFixture();
    assert.deepEqual((await provider.listVoices()).map(({ id, label }) => ({ id, label })), [
        { id: voice, label: 'Arthur' }, { id: `element_${voiceId}`, label: 'Custom' },
    ]);
    const result = { bytes: 'fixture-audio', model: modelId, voice };
    assert.deepEqual(await provider.previewSpeech({ modelId, voice }), result);
    assert.deepEqual(calls.map(({ name }) => name), ['list_voices', 'list_voices']);
    assert.deepEqual(await provider.synthesizeSpeech({ modelId, voice, text: '[pause] Zkus to.', instructions: 'notes\n[deep voice]' }), result);
    assert.deepEqual(calls.map(({ name }) => name), ['list_voices', 'list_voices', 'generate_audio', 'jobs_wait']);
    assert.deepEqual(calls[2].arguments.params.dialogue,
        [{ text: '[deep voice] [pause] Zkus to.', voice_type: 'preset', voice_id: voiceId }]);
});

test('Higgsfield does not resubmit failed paid jobs or download non-Higgsfield media', async () => {
    for (const [options, code] of [
        [{ status: 'failed' }, 'ai-higgsfield-request'],
        [{ resultUrl: 'https://example.com/result.mp3' }, 'ai-higgsfield-media'],
    ]) {
        const { provider, calls } = providerFixture(options);
        await assert.rejects(provider.synthesizeSpeech({ modelId, voice, text: 'Text' }), { code });
        assert.deepEqual(calls.map(({ name }) => name), ['generate_audio', 'jobs_wait']);
    }
});
