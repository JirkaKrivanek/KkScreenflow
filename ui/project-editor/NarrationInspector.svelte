<script>
    import NarrationFields from './NarrationFields.svelte';
    import ProjectVoiceList from './ProjectVoiceList.svelte';
    import VoiceoverInstructions from './VoiceoverInstructions.svelte';
    import VoiceoverAudioRows from './VoiceoverAudioRows.svelte';
    import projectVoices from '../../src/project-voices.cjs';

    let { event, clock, text, busy, onEdit, voices, availableKeys,
        projectInstructions, appInstructions, instructionText,
        languages, audioSettings, recordings, narrationText, loadAudio, onRegenerate,
    } = $props();
</script>

<div class="form">
    <NarrationFields {event} {clock} {text} {onEdit} />
    {#if event.type === 'voiceover'}
        <VoiceoverAudioRows {event} {languages} {recordings} {audioSettings} text={narrationText} disabled={busy}
            {loadAudio} {onRegenerate} />
        <strong class="name">{text.projectVoices}</strong>
        <ProjectVoiceList {voices} {availableKeys} {text} {busy} selected={event.voice}
            onSelect={(voice) => onEdit({ voice: projectVoices.readVoiceRef(voice) })} />
        <VoiceoverInstructions {event} {projectInstructions} {appInstructions} text={instructionText}
            disabled={busy} {onEdit} />
    {/if}
</div>

<style>
    .form { display: grid; gap: 8px; }
    .name { font-size: 14px; }
</style>
