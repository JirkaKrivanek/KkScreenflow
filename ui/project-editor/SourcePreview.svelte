<script>
    import { onMount, untrack } from 'svelte';
    import { notify } from '../components/notifications/notifications.mjs';
    import EditorPanel from './EditorPanel.svelte';
    import ToggleSwitch from '../components/ToggleSwitch.svelte';
    import PointHud from './PointHud.svelte';
    import ClickEffects from './ClickEffects.svelte';
    import { clickPulsesAtFrame } from './click-preview.mjs';
    import { fitPicture, previewTarget } from './event-layout.mjs';
    import { formatFrameDuration, formatFrameTime } from './source-time.mjs';
    import { zoomAtFrame, zoomTransform } from './zoom-preview.mjs';
    import { createPreviewAudio, voiceoverCues } from './preview-audio.mjs';
    import { shortcutTitle, shortcutAria } from '../shortcuts.mjs';

    let {
        clip, media, clock, frame, loading, unavailable, indexPending, text, onDuration, onSeek, onPlaybackFrame,
        raster, display, selected, selectedRaster, editing, onGeometry, onPoint, events, clickStyle, clickAppearance, showEffectsPreview, onTogglePreview, scaleControl, projectName,
        shortcuts, platform, recordings, visibleEvents, primaryLanguage, audioSettings, loadAudio, timelineClock, scrubClock = timelineClock, retimeOffset = 0,
        sources,
    } = $props();
    let videos = $state.raw({});
    const video = $derived(videos[media?.url]);
    const mediaChoices = $derived(sources?.length
        ? [...new Map(sources.map((source) => [source.media.url, { media: source.media, name: source.name }])).values()]
        : media ? [{ media, name: clip.name }] : []);
    let canvas;
    let width = $state(0);
    let height = $state(0);
    let picture = $derived(fitPicture(width, height, display));
    let playing = $state(false);
    let playRequested = $state(false);
    let unreadable = $state(false);
    let wheelStep;
    let retimed;
    const outputPosition = $derived(timelineClock?.position(frame, retimeOffset) ?? 0);
    const targetPoint = $derived(previewTarget(selected, playing, unreadable));
    const previewingScale = $derived(selected && scaleControl?.preview != null && !playing);
    let zoomView = $derived(previewingScale
        ? { to: { ...selected, scale: scaleControl.preview } }
        : zoomAtFrame(sources ? events.filter((event) => clock.byFrame(event.frame).clipKey === clip.clipKey) : events,
            timelineClock, frame, retimeOffset));
    let transform = $derived(showEffectsPreview ? zoomTransform(picture, previewingScale ? selectedRaster : raster, zoomView) : null);
    let reduceMotion = $state(false);
    let clicks = $derived((visibleEvents ?? events).filter((event) => event.type === 'click'));
    let clickPulses = $derived(showEffectsPreview && playing
        ? clickPulsesAtFrame(clicks, timelineClock, frame, retimeOffset, clickStyle, clickAppearance, reduceMotion) : []);
    const pulseGroups = $derived.by(() => {
        const local = [];
        const carried = new Map();
        for (const pulse of clickPulses) {
            const event = clicks.find(({ id }) => id === pulse.eventId);
            const origin = sources && clock.byFrame(event.frame);
            if (!origin || origin.clipKey === clip.clipKey || !origin.raster) {
                local.push(pulse);
                continue;
            }
            if (!carried.has(origin.clipKey)) {
                const bounds = fitPicture(width, height, origin.raster);
                const end = timelineClock.picture.byKey.get(origin.clipKey).end;
                const final = timelineClock.picture.fromOutput(end - 1);
                const view = zoomAtFrame(events.filter((item) => clock.byFrame(item.frame).clipKey === origin.clipKey),
                    timelineClock, final.frame, final.retimeOffset);
                carried.set(origin.clipKey, { id: origin.clipKey, bounds, raster: origin.raster,
                    transform: zoomTransform(bounds, origin.raster, view), pulses: [] });
            }
            carried.get(origin.clipKey).pulses.push(pulse);
        }
        return { local, carried: [...carried.values()] };
    });
    const audio = createPreviewAudio((id, language) => loadAudio(id, language));
    const cues = $derived(showEffectsPreview ? voiceoverCues(visibleEvents ?? events, recordings, primaryLanguage, timelineClock) : []);

    function failVideo() {
        unreadable = true;
        pause();
        audio.clear();
        notify(text.previewUnsupported, { type: 'error', duration: 8000 });
    }

    export function pause() {
        if (retimed) {
            cancelAnimationFrame(retimed.callback);
            retimed.element?.pause();
            retimed = null;
            playing = false;
        }
        video?.pause();
        syncAudio();
    }

    onMount(() => {
        const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
        const updateMotion = () => reduceMotion = motionPreference.matches;
        updateMotion();
        motionPreference.addEventListener('change', updateMotion);
        let resizeFrame;
        const observer = new ResizeObserver(() => {
            cancelAnimationFrame(resizeFrame);
            resizeFrame = requestAnimationFrame(() => {
                width = canvas.clientWidth;
                height = canvas.clientHeight;
            });
        });
        observer.observe(canvas);
        canvas.addEventListener('wheel', scrubWheel, { passive: false });
        return () => {
            pause();
            observer.disconnect();
            motionPreference.removeEventListener('change', updateMotion);
            canvas.removeEventListener('wheel', scrubWheel);
            cancelAnimationFrame(resizeFrame);
            audio.clear();
        };
    });

    function metadata() {
        if (!sources) onDuration(video.duration);
        measureVideo();
    }

    function syncAudio() {
        const element = video;
        if (!element) return;
        if (timelineClock?.picture) {
            audio.sync(retimed?.time ?? outputPosition, Boolean(retimed));
            return;
        }
        const running = !element.paused && !element.ended && !element.seeking && element.readyState >= 3;
        audio.sync(element.currentTime, running);
    }

    function measureVideo() {
        if (video?.videoWidth && video.videoHeight) onGeometry({ width: video.videoWidth, height: video.videoHeight });
    }

    function registerVideo(element, url) {
        videos = { ...videos, [url]: element };
        return { destroy() {
            const next = { ...videos };
            if (next[url] === element) delete next[url];
            videos = next;
        } };
    }

    function scrubWheel(event) {
        if (!clock || !media || editing || unreadable || event.ctrlKey || event.metaKey) return;
        const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);
        if (horizontal && !event.shiftKey) return;
        const delta = horizontal ? event.deltaX : event.deltaY;
        if (!delta) return;
        event.preventDefault();
        const direction = Math.sign(delta);
        if (!wheelStep || event.timeStamp - wheelStep.last > 160 || direction !== wheelStep.direction || wheelStep.shift !== event.shiftKey) {
            wheelStep = { direction, shift: event.shiftKey, pixels: 0, target: scrubClock.position(frame, retimeOffset) };
        }
        wheelStep.last = event.timeStamp;
        if (event.deltaMode === 0) {
            wheelStep.pixels += Math.abs(delta);
            if (wheelStep.pixels < 24) return;
            wheelStep.pixels %= 24;
        }
        if (event.shiftKey) {
            wheelStep.target = Math.max(0, Math.min(scrubClock.duration, wheelStep.target + direction));
            const anchor = scrubClock.nearestAnchor(wheelStep.target);
            onSeek(anchor.frame, true, anchor.retimeOffset);
        } else {
            seekStep(direction);
        }
    }

    function seekStep(direction) {
        if (!timelineClock?.picture) {
            onSeek(clock.clampFrame(frame + direction));
            return;
        }
        const anchor = scrubClock.nearestAnchor(scrubClock.position(frame, retimeOffset) + direction / scrubClock.fps);
        onSeek(anchor.frame, true, anchor.retimeOffset);
    }

    function seekVideo() {
        if (!video || !clock || retimed || video.readyState < 1 || !video.paused || video.seeking) return;
        const time = clock.seekTime(frame);
        if (time >= 0 && Math.abs(video.currentTime - time) > 0.00001) video.currentTime = time;
    }

    function seeked() {
        seekVideo();
        syncAudio();
    }

    function stopped() {
        if (retimed) return;
        playing = false;
        syncAudio();
    }

    $effect(() => {
        audio.configure(cues, audioSettings);
        untrack(syncAudio);
    });

    $effect(() => {
        if (!playing || !cues.length) return;
        let callback;
        function synchronize() {
            syncAudio();
            callback = requestAnimationFrame(synchronize);
        }
        synchronize();
        return () => cancelAnimationFrame(callback);
    });

    $effect(() => {
        media?.url;
        if (retimed && !sources) untrack(pause);
        wheelStep = undefined;
        unreadable = Boolean(video?.error);
        if (!retimed) playing = false;
        untrack(measureVideo);
    });

    $effect(() => {
        void frame;
        void clock;
        void playing;
        void video;
        untrack(seekVideo);
    });

    $effect(() => {
        const element = video;
        const timing = clock;
        if (!element || !timing || !playing || timelineClock?.picture) return;
        let callback;
        function presented(_now, metadata) {
            if (element.paused) return;
            onPlaybackFrame(timing.mediaFrame(metadata.mediaTime));
            callback = element.requestVideoFrameCallback(presented);
        }
        callback = element.requestVideoFrameCallback(presented);
        return () => element.cancelVideoFrameCallback(callback);
    });

    function playRetimed() {
        const timing = timelineClock;
        const { fps, picture } = timing;
        const end = timing.duration;
        const from = outputPosition >= (picture.duration - 1) / fps ? 0 : outputPosition;
        const state = { time: from, origin: performance.now(), frame: -1, segment: null, element: null, startingVideo: false };
        retimed = state;
        playing = true;
        function advance(now) {
            if (retimed !== state) return;
            if (timelineClock !== timing) { pause(); return; }
            state.time = Math.min(end, from + (now - state.origin) / 1000);
            const outputFrame = Math.min(picture.duration - 1, Math.floor(state.time * fps + 1e-8));
            if (state.frame !== outputFrame) {
                const anchor = picture.fromOutput(outputFrame);
                const segment = picture.segments.find(({ start, end }) => start <= outputFrame && outputFrame < end);
                const element = sources ? videos[clock.byFrame(anchor.frame).media.url] : video;
                if (!element || element.error) { pause(); return; }
                if (state.element !== element) {
                    state.element?.pause();
                    state.element = element;
                    state.startingVideo = false;
                }
                const playbackRate = segment.speed / 100;
                const sourceTime = clock.seekTime(anchor.frame);
                if (playbackRate < .0625) {
                    if (!element.paused) element.pause();
                    if (Math.abs(element.currentTime - sourceTime) > .00001) element.currentTime = sourceTime;
                } else {
                    if (element.playbackRate !== playbackRate) element.playbackRate = playbackRate;
                    if (segment !== state.segment || Math.abs(element.currentTime - sourceTime) > .18) element.currentTime = sourceTime;
                    if (element.paused && !state.startingVideo) {
                        state.startingVideo = true;
                        void element.play().catch(() => {}).finally(() => {
                            if (state.element === element) state.startingVideo = false;
                        });
                    }
                }
                state.frame = outputFrame;
                state.segment = segment;
                onPlaybackFrame(anchor.frame, anchor.retimeOffset);
            }
            if (state.time >= timing.duration && state.element && !state.element.paused) {
                state.element.pause();
                state.element.currentTime = clock.seekTime(picture.fromOutput(picture.duration - 1).frame);
            }
            audio.sync(state.time, true);
            if (state.time >= end) pause();
            else state.callback = requestAnimationFrame(advance);
        }
        state.callback = requestAnimationFrame(advance);
    }

    export async function togglePlayback() {
        if (!video || !clock || playRequested || unreadable) return;
        if (retimed || !video.paused) {
            pause();
            return;
        }
        if (timelineClock?.picture) { playRetimed(); return; }
        video.playbackRate = 1;
        if (frame === clock.count - 1) {
            onSeek(0);
            video.currentTime = clock.seekTime(0);
        } else if (clock.mediaFrame(video.currentTime) !== frame) {
            video.currentTime = clock.seekTime(frame);
        }
        playRequested = true;
        try {
            await video.play();
        } catch {
            // A new seek or a source change can interrupt a pending play request.
        } finally {
            playRequested = false;
        }
    }
