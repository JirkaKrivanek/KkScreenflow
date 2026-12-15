const { AiError, providerError } = require('./ai-errors.cjs');

async function providerRequest(fetchResponse, url, options, timeoutMs, readResponse, cancellation) {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = cancellation ? AbortSignal.any([timeout, cancellation]) : timeout;
    try {
        const response = await fetchResponse(url, { ...options, signal, redirect: 'error' });
        if (!response.ok) {
            const data = await response.json().catch(() => undefined);
            const error = data?.error;
            const keyRejected = error?.details?.some?.(({ reason }) => reason === 'API_KEY_INVALID');
            throw providerError(keyRejected ? 401 : response.status, data?.detail?.status ?? error?.code ?? data?.detail?.code);
        }
        return await readResponse(response);
    } catch (error) {
        if (cancellation?.aborted) throw new AiError('ai-cancelled');
        if (error instanceof AiError) throw error;
        throw new AiError(timeout.aborted ? 'ai-timeout' : 'ai-network-failed');
    }
}

module.exports = { providerRequest };
