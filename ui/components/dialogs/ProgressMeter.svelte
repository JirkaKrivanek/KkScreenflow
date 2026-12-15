<script>
    let { value, label, language = 'en' } = $props();
    const progress = $derived(Math.min(100, Math.max(0, value)));
    const percent = $derived(new Intl.NumberFormat(language, { style: 'percent' }).format(progress / 100));
</script>

<div class="progress-track">
    <progress max="100" value={progress} aria-label={label} aria-valuetext={percent}></progress>
    <span class="percent" aria-hidden="true">{percent}</span>
</div>

<style>
    .progress-track { position: relative; display: grid; align-items: center; min-height: 28px; }
    progress { appearance: none; width: 100%; height: 14px; overflow: hidden; border: 0; border-radius: 7px; background: var(--icon-surface); }
    progress::-webkit-progress-bar { background: var(--icon-surface); }
    progress::-webkit-progress-value { border-radius: 7px; background: var(--accent); }
    progress::-moz-progress-bar { border-radius: 7px; background: var(--accent); }
    .percent {
        position: absolute; justify-self: center; min-width: 46px; padding: 2px 6px;
        border: 1px solid var(--border-strong); border-radius: 6px;
        background: color-mix(in srgb, var(--surface) 88%, transparent);
        color: var(--text); font-size: 13px; font-weight: 680; font-variant-numeric: tabular-nums; text-align: center;
        pointer-events: none;
    }
</style>
