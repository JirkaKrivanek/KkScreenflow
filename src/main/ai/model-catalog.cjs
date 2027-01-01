const standardEfforts = ['low', 'medium', 'high', 'xhigh', 'max'];
const realtimeVoices = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse', 'marin', 'cedar'];
const geminiMaleVoices = [
    'Achird', 'Algenib', 'Algieba', 'Alnilam', 'Charon', 'Enceladus', 'Fenrir', 'Iapetus', 'Orus',
    'Puck', 'Rasalgethi', 'Sadachbia', 'Sadaltager', 'Schedar', 'Umbriel', 'Zubenelgenubi',
];
const geminiFemaleVoices = [
    'Achernar', 'Aoede', 'Autonoe', 'Callirrhoe', 'Despina', 'Erinome', 'Gacrux', 'Kore',
    'Laomedeia', 'Leda', 'Pulcherrima', 'Sulafat', 'Vindemiatrix', 'Zephyr',
];
const geminiVoices = [...geminiMaleVoices, ...geminiFemaleVoices];
const liveVoices = [
    'alloy', 'ash', 'ballad', 'beacon', 'bossa', 'brise', 'calandria', 'cedar', 'cinder', 'compas',
    'coral', 'delta', 'destello', 'echo', 'flitz', 'gleam', 'halo', 'harema', 'hornero', 'juni',
    'luciernaga', 'marin', 'meridian', 'nira', 'noeul', 'nuri', 'pearl', 'quartz', 'ripple', 'sage',
    'shida', 'shimmer', 'sillage', 'stone', 'tempo', 'verse', 'vesper', 'willow',
];

const providers = [
    { id: 'openai', label: 'OpenAI' },
    { id: 'google', label: 'Google' },
    { id: 'elevenlabs', label: 'ElevenLabs' },
];

const models = [
    { id: 'gpt-6.3-astra', label: 'GPT-6.3 Astra', provider: 'openai', kind: 'text', tier: 'strong',
        efforts: standardEfforts, defaultEffort: 'low' },
    { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', provider: 'openai', kind: 'text', tier: 'balanced',
        efforts: standardEfforts, defaultEffort: 'low' },
    { id: 'gpt-6-luna', label: 'GPT-6 Luna', provider: 'openai', kind: 'text', tier: 'economical',
        efforts: ['none', ...standardEfforts], defaultEffort: 'none' },
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', provider: 'google', kind: 'text',
        efforts: ['low', 'medium', 'high', 'xhigh'], defaultEffort: 'low' },
    { id: 'gpt-realtime-2.1-mini', label: 'GPT-Realtime-2.1 mini', provider: 'openai', kind: 'speech',
        voices: realtimeVoices, defaultVoice: 'marin' },
    { id: 'gemini-3.8-flash-tts', label: 'Gemini 3.8 Flash TTS', provider: 'google', kind: 'speech',
        voices: geminiVoices, defaultVoice: 'Kore' },
    { id: 'gemini-3.8-flash-lite-tts', label: 'Gemini 3.8 Flash-Lite TTS', provider: 'google', kind: 'speech',
        voices: geminiVoices, defaultVoice: 'Kore' },
    { id: 'eleven_v4', label: 'ElevenLabs · Eleven v4', provider: 'elevenlabs', kind: 'speech' },
    { id: 'eleven_multilingual_v2', label: 'Eleven Multilingual v2', provider: 'elevenlabs', kind: 'speech' },
    { id: 'elevenlabs_v4', label: 'Higgsfield · Eleven v4', provider: 'higgsfield', kind: 'speech', auth: 'oauth', catalogPreview: true },
    { id: 'gpt-live-1.1', label: 'GPT-Live-1.1', provider: 'openai', kind: 'live',
        voices: liveVoices, defaultVoice: 'marin' },
];

const defaultTextModel = 'gpt-6.2-sol';
const defaultSpeechModel = 'gpt-realtime-2.1-mini';
const defaultLiveModel = 'gpt-live-1.1';

function findModel(id, kind) {
    return models.find((model) => model.id === id && (!kind || model.kind === kind));
}

function validVoice(model, id) {
    if (model.provider === 'higgsfield') return validHiggsfieldVoice(id);
    return typeof id === 'string' && (model.voices ? model.voices.includes(id) : /^[A-Za-z0-9_-]{1,128}$/u.test(id));
}

const higgsfieldVoicePattern = /^(preset|element)_([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/u;
function validHiggsfieldVoice(id) {
    return typeof id === 'string' && higgsfieldVoicePattern.test(id);
}

function availableVoiceModels(kind, keys) {
    return models.filter((model) => model.kind === kind && keys?.[model.provider] === true);
}

module.exports = {
    models, providers, defaultTextModel, defaultSpeechModel, defaultLiveModel, findModel,
    validVoice, validHiggsfieldVoice, higgsfieldVoicePattern, availableVoiceModels, geminiMaleVoices, geminiFemaleVoices,
};
