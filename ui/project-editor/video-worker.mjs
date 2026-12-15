export function openVideoWorker() {
    const url = URL.createObjectURL(new Blob([__SCREENFLOW_VIDEO_WORKER__], { type: 'text/javascript' }));
    try {
        const worker = new Worker(url);
        return {
            worker,
            close() { worker.terminate(); URL.revokeObjectURL(url); },
        };
    } catch (error) {
        URL.revokeObjectURL(url);
        throw error;
    }
}

export async function detectScenes(url, sceneRange, signal, onProgress) {
    signal.throwIfAborted();
    const { worker, close } = openVideoWorker();
    let abort;
    try {
        return await new Promise((resolve, reject) => {
            abort = () => reject(signal.reason);
            signal.addEventListener('abort', abort, { once: true });
            worker.onmessage = ({ data }) => {
                if (data.unavailable) reject(new Error('Video analysis failed'));
                else if (data.times) resolve(data.times);
                else onProgress(data.stage, data.value);
            };
            worker.onerror = () => reject(new Error('Video worker failed'));
            worker.postMessage({ url, sceneRange });
        });
    } finally {
        signal.removeEventListener('abort', abort);
        close();
    }
}
