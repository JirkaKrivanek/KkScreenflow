const pcmFormat = Object.freeze({ encoding: 'pcm16le', channels: 1, sampleRate: 24_000 });

/**
 * Timestamps are session-relative milliseconds, with an exclusive end.
 * Transcript fragments arrive in delivery order and can be part of a word or sentence.
 * @typedef {{speaker: 'user' | 'assistant', text: string, startMs: number, endMs: number}} TranscriptChunk
 */

/**
 * @typedef {{reason: string, sessionId: string, usage: object | null}} LiveSessionEnd
 */

/**
 * Read audio and transcript independently. Subscribe to both or cancel the reader
 * for any unused stream. The receive buffers are bounded, as is the WebSocket send queue.
 *
 * sendAudio resolves after writing the bytes to the transport. close finalizes the
 * session and allows pending output to drain. cancel aborts the connection immediately.
 *
 * @typedef {object} LiveSession
 * @property {string} id
 * @property {typeof pcmFormat} format
 * @property {ReadableStream<Uint8Array>} audio
 * @property {ReadableStream<TranscriptChunk>} transcript
 * @property {Promise<LiveSessionEnd>} closed
 * @property {(chunk: Uint8Array) => Promise<void>} sendAudio
 * @property {() => Promise<LiveSessionEnd>} close
 * @property {() => void} cancel
 */

/**
 * Each provider adapts its native audio protocol to this interface.
 * @typedef {{apiKey: string, voice?: string, instructions?: string, signal?: AbortSignal}} LiveSessionOptions
 * @typedef {{modelId: string, open: (options: LiveSessionOptions) => Promise<LiveSession>}} LiveVoiceProvider
 */

module.exports = { pcmFormat };
