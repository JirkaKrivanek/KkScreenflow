const { randomBytes, timingSafeEqual } = require('node:crypto');
const { createServer } = require('node:http');
const { AiError } = require('../ai-errors.cjs');

const resource = 'https://mcp.higgsfield.ai/mcp';
const issuer = 'https://higgsfield.ai/_clerk';
const resourceMetadataUrl = new URL('https://mcp.higgsfield.ai/.well-known/oauth-protected-resource/mcp');
const clientMetadataUrl = 'https://jirkakrivanek.github.io/KkScreenflow/oauth/higgsfield-client.json';
const redirectUrl = 'http://127.0.0.1:49183/higgsfield/callback';
const settingsKey = 'higgsfield-oauth';

function requireEncryption(safeStorage) {
    if (!safeStorage.isEncryptionAvailable() || safeStorage.getSelectedStorageBackend?.() === 'basic_text') {
        throw new AiError('ai-key-store-unavailable');
    }
}

function callbackListener(state, signal) {
    return new Promise((resolve, reject) => {
        const callback = new URL(redirectUrl);
        const expected = Buffer.from(state);
        let acceptCode;
        let rejectCode;
        const code = new Promise((accept, reject) => { acceptCode = accept; rejectCode = reject; });
        // The browser may return before the OAuth helper has finished opening it.
        void code.catch(() => {});
        const server = createServer((request, response) => {
            if (!request.url?.startsWith('/') || request.url.startsWith('//')) {
                response.writeHead(400).end();
                return;
            }
            const url = new URL(request.url, callback);
            const received = Buffer.from(url.searchParams.get('state') ?? '');
            if (request.method !== 'GET' || request.headers.host !== callback.host
                || url.pathname !== callback.pathname || received.length !== expected.length
                || !timingSafeEqual(received, expected)) {
                response.writeHead(400).end();
                return;
            }
            const result = url.searchParams.get('code');
            if (result && !url.searchParams.has('error')) {
                response.writeHead(200, {
                    'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
                }).end('Return to Kk Screenflow to continue.');
                acceptCode(result);
            } else {
                response.writeHead(400, { 'Cache-Control': 'no-store' }).end('Higgsfield sign-in was cancelled.');
                rejectCode(new AiError('ai-cancelled'));
            }
        });
        function close() {
            signal.removeEventListener('abort', stop);
            server.close();
            server.closeIdleConnections?.();
        }
        function stop() {
            close();
            const failure = new AiError('ai-cancelled');
            rejectCode(failure);
            reject(failure);
        }
        server.once('error', () => {
            signal.removeEventListener('abort', stop);
            reject(new AiError('ai-higgsfield-callback'));
        });
        if (signal.aborted) { stop(); return; }
        signal.addEventListener('abort', stop, { once: true });
        server.listen(Number(callback.port), callback.hostname, () => resolve({ code, close }));
    });
}

