<script>
    import { onMount } from 'svelte';
    import { locales } from '../../locales/index.mjs';
    import { minuteTime } from '../../minute-time.mjs';

    let { value, label, language = 'en' } = $props();
    let elapsed = $state(0);
    const progress = $derived(Math.min(100, Math.max(0, value)));
    const percent = $derived(new Intl.NumberFormat(language, { style: 'percent' }).format(progress / 100));

    onMount(() => {
        const start = performance.now();
        const timer = setInterval(() => elapsed = (performance.now() - start) / 1000, 1000);
        return () => clearInterval(timer);
    });
</script>

<div class="progress-track">
    <span class="percent" aria-hidden="true">{percent}</span>
    <progress max="100" value={progress} aria-label={label} aria-valuetext={percent}></progress>
    <span role="timer" aria-label={locales[language].elapsedTime}>{minuteTime(elapsed)}</span>
</div>

<style>
    .progress-track {
        display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 12px; align-items: center;
        min-height: 28px; color: var(--text); font-size: 13px; font-weight: 600; font-variant-numeric: tabular-nums;
    }
    .percent { min-width: 5ch; text-align: end; }
    progress { appearance: none; width: 100%; height: 14px; overflow: hidden; border: 0; border-radius: 7px; background: var(--icon-surface); }
    progress::-webkit-progress-bar { background: var(--icon-surface); }
    progress::-webkit-progress-value { border-radius: 7px; background: var(--accent); }
    progress::-moz-progress-bar { border-radius: 7px; background: var(--accent); }
</style>
