<script>
    import EventNumber from './EventNumber.svelte';

    let { point, raster, onEdit } = $props();
</script>

<div class="coordinates">
    <EventNumber label="X" min={0} max={raster?.width - 1} value={point.x} disabled={!raster}
        onChange={(x) => onEdit({ x })} />
    <EventNumber label="Y" min={0} max={raster?.height - 1} value={point.y} disabled={!raster}
        onChange={(y) => onEdit({ y })} />
</div>

<style>
    .coordinates { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px; }
</style>
