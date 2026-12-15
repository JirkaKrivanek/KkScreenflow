const { randomUUID } = require('node:crypto');
const { createReadStream } = require('node:fs');
const { realpath, stat } = require('node:fs/promises');
const path = require('node:path');
const { Readable } = require('node:stream');
const { ResolveError } = require('./bridge.cjs');

const scheme = 'screenflow-media';
const types = {
    '.mov': 'video/quicktime', '.mp4': 'video/mp4', '.m4v': 'video/mp4',
    '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.ogg': 'video/ogg',
};

function byteRange(header, size) {
    if (!header) return { start: 0, end: size - 1, partial: false };
    const match = /^bytes=(\d*)-(\d*)$/iu.exec(header);
    if (!match || (!match[1] && !match[2])) return null;
    const suffix = !match[1];
    const start = suffix ? Math.max(0, size - Number(match[2])) : Number(match[1]);
    const end = suffix || !match[2] ? size - 1 : Math.min(size - 1, Number(match[2]));
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || start > end) return null;
    return { start, end, partial: true };
}

function createPreviewMedia() {
    const sources = new Map();
    return {
        async open(properties) {
            const input = properties['File Path'];
            if (!path.isAbsolute(input)) throw new ResolveError('preview-file-unavailable');
            let filename;
            let info;
            try {
                filename = await realpath(input);
                info = await stat(filename);
            } catch {
                throw new ResolveError('preview-file-unavailable');
            }
            if (!info.isFile() || !info.size) throw new ResolveError('preview-file-unavailable');
            const token = randomUUID();
            sources.set(token, { filename, size: info.size, type: types[path.extname(input).toLowerCase()] ?? 'application/octet-stream' });
            return { token, url: `${scheme}://clip/${token}`, fps: Number(properties.FPS), frames: Number(properties.Frames) };
        },
        async index(token) {
            const source = sources.get(token);
            if (!source) return null;
            try {
                const { readFrameIndex } = require('../../frame-index.cjs');
                return await readFrameIndex(source.filename);
            } catch {
                return null;
            }
        },
        close(token) {
            sources.delete(token);
        },
        serve(request) {
            const url = new URL(request.url);
            const source = url.host === 'clip' && !url.search && sources.get(url.pathname.slice(1));
            if (!source) return new Response(null, { status: 404 });
            if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
            const range = byteRange(request.headers.get('range'), source.size);
            const headers = {
                'Accept-Ranges': 'bytes', 'Content-Type': source.type, 'Cache-Control': 'no-store',
                'Access-Control-Allow-Origin': 'null', 'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Range',
            };
            if (!range) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${source.size}` } });
            const { start, end, partial } = range;
            headers['Content-Length'] = String(end - start + 1);
            if (partial) headers['Content-Range'] = `bytes ${start}-${end}/${source.size}`;
            const body = request.method === 'HEAD'
                ? null
                : Readable.toWeb(createReadStream(source.filename, { start, end, signal: request.signal }));
            return new Response(body, { status: partial ? 206 : 200, headers });
        },
    };
}

module.exports = { createPreviewMedia, scheme };
