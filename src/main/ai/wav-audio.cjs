const { AiError } = require('./ai-errors.cjs');

const sampleRate = 24_000;
const bytesPerSample = 2;
const bytesPerSecond = sampleRate * bytesPerSample;
const maxAudioBytes = bytesPerSecond * 300;

function pcmToWav(chunks, byteLength) {
    if (!byteLength || byteLength % bytesPerSample) throw new AiError('ai-empty-output');
    if (byteLength > maxAudioBytes) throw new AiError('ai-output-too-large');
    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(byteLength + 36, 4);
    header.write('WAVEfmt ', 8);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(bytesPerSecond, 28);
    header.writeUInt16LE(bytesPerSample, 32);
    header.writeUInt16LE(bytesPerSample * 8, 34);
    header.write('data', 36);
    header.writeUInt32LE(byteLength, 40);
    return Buffer.concat([header, ...chunks], header.length + byteLength);
}

function wavDuration(wav) {
    if (wav.length > maxAudioBytes + 4096) throw new AiError('ai-output-too-large');
    if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
        throw new AiError('ai-empty-output');
    }
    let byteRate;
    for (let offset = 12; offset + 8 <= wav.length;) {
        const name = wav.toString('ascii', offset, offset + 4);
        const size = wav.readUInt32LE(offset + 4);
        const start = offset + 8;
        if (start + size > wav.length) break;
        if (name === 'fmt ' && size >= 16) byteRate = wav.readUInt32LE(start + 8);
        if (name === 'data' && byteRate && size) return size / byteRate;
        offset = start + size + size % 2;
    }
    throw new AiError('ai-empty-output');
}

function voiceWav(wav, modelId, voice) {
    return { bytes: Uint8Array.from(wav), filename: 'voiceover.wav', contentType: 'audio/wav',
        durationSeconds: wavDuration(wav), modelId, voice };
}

module.exports = { sampleRate, maxAudioBytes, pcmToWav, wavDuration, voiceWav };
