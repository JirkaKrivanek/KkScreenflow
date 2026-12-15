const preloadSeconds = 4;
const maxUpcoming = 3;
const maxReads = 4;
const driftTolerance = 0.12;

export function voiceoverCues(events, recordings, language, clock) {
    if (!clock || !language) return [];
    return events.flatMap((event) => {
        const { id, type, frame } = event;
        if (type !== 'voiceover' || frame >= clock.count) return [];
        const recording = recordings[`${id}/${language}`];
        if (recording?.current === false || !(recording?.duration > 0)) return [];
        const start = clock.picture ? clock.eventPosition(event) : clock.mediaTime(frame);
        return [{ id, language, start, end: start + recording.duration }];
    }).sort((left, right) => left.start - right.start);
}

export function createPreviewAudio(loadAudio) {
    const entries = new Map();
    let cues = [];
    let settings;
    let pendingReads = 0;

    function pause(entry) {
        if (!entry.started) return;
        entry.started = null;
        entry.player.pause();
    }

    function release(entry) {
        entries.delete(entry.cue.id);
        pause(entry);
        if (entry.player) {
            entry.player.removeAttribute('src');
            entry.player.load();
            URL.revokeObjectURL(entry.url);
        }
    }

    async function prepare(cue) {
        const entry = { cue };
        entries.set(cue.id, entry);
        pendingReads += 1;
        try {
            const result = await loadAudio(cue.id, cue.language);
            if (entries.get(cue.id) !== entry || !result?.value?.bytes) return;
            const { bytes, contentType } = result.value;
            const player = new Audio();
            entry.player = player;
            player.preload = 'auto';
            player.volume = settings?.outputVolume ?? 1;
            entry.url = URL.createObjectURL(new Blob([bytes], { type: contentType }));
            player.src = entry.url;
            if (settings?.outputDeviceId && settings.outputDeviceId !== 'default' && player.setSinkId) {
                await player.setSinkId(settings.outputDeviceId).catch(() => {});
            }
            entry.ready = true;
        } catch {
            entry.failed = true;
        } finally {
            pendingReads -= 1;
        }
    }

    function follow(entry, time, playing) {
        if (!playing || time < entry.cue.start) {
            pause(entry);
            return;
        }
        const { player } = entry;
        if (!entry.ready || entry.failed || player.error || player.readyState < 2 || player.seeking) return;
        const elapsed = time - entry.cue.start;
        if (elapsed >= player.duration) return;
        if (!entry.started) {
            if (Math.abs(player.currentTime - elapsed) > 0.02) player.currentTime = elapsed;
            const playback = {};
            entry.started = playback;
            void player.play().catch(() => {
                if (entry.started === playback) entry.failed = true;
            });
        } else if (Math.abs(player.currentTime - elapsed) > driftTolerance) {
            player.currentTime = elapsed;
        }
    }

    function clear() {
        for (const entry of entries.values()) release(entry);
    }

    return {
        configure(nextCues, audioSettings) {
            clear();
            cues = nextCues;
            settings = audioSettings;
        },

        sync(time, playing) {
            if (!cues.length) return;
            const nearby = new Set();
            let upcoming = 0;
            for (const cue of cues) {
                if (cue.start > time + preloadSeconds) break;
                if (cue.end <= time || (cue.start > time && upcoming++ >= maxUpcoming)) continue;
                nearby.add(cue.id);
                const entry = entries.get(cue.id);
                if (entry) follow(entry, time, playing);
                else if (pendingReads < maxReads) void prepare(cue);
            }
            for (const entry of entries.values()) {
                if (!nearby.has(entry.cue.id)) release(entry);
            }
        },

        clear,
    };
}
