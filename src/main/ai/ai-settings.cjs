const { randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { models, providers, defaultTextModel, defaultSpeechModel, defaultLiveModel, findModel, validVoice } = require('./model-catalog.cjs');
const { normalizeAudioSettings } = require('../../audio-config.cjs');
const { readInstruction, readInstructions } = require('../../voice-instructions.cjs');
const { commonVoiceInstruction } = require('./common-voice-instruction.cjs');
const { AiError } = require('./ai-errors.cjs');
const { readOverrides } = require('../../keyboard-shortcuts.cjs');

const settingsKey = 'ai-and-audio';

function normalizePreferences(candidate) {
    const text = findModel(candidate?.textModelId, 'text') ?? findModel(defaultTextModel);
    const speech = findModel(candidate?.speechModelId, 'speech') ?? findModel(defaultSpeechModel);
    const live = findModel(candidate?.liveModelId, 'live') ?? findModel(defaultLiveModel);
    const reasoningByModel = Object.fromEntries(models.filter((model) => model.efforts).map((model) => {
        const effort = candidate?.reasoningByModel?.[model.id];
        return [model.id, model.efforts.includes(effort) ? effort : model.defaultEffort];
    }));
    const speechVoicesByModel = Object.fromEntries(models.filter(({ kind }) => kind === 'speech').map((model) => {
        const saved = candidate?.speechVoicesByModel?.[model.id];
        const legacy = model.id === speech.id ? candidate?.speechVoice : undefined;
        const id = validVoice(model, saved?.id) ? saved.id : validVoice(model, legacy) ? legacy : model.defaultVoice;
        const label = model.voices || typeof saved?.label !== 'string' ? id : saved.label.trim().slice(0, 130) || id;
        return [model.id, id ? { id, label } : null];
    }));
    return {
        textModelId: text.id,
        reasoningByModel,
        speechModelId: speech.id,
        speechVoicesByModel,
        liveModelId: live.id,
        liveVoice: live.voices.includes(candidate?.liveVoice) ? candidate.liveVoice : live.defaultVoice,
        audio: normalizeAudioSettings(candidate?.audio),
        voiceInstructions: readInstructions(candidate?.voiceInstructions),
        editorShortcuts: readOverrides(candidate?.editorShortcuts, { preservePrevious: true }) ?? {},
    };
}

function createAiSettings(settings, safeStorage, higgsfield) {
    function current() {
        const { preferences: stored, encryptedKeys, providerKeys } = settings.read(settingsKey) ?? {};
        const preferences = normalizePreferences(stored);
        if (providerKeys) return { preferences, providerKeys };
        const modelOrder = [preferences.textModelId, preferences.speechModelId, preferences.liveModelId, ...models.map(({ id }) => id)];
        const migrated = {};
        for (const id of modelOrder) {
            const { provider } = findModel(id);
            if (!migrated[provider] && hasCiphertext(encryptedKeys?.[id])) migrated[provider] = encryptedKeys[id];
        }
        return { preferences, providerKeys: migrated };
    }

    function hasCiphertext(value) {
        return typeof value === 'string' && value.length > 0;
    }

    function publicSettings({ preferences, providerKeys }) {
        const hasKeyByProvider = Object.fromEntries(providers.map(({ id }) => [id, hasCiphertext(providerKeys[id])]));
        if (higgsfield) hasKeyByProvider.higgsfield = higgsfield.connected();
        return { ...preferences, hasKeyByProvider };
    }

    function requireEncryption() {
        try {
            if (safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text') return;
        } catch { /* The system credential store is unavailable. */ }
        throw new AiError('ai-key-store-unavailable');
    }

    return {
        seedVoiceInstructions() {
            const record = current();
            if (record.preferences.voiceInstructions.length) return;
            record.preferences.voiceInstructions = [{ ...commonVoiceInstruction, id: randomUUID() }];
            settings.write(settingsKey, record);
        },

        publishVoiceInstruction(value) {
            const instruction = readInstruction({ name: value?.name, body: value?.body, id: randomUUID() });
            if (!instruction) throw new AiError('ai-invalid-input');
            const record = current();
            record.preferences.voiceInstructions.push(instruction);
            settings.write(settingsKey, record);
            return publicSettings(record);
        },

        read() {
            return publicSettings(current());
        },

        save(update) {
            if (!update || typeof update !== 'object' || !update.preferences || typeof update.preferences !== 'object') {
                throw new AiError('ai-invalid-input');
            }
            const stored = current();
            const providerKeys = { ...stored.providerKeys };
            const preferences = normalizePreferences(update.preferences);
            if (!Object.hasOwn(update.preferences, 'editorShortcuts')) {
                preferences.editorShortcuts = stored.preferences.editorShortcuts;
            } else if (!readOverrides(update.preferences.editorShortcuts)) {
                throw new AiError('invalid-editor-shortcuts');
            }
            if (!Object.hasOwn(update.preferences, 'voiceInstructions')) {
                preferences.voiceInstructions = stored.preferences.voiceInstructions;
            } else if (!Array.isArray(update.preferences.voiceInstructions)
                || preferences.voiceInstructions.length !== update.preferences.voiceInstructions.length) {
                throw new AiError('ai-invalid-input');
            } else if (Object.hasOwn(update, 'expectedVoiceInstructions')
                && !isDeepStrictEqual(stored.preferences.voiceInstructions, readInstructions(update.expectedVoiceInstructions))) {
                throw new AiError('ai-voice-instructions-conflict');
            }
            const keyChanges = update.keyChanges ?? {};
            if (typeof keyChanges !== 'object' || Array.isArray(keyChanges)) throw new AiError('ai-invalid-input');
            for (const [id, value] of Object.entries(keyChanges)) {
                if (!providers.some((provider) => provider.id === id) || (value !== null && typeof value !== 'string')) {
                    throw new AiError('ai-invalid-input');
                }
                if (value === null) {
                    delete providerKeys[id];
                    continue;
                }
                const key = value.trim();
                if (!key || key.length > 1024 || /\s/u.test(key)) throw new AiError('ai-invalid-input');
                requireEncryption();
                try {
                    providerKeys[id] = safeStorage.encryptString(key).toString('base64');
                } catch {
                    throw new AiError('ai-key-store-unavailable');
                }
            }
            const record = { preferences, providerKeys };
            settings.write(settingsKey, record);
            return publicSettings(record);
        },

        getKey(providerId) {
            if (!providers.some(({ id }) => id === providerId)) throw new AiError('ai-model-unavailable');
            const value = current().providerKeys[providerId];
            if (!hasCiphertext(value)) throw new AiError('ai-key-missing');
            requireEncryption();
            try {
                return safeStorage.decryptString(Buffer.from(value, 'base64'));
            } catch {
                throw new AiError('ai-key-store-unavailable');
            }
        },
    };
}

module.exports = { createAiSettings };