</script>

<EditorPanel title={projectName}>
  {#snippet titleAddon()}
    {#if clip}<span class="clip-pill" title={clip.name}>{clip.name}</span>{/if}
  {/snippet}
  {#snippet actions()}
    <ToggleSwitch label={text.showEffectsPreview} checked={showEffectsPreview} onChange={onTogglePreview} />
  {/snippet}
  <div class="preview-layout">
    <div class="canvas" bind:this={canvas}>
        {#if media}
            {#each mediaChoices as choice (choice.media.url)}
                {@const shown = choice.media.url === media.url && !unreadable}
                <div class="video-viewport" style:left={picture ? `${picture.left}px` : undefined}
                    style:top={picture ? `${picture.top}px` : undefined}
                    style:width={picture ? `${picture.width}px` : undefined}
                    style:height={picture ? `${picture.height}px` : undefined}
                    style:visibility={shown ? undefined : 'hidden'} aria-hidden={!shown}>
                    <!-- svelte-ignore a11y_media_has_caption (A Media Pool source does not supply a separate caption track.) -->
                    <video src={choice.media.url} use:registerVideo={choice.media.url} preload={shown ? 'auto' : 'metadata'}
                        playsinline aria-label={choice.name}
                        style:transform={transform ? `translate(${transform.x}px, ${transform.y}px) scale(${transform.factor})` : undefined}
                        onloadedmetadata={() => { if (shown) metadata(); }} onresize={() => { if (shown) measureVideo(); }} onseeked={seeked}
                        onseeking={syncAudio} onwaiting={syncAudio} onplaying={syncAudio} ontimeupdate={syncAudio}
                        onerror={() => { if (shown) failVideo(); }}
                        onplay={() => playing = true} onpause={stopped}
                        onended={() => { if (!retimed) { stopped(); if (clock) onPlaybackFrame(clock.count - 1); } }}></video>
                    {#if shown && picture && raster && pulseGroups.local.length}
                        <ClickEffects pulses={pulseGroups.local} bounds={picture} {raster} {transform} />
                    {/if}
                </div>
            {/each}
        {/if}
        {#each pulseGroups.carried as group (group.id)}
            {#if group.bounds}
                <div class="video-viewport carried-clicks" style:left={`${group.bounds.left}px`} style:top={`${group.bounds.top}px`}
                    style:width={`${group.bounds.width}px`} style:height={`${group.bounds.height}px`}>
                    <ClickEffects pulses={group.pulses} bounds={group.bounds} raster={group.raster} transform={group.transform} />
                </div>
            {/if}
        {/each}
        {#if picture && selectedRaster && targetPoint}
            {#key selected.id}
                <PointHud eventId={selected.id} {video} bounds={picture} canvasWidth={width} canvasHeight={height} {text}
                    raster={selectedRaster} point={targetPoint} disabled={editing} {transform} {scaleControl}
                    label={selected.type === 'click' ? text.setClickPoint : text.setZoomPoint} {onPoint} />
            {/key}
        {/if}
        {#if !media || unreadable}
            <div class="placeholder">
                {#if clip}<strong>{clip.name}</strong>{/if}
                <span>{unavailable || unreadable ? text.previewUnavailable : loading ? text.previewLoading : text.noClip}</span>
            </div>
        {/if}
    </div>
    <div class="transport">
        <output class="timecode">{timelineClock?.picture ? formatFrameDuration(outputPosition, timelineClock.fps) || '00:00.000'
            : formatFrameTime(clock, frame)}</output>
        <div class="controls">
            <button type="button" class="button secondary" disabled={!clock || outputPosition <= 0}
                aria-label={text.previousFrame} title={text.previousFrame} onclick={() => seekStep(-1)}>◀</button>
            <button type="button" class="button primary play" disabled={!clock || unreadable || playRequested}
                aria-label={playing ? text.pause : text.play} title={shortcutTitle(playing ? text.pause : text.play, 'togglePlayback', platform, shortcuts)}
                aria-keyshortcuts={shortcutAria('togglePlayback', platform, shortcuts)} onclick={togglePlayback}>
                <span aria-hidden="true">{playing ? 'Ⅱ' : '▶'}</span>
            </button>
            <button type="button" class="button secondary" disabled={!clock || (timelineClock?.picture
                ? outputPosition >= (timelineClock.picture.duration - 1) / timelineClock.fps : frame >= clock.count - 1)}
                aria-label={text.nextFrame} title={text.nextFrame} onclick={() => seekStep(1)}>▶</button>
        </div>
        {#if clock}
            <span class="frame-number">{text.frameNumber(frame + 1, clock.count)}</span>
        {/if}
        {#if indexPending || (clock && !clock.indexed)}
            <span class="index-status">{indexPending ? text.indexing : text.approximateFrames}</span>
        {/if}
    </div>
  </div>
</EditorPanel>

<style>
    .clip-pill {
        flex: 0 1 auto;
        min-width: 0;
        max-width: 54%;
        border: 1px solid var(--border);
        border-radius: 999px;
        padding: 3px 7px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--muted);
        background: var(--canvas);
        font-size: 11px;
    }
    .preview-layout { display: grid; grid-template-rows: minmax(0, 1fr) auto; height: 100%; }
    .canvas {
        position: relative;
        display: grid;
        place-items: center;
        min-height: 0;
        border: 1px solid var(--border);
        border-radius: var(--radius-control);
        --checker: conic-gradient(var(--preview-checker-a) 25%, var(--preview-checker-b) 0 50%,
            var(--preview-checker-a) 0 75%, var(--preview-checker-b) 0);
        --checker-size: 24px;
        background: var(--checker) 0 0 / var(--checker-size) var(--checker-size);
        overflow: hidden;
    }
    .video-viewport { position: absolute; inset: 0; overflow: hidden; }
    .carried-clicks { pointer-events: none; }
    video { display: block; width: 100%; height: 100%; object-fit: contain; transform-origin: 0 0; }
    .placeholder { display: grid; gap: 7px; padding: 14px; max-width: 100%; color: var(--muted); text-align: center; overflow-wrap: anywhere; }
    .placeholder strong { color: var(--text); font-size: 15px; }
    .transport { display: grid; grid-template-columns: max-content max-content minmax(0, 1fr); align-items: center; gap: 6px 12px; min-height: 44px; padding-block-start: 7px; font-size: 12px; }
    .timecode, .frame-number { font-variant-numeric: tabular-nums; }
    .timecode { color: var(--text); font-weight: 650; }
    .controls { display: flex; gap: 4px; }
    .controls .button { min-height: 29px; min-width: 31px; padding: 3px 7px; font-size: 11px; }
    .controls .play { min-width: 44px; }
    .frame-number, .index-status { color: var(--muted); }
    .frame-number { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .index-status { grid-column: 1 / -1; }
    @media (max-height: 520px) {
        .transport { min-height: 30px; gap: 4px 8px; padding-block-start: 4px; }
        .controls .button { min-height: 24px; }
    }
</style>
