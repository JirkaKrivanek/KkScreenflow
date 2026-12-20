const { randomUUID } = require('node:crypto');
const { AiError } = require('../ai/ai-errors.cjs');
const { elevenSpeechBody } = require('../ai/elevenlabs.cjs');
const { speechText: higgsfieldSpeechText } = require('../ai/higgsfield/provider.cjs');
const { findModel, validVoice } = require('../ai/model-catalog.cjs');
const { readVersion } = require('./versions.cjs');
const { editorData } = require('./editor.cjs');
const { ProjectError } = require('./files.cjs');
const { voiceKey } = require('../../project-voices.cjs');
const { synthesisTextLimit, synthesisInstructionsLimit } = require('../../voiceover-text.cjs');
const { fingerprint, sourceFingerprint } = require('./narration-text.cjs');
const { audioKey, openAudioStore } = require('./narration-audio-store.cjs');

function recordingSignature(input) {
    if (input.modelId === 'eleven_v4' && input.text?.trim()) {
        return fingerprint({ voice: input.voice, request: elevenSpeechBody(input) });
    }
    if (input.modelId === 'elevenlabs_v4' && input.text?.trim()) {
        return fingerprint({ modelId: input.modelId, voice: input.voice, text: higgsfieldSpeechText(input.text, input.instructions) });
    }
    return fingerprint(input);
}

function* narrationInputs(data, settings, target) {
    const primary = data.languages[0];
    const templates = new Map([...(settings.voiceInstructions ?? []), ...(data.voiceInstructions ?? [])]
        .map((entry) => [entry.id, entry.body]));
    const events = data.events.filter(({ type, id }) => type === 'voiceover' && (!target || target.id === id))
        .sort((a, b) => a.frame - b.frame);
    if (target && (!events.length || !data.languages.includes(target.language))) throw new ProjectError('invalid-event');
    for (const { id, frame, retimeOffset, text: original, voice, instructionId, customInstructions, translations } of events) {
        const template = templates.get(instructionId);
        const instructions = [data.glossary, template, customInstructions].filter((part) => part?.trim()).join('\n\n');
        const reference = sourceFingerprint(primary, original);
        for (const language of target ? [target.language] : data.languages) {
            const translation = translations?.[language];
            const text = language === primary ? original : translation?.text;
            const code = !original.trim() || !text?.trim() ? 'voiceover-text-missing'
                : language !== primary && translation.source !== reference ? 'voiceover-translation-stale' : undefined;
            yield { id, frame, retimeOffset, language, code, voice, template, input: { text, language, modelId: voice?.modelId, voice: voice?.voiceId, instructions } };
        }
    }
}

function narrationPlan(data, settings, stored, target) {
    const issues = [];
    const all = [];
    let deliveryUnsupported = false;
    const preferred = new Set(data.preferredVoices?.map(voiceKey));
    for (const { id, language, code: textIssue, voice, template, input } of narrationInputs(data, settings, target)) {
        const model = findModel(input.modelId, 'speech');
        let code = textIssue;
        if (!code && (!model || !preferred.has(voiceKey(voice)) || !validVoice(model, voice.voiceId))) code = 'voiceover-voice-missing';
        if (!code && !settings.hasKeyByProvider?.[model.provider]) {
            code = model.auth === 'oauth' ? 'ai-higgsfield-reconnect' : 'ai-key-missing';
        }
        if (!code && !template) code = 'voiceover-instruction-missing';
        if (!code && (input.text.length > synthesisTextLimit || input.instructions.length > synthesisInstructionsLimit
            || (model.provider === 'higgsfield' && higgsfieldSpeechText(input.text, input.instructions).length > synthesisTextLimit))) {
            code = 'voiceover-input-too-long';
        }
        if (code) {
            issues.push({ id, language, code });
            continue;
        }
        if (['elevenlabs', 'higgsfield'].includes(model.provider) && input.instructions) deliveryUnsupported = true;
        const signature = recordingSignature(input);
        all.push({ id, language, signature, input, current: stored[audioKey(id, language)]?.signature === signature });
    }
    return { issues, all, changed: all.filter((task) => !task.current), deliveryUnsupported };
}

