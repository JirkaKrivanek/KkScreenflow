class AiError extends Error {
    constructor(code, detail) {
        super(code);
        this.name = 'AiError';
        this.code = code;
        this.detail = detail;
    }
}

function providerError(status, code) {
    if (code === 'missing_permissions') return new AiError('ai-missing-permission');
    if (status === 401 || status === 403 || code === 'invalid_api_key') return new AiError('ai-authentication');
    if (status === 429 || ['rate_limit_exceeded', 'insufficient_quota'].includes(code)) return new AiError('ai-rate-limit');
    if (status === 404 || code === 'model_not_found') return new AiError('ai-model-unavailable');
    return new AiError('ai-provider-failed');
}

module.exports = { AiError, providerError };