function createHiggsfieldAuth(settings, safeStorage, openExternal, {
    auth = (...args) => require('../../../higgsfield-deps.cjs').auth(...args),
    fetchResponse = globalThis.fetch,
    listen = callbackListener,
    now = Date.now,
} = {}) {
    let signIn;
    let refresh;
    let revision = 0;

    function connected() {
        return Boolean(settings.read(settingsKey)?.encrypted);
    }

    function readTokens() {
        const encrypted = settings.read(settingsKey)?.encrypted;
        if (!encrypted) return undefined;
        requireEncryption(safeStorage);
        try {
            return JSON.parse(safeStorage.decryptString(Buffer.from(encrypted, 'base64')));
        } catch {
            throw new AiError('ai-key-store-unavailable');
        }
    }

    function saveTokens(tokens, expectedRevision) {
        if (revision !== expectedRevision) throw new AiError('ai-cancelled');
        requireEncryption(safeStorage);
        const expiresAt = now() + 1000 * (tokens.expires_in ?? 60);
        const encrypted = safeStorage.encryptString(JSON.stringify({ tokens, expiresAt })).toString('base64');
        settings.write(settingsKey, { encrypted });
    }

    function oauthProvider(expectedRevision, { state, interactive = false } = {}) {
        let discoveryState;
        let verifier;
        return {
            redirectUrl,
            clientMetadataUrl,
            clientMetadata: {
                client_name: 'Kk Screenflow',
                redirect_uris: [redirectUrl],
                grant_types: ['authorization_code', 'refresh_token'],
                response_types: ['code'],
                token_endpoint_auth_method: 'none',
            },
            clientInformation: () => ({ client_id: clientMetadataUrl, issuer }),
            state: () => state,
            tokens: () => interactive ? undefined : readTokens()?.tokens,
            saveTokens: (tokens) => saveTokens({
                ...tokens,
                refresh_token: tokens.refresh_token ?? (interactive ? undefined : readTokens()?.tokens.refresh_token),
            }, expectedRevision),
            saveCodeVerifier: (value) => { verifier = value; },
            codeVerifier: () => verifier,
            discoveryState: () => discoveryState,
            saveDiscoveryState: (value) => { discoveryState = value; },
            async redirectToAuthorization(url) {
                if (!interactive || revision !== expectedRevision) throw new AiError('ai-higgsfield-reconnect');
                if (url.origin !== new URL(issuer).origin || url.pathname !== '/_clerk/oauth/authorize') {
                    throw new AiError('ai-higgsfield-auth');
                }
                await openExternal(url.href);
            },
        };
    }

    function authorize(provider, signal, authorizationCode) {
        return auth(provider, {
            serverUrl: resource, resourceMetadataUrl, scope: 'openid email offline_access', authorizationCode,
            fetchFn: (url, init) => {
                const destination = new URL(url);
                if (!['https://higgsfield.ai', 'https://mcp.higgsfield.ai'].includes(destination.origin)) {
                    throw new AiError('ai-higgsfield-auth');
                }
                const timeout = AbortSignal.timeout(15_000);
                const signals = [signal, init?.signal, timeout].filter(Boolean);
                return fetchResponse(url, { ...init, signal: AbortSignal.any(signals), redirect: 'error' });
            },
        });
    }

    function connect() {
        if (signIn) return signIn.result;
        if (connected()) return { connected: true };
        requireEncryption(safeStorage);
        const controller = new AbortController();
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180_000)]);
        const expectedRevision = ++revision;
        const state = randomBytes(32).toString('base64url');
        const result = (async () => {
            const metadata = await fetchResponse(clientMetadataUrl, {
                signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]), redirect: 'error',
            });
            if (!metadata.ok || !metadata.headers.get('content-type')?.startsWith('application/json')) {
                throw new AiError('ai-higgsfield-client-metadata');
            }
            const client = await metadata.json();
            if (client.client_id !== clientMetadataUrl || !client.redirect_uris?.includes(redirectUrl)) {
                throw new AiError('ai-higgsfield-client-metadata');
            }
            const listener = await listen(state, signal);
            try {
                const provider = oauthProvider(expectedRevision, { state, interactive: true });
                if (await authorize(provider, signal) !== 'REDIRECT') throw new AiError('ai-higgsfield-auth');
                const code = await listener.code;
                if (await authorize(provider, signal, code) !== 'AUTHORIZED' || !connected()) {
                    throw new AiError('ai-higgsfield-auth');
                }
                return { connected: true };
            } finally {
                listener.close();
            }
        })().catch((error) => {
            if (signal.aborted) throw new AiError('ai-cancelled');
            if (error instanceof AiError) throw error;
            throw new AiError('ai-higgsfield-auth');
        }).finally(() => {
            if (signIn?.result === result) signIn = undefined;
        });
        signIn = { controller, result };
        return result;
    }

    function disconnect() {
        revision += 1;
        signIn?.controller.abort();
        signIn = undefined;
        refresh = undefined;
        settings.write(settingsKey, {});
        return { connected: false };
    }

    async function accessToken() {
        const saved = readTokens();
        if (!saved) throw new AiError('ai-higgsfield-reconnect');
        if (saved.expiresAt > now() + 30_000) return saved.tokens.access_token;
        if (!refresh) {
            const expectedRevision = revision;
            const pending = (async () => {
                try {
                    const status = await authorize(oauthProvider(expectedRevision), AbortSignal.timeout(25_000));
                    const fresh = readTokens();
                    if (status !== 'AUTHORIZED' || !fresh || expectedRevision !== revision) {
                        throw new AiError('ai-higgsfield-reconnect');
                    }
                    return fresh.tokens.access_token;
                } catch (error) {
                    if (error instanceof AiError && error.code === 'ai-higgsfield-reconnect' && expectedRevision === revision) disconnect();
                    if (error instanceof AiError) throw error;
                    throw new AiError('ai-higgsfield-auth');
                }
            })().finally(() => { if (refresh === pending) refresh = undefined; });
            refresh = pending;
        }
        return refresh;
    }

    return { connected, connect, disconnect, accessToken };
}

module.exports = { createHiggsfieldAuth, resource };
