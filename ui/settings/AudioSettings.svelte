<script>
    import { onDestroy } from 'svelte';
    import { notify } from '../components/notifications/notifications.mjs';
    import ToggleSwitch from '../components/ToggleSwitch.svelte';
    import { createElectronAudioUnit } from '../audio/electron-audio-unit.mjs';
    import { meterFloor, pcmLevel, speakerTestSignal } from '../audio/audio-test-signal.mjs';
    import audioConfig from '../../src/audio-config.cjs';

    let { value, devices, text, onChange, onDiscoverDevices } = $props();
    const { audioSettingLimits } = audioConfig;
    const { minGainDb, maxGainDb } = audioSettingLimits;
    const unit = createElectronAudioUnit();
    let capture = $state.raw(null);
    let playing = $state(false);
    let level = $state(meterFloor);
    let disposed = false;

    $effect(() => { unit.configure(value); });
    onDestroy(() => {
        disposed = true;
        capture = null;
        void unit.close().catch(() => {});
    });

    function options(kind, selected) {
        const available = devices.filter((device) => device.kind === kind);
        if (selected !== 'default' && !available.some(({ deviceId }) => deviceId === selected)) {
            available.push({ deviceId: selected, label: text.selectedDevice });
        }
        return available;
    }

    function set(field, next) {
        onChange({ ...value, [field]: next });
        if (capture && (field === 'inputDeviceId' || field === 'echoCancellation')) {
            void refreshInput();
        }
    }

    async function stopInput() {
        capture = null;
        level = meterFloor;
        await unit.stopCapture().catch(() => {});
    }

    async function refreshInput() {
        await stopInput();
        if (!disposed && !capture) void startInput();
    }

    async function startInput(settings = value) {
        unit.configure(settings);
        const token = {};
        capture = token;
        try {
            const { stream } = await unit.startCapture();
            if (capture !== token) return;
            onDiscoverDevices?.();
            let lastPaint = 0;
            let shown = meterFloor;
            for await (const chunk of stream) {
                if (capture !== token) break;
                shown = Math.max(pcmLevel(chunk), shown - 2);
                const now = performance.now();
                if (now - lastPaint >= 80) {
                    level = Math.round(shown);
                    lastPaint = now;
                }
            }
        } catch {
            if (capture === token) notify(text.testMicrophoneFailed, { type: 'error', duration: 8000 });
        } finally {
            if (capture === token) await stopInput();
        }
    }

    async function playTest() {
        if (playing) return;
        playing = true;
        try {
            unit.configure(value);
            const { deviceId } = await unit.startPlayback();
            if (deviceId !== value.outputDeviceId) notify(text.testSystemOutput, { type: 'warning' });
            await unit.writePlayback(speakerTestSignal(unit.format.sampleRate));
            await unit.drainPlayback();
        } catch {
            if (!disposed) notify(text.testOutputFailed, { type: 'error', duration: 8000 });
        } finally {
            await unit.stopPlayback().catch(() => {});
            playing = false;
        }
    }
</script>

<div class="device-fields">
    <label>
        <span>{text.microphone}</span>
        <select value={value.inputDeviceId} onchange={(event) => set('inputDeviceId', event.currentTarget.value)}>
            <option value="default">{text.systemDevice}</option>
            {#each options('audioinput', value.inputDeviceId) as device, index (device.deviceId)}
                <option value={device.deviceId}>{device.label || text.microphoneOption(index + 1)}</option>
            {/each}
        </select>
    </label>
    <label>
        <span>{text.speaker}</span>
        <select value={value.outputDeviceId} onchange={(event) => set('outputDeviceId', event.currentTarget.value)}>
            <option value="default">{text.systemDevice}</option>
            {#each options('audiooutput', value.outputDeviceId) as device, index (device.deviceId)}
                <option value={device.deviceId}>{device.label || text.speakerOption(index + 1)}</option>
            {/each}
        </select>
    </label>
</div>
<label class="meter">
    <span>{text.inputGain}</span>
    <output>{value.inputGainDb > 0 ? '+' : ''}{value.inputGainDb} dB</output>
    <input type="range" min={minGainDb} max={maxGainDb} step="1" value={value.inputGainDb}
        oninput={(event) => set('inputGainDb', event.currentTarget.valueAsNumber)} />
</label>
<div class="sound-test">
    <div class="level-header">
        <span>{text.microphoneLevel}</span>
        <output>{capture ? (level === meterFloor ? `≤ ${meterFloor} dBFS` : `${level} dBFS`) : '—'}</output>
    </div>
    <meter min={meterFloor} max="0" value={level} aria-label={text.microphoneLevel}></meter>
    <button class="button secondary" type="button" aria-pressed={Boolean(capture)}
        onclick={() => capture ? stopInput() : startInput()}>{capture ? text.stopMicrophoneTest : text.testMicrophone}</button>
</div>
<label class="meter">
    <span>{text.outputVolume}</span>
    <output>{Math.round(value.outputVolume * 100)} %</output>
    <input type="range" min="0" max="100" step="1" value={Math.round(value.outputVolume * 100)}
        oninput={(event) => set('outputVolume', event.currentTarget.valueAsNumber / 100)} />
</label>
<div class="sound-test">
    <button class="button secondary" type="button" disabled={playing} onclick={playTest}>
        {playing ? text.testingOutput : text.testOutput}
    </button>
</div>
<ToggleSwitch label={text.echoCancellation} checked={value.echoCancellation} onChange={(checked) => set('echoCancellation', checked)} />

<style>
    .device-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 190px), 1fr)); gap: 14px; }
    label { display: grid; gap: 5px; font-size: 13px; font-weight: 600; }
    select {
        width: 100%;
        min-height: 36px;
        padding: 6px 9px;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-control);
        background: var(--canvas);
        color: var(--text);
        font: inherit;
        font-weight: 450;
    }

    .meter { grid-template-columns: 1fr auto; margin-block: 16px; }
    .meter output { color: var(--muted); font-variant-numeric: tabular-nums; }
    .meter input { grid-column: 1 / -1; width: 100%; margin: 0; accent-color: var(--accent); }
    .sound-test { display: grid; justify-items: start; gap: 7px; margin-block: 12px 16px; }
    .level-header { display: flex; justify-content: space-between; gap: 12px; width: 100%; font-size: 13px; }
    .level-header output { color: var(--muted); font-variant-numeric: tabular-nums; }
    meter { width: 100%; height: 14px; }
    meter::-webkit-meter-bar { border: 1px solid var(--border-strong); background: var(--canvas); }
    meter::-webkit-meter-optimum-value { background: var(--accent-text); }
</style>
