const { AiError, providerError } = require('./ai-errors.cjs');
const { textInstructions } = require('./text-instructions.cjs');

const endpoint = 'https://api.openai.com/v1/responses';

function createOpenAiText({ fetchResponse = globalThis.fetch, timeoutMs = 120_000 } = {}) {
    return async function editText({ modelId, effort, apiKey, operation, text, sourceLanguage, targetLanguage, glossary }) {
        let response;
        const signal = AbortSignal.timeout(timeoutMs);
        try {
            response = await fetchResponse(endpoint, {
                method: 'POST',
                headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model: modelId,
                    store: false,
                    reasoning: { effort },
                    instructions: textInstructions(operation, glossary),
                    input: JSON.stringify({ text, sourceLanguage, targetLanguage }),
                }),
                signal,
                redirect: 'error',
            });
        } catch {
            throw new AiError(signal.aborted ? 'ai-timeout' : 'ai-network-failed');
        }

        const data = await response.json().catch(() => undefined);
        if (!response.ok) throw providerError(response.status, data?.error?.code);
        if (signal.aborted) throw new AiError('ai-timeout');
        if (data?.status !== 'completed') throw new AiError('ai-provider-failed');

        const outputText = (data.output ?? []).filter(({ type }) => type === 'message')
            .flatMap(({ content }) => content)
            .filter((entry) => entry?.type === 'output_text' && typeof entry.text === 'string')
            .map(({ text: part }) => part)
            .join('');
        if (!outputText.trim()) throw new AiError('ai-empty-output');
        return { text: outputText, modelId };
    };
}

module.exports = { createOpenAiText };
