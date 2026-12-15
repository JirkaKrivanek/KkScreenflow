export function createRecordingPlayer(loadAudio, settings, onActive, onError, onProgress) {
    let active;
    let player;
    let url;
    let revision = 0;
    let animation;

    function stop() {
        revision += 1;
        if (animation !== undefined) cancelAnimationFrame(animation);
        animation = undefined;
        onProgress?.(0);
        active = undefined;
        onActive(null);
        if (player) {
            player.onended = null;
            player.onerror = null;
            player.pause();
            player.removeAttribute('src');
            player.load();
            player = null;
        }
        if (url) URL.revokeObjectURL(url);
        url = null;
    }

    function failed(request) {
        if (request !== revision) return;
        stop();
        onError();
    }

    async function toggle(id, language) {
        const key = `${id}/${language}`;
        const wasActive = active === key;
        stop();
        if (wasActive) return;
        const request = revision;
        active = key;
        onActive(key);
        try {
            const result = await loadAudio(id, language);
            if (request !== revision) return;
            if (!result.value) throw Error();
            url = URL.createObjectURL(new Blob([result.value.bytes], { type: result.value.contentType }));
            const audio = new Audio(url);
            const { outputVolume, outputDeviceId } = settings() ?? {};
            player = audio;
            audio.volume = outputVolume ?? 1;
            if (outputDeviceId && outputDeviceId !== 'default' && audio.setSinkId) await audio.setSinkId(outputDeviceId).catch(() => {});
            if (request !== revision) return;
            audio.onended = stop;
            audio.onerror = () => failed(request);
            await audio.play();
            function update() {
                if (request !== revision) return;
                if (audio.duration > 0) onProgress(audio.currentTime / audio.duration);
                animation = requestAnimationFrame(update);
            }
            if (onProgress) update();
        } catch {
            failed(request);
        }
    }

    return { stop, toggle };
}
