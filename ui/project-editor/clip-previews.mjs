export function createClipPreviews(onUpdate, onError) {
    const entries = new Map();
    let active = true;
    const update = () => {
        if (active) onUpdate(new Map([...entries].filter(([, entry]) => entry.media && entry.ready)),
            [...entries.values()].some((entry) => !entry.ready));
    };

    function close(entry) {
        if (entry.closed) return;
        entry.closed = true;
        if (entry.media) entry.backend.closePreview(entry.media.token);
    }

    async function open(clip, entry) {
        const { backend } = entry;
        try {
            const result = await backend.openPreview(clip.poolId, clip.id);
            if (entry.closed) {
                if (result.value?.token) backend.closePreview(result.value.token);
                return;
            }
            if (result.error) {
                onError(result.error);
                return;
            }
            entry.media = result.value;
            const index = await backend.indexPreview(entry.media.token);
            entry.index = index.value ?? null;
        } catch {
            if (!entry.closed && !entry.media) onError('preview-file-unavailable');
        } finally {
            entry.ready = true;
            update();
        }
    }

    return {
        load(clips, backend) {
            for (const [id, entry] of entries) {
                if (backend !== entry.backend || !clips.some((clip) => clip.id === id && clip.poolId === entry.poolId)) {
                    close(entry);
                    entries.delete(id);
                }
            }
            for (const clip of clips) {
                if (entries.has(clip.id)) continue;
                const entry = { backend, poolId: clip.poolId };
                entries.set(clip.id, entry);
                void open(clip, entry);
            }
            update();
        },
        close() {
            active = false;
            for (const entry of entries.values()) close(entry);
            entries.clear();
        },
    };
}
