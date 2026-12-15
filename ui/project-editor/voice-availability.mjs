import catalog from '../../src/main/ai/model-catalog.cjs';
import projectVoices from '../../src/project-voices.cjs';

const { voiceKey } = projectVoices;

export function availableProjectVoices(voices, hasKey, confirmedCatalogs) {
    return voices.filter((voice) => {
        const model = catalog.findModel(voice.modelId, 'speech');
        return model && hasKey?.[model.provider] && catalog.validVoice(model, voice.voiceId)
            && (confirmedCatalogs[model.id]?.has(voice.voiceId) ?? true);
    });
}

export function voiceoverHasVoice(event, keys) {
    return event.type !== 'voiceover' || keys.has(voiceKey(event.voice));
}

export function voiceoverWarnings(event, keys, instructionIds, voiceText, instructionText) {
    if (event.type !== 'voiceover') return '';
    const warnings = [];
    if (!voiceoverHasVoice(event, keys)) warnings.push(voiceText.voiceNotAssigned);
    if (!instructionIds.has(event.instructionId)) warnings.push(event.instructionId ? instructionText.missing : instructionText.unassigned);
    return warnings.join(' · ');
}