function recordedNarration(data, settings, stored) {
    const issues = [];
    const ready = [];
    for (const { id, frame, retimeOffset, language, code: textIssue, voice, template, input } of narrationInputs(data, settings)) {
        const entry = stored[audioKey(id, language)];
        let code = textIssue;
        if (!code && !voice) code = 'voiceover-voice-missing';
        if (!code && !template) code = 'voiceover-instruction-missing';
        if (!code && !entry) code = 'voiceover-audio-missing';
        if (!code && entry.signature !== recordingSignature(input)) code = 'voiceover-recording-stale';
        if (code) issues.push({ id, frame, language, code });
        else ready.push({ id, frame, ...(retimeOffset ? { retimeOffset } : {}), language, duration: entry.duration });
    }
    return { issues, ready };
}

function createNarrationGeneration(ai) {
    let job;
    let preparing = false;

    async function inspect({ directory, versionId }, target) {
        const data = editorData(await readVersion(directory, versionId));
        const store = await openAudioStore(directory, versionId);
        return { store, plan: narrationPlan(data, ai.read(), store.items, target) };
    }

    async function run(current, tasks, store) {
        for (const task of tasks) {
            const { id, language } = task;
            if (current.signal.aborted) break;
            current.progress.current = { id, language, modelId: task.input.modelId };
            try {
                const output = await ai.service.synthesizeSpeech(task.input, current.signal);
                await store.replace(task, output, current.signal);
                current.progress.succeeded++;
            } catch (error) {
                if (current.signal.aborted) break;
                const code = error instanceof AiError || error instanceof ProjectError ? error.code : 'voiceover-storage-failed';
                current.progress.errors.push({ id, language, code });
            }
            current.progress.done++;
        }
        current.progress.current = null;
        current.progress.state = current.signal.aborted ? 'cancelled' : 'finished';
    }

    return {
        async plan(location, target) {
            const { plan } = await inspect(location, target);
            return { issues: plan.issues, total: plan.all.length, changed: plan.changed.length,
                deliveryUnsupported: plan.deliveryUnsupported };
        },

        async start(location, projectId, mode, target) {
            if (!['changed', 'all', 'single'].includes(mode) || (mode === 'single' && !target)) throw new ProjectError('invalid-event');
            if (preparing || job?.progress.state === 'running') throw new ProjectError('voiceover-busy');
            preparing = true;
            try {
                const { store, plan } = await inspect(location, mode === 'single' ? target : undefined);
                if (plan.issues.length) return { issues: plan.issues };
                const tasks = mode === 'changed' ? plan.changed : plan.all;
                const controller = new AbortController();
                const progress = { runId: randomUUID(), state: tasks.length ? 'running' : 'finished',
                    total: tasks.length, done: 0, succeeded: 0, errors: [], current: null };
                job = { projectId, controller, signal: controller.signal, progress };
                if (tasks.length) void run(job, tasks, store);
                return { progress, deliveryUnsupported: plan.deliveryUnsupported };
            } finally {
                preparing = false;
            }
        },

        progress(projectId, runId) {
            return job?.projectId === projectId && job.progress.runId === runId ? job.progress : null;
        },

        cancel(projectId, runId) {
            if (job?.progress.state === 'running' && job.projectId === projectId && job.progress.runId === runId) job.controller.abort();
        },

        close() { job?.controller.abort(); },

        async recordings(location) {
            const data = editorData(await readVersion(location.directory, location.versionId));
            const store = await openAudioStore(location.directory, location.versionId);
            const current = new Set(recordedNarration(data, ai.read(), store.items).ready.map(({ id, language }) => audioKey(id, language)));
            return Object.fromEntries(Object.entries(store.items).map(([key, { duration }]) =>
                [key, { duration, current: current.has(key) }]));
        },

        async audio({ directory, versionId }, id, language) {
            await readVersion(directory, versionId);
            return (await openAudioStore(directory, versionId)).read(id, language);
        },
    };
}

module.exports = { createNarrationGeneration, narrationPlan, recordedNarration };
