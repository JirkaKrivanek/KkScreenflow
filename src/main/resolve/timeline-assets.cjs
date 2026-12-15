const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const hash = (value) => createHash('sha256').update(value).digest('hex');

function openBuildStore(directory, poolId, projectId, settings) {
    const root = path.join(directory, 'Resolve media');
    const key = `resolve-build-${hash(JSON.stringify([projectId, poolId]))}`;
    async function mkdir() {
        await fs.mkdir(root, { recursive: true });
        if (!(await fs.lstat(root)).isDirectory()) throw new Error('Invalid Resolve media directory');
    }
    async function writeAsset(name, write) {
        await mkdir();
        const target = path.join(root, name);
        const temporary = path.join(root, `.${randomUUID()}.tmp`);
        try {
            try {
                const info = await fs.lstat(target);
                if (!info.isFile()) throw new Error('Invalid Resolve media asset');
            } catch (error) {
                if (error.code !== 'ENOENT') throw error;
                await write(temporary);
                await fs.rename(temporary, target);
            }
        } finally {
            await fs.rm(temporary, { force: true });
        }
        return target;
    }
    return {
        read() {
            const record = settings.read(key);
            return {
                timelines: Array.isArray(record?.timelines) ? record.timelines : [],
                media: Array.isArray(record?.media) ? record.media : [],
            };
        },
        save: (document) => settings.write(key, document),
        async voice(bytes, language) {
            return writeAsset(`${language}-${hash(bytes)}.wav`, (file) => fs.writeFile(file, bytes, { flag: 'wx' }));
        },
        async silence(frames, fps) {
            const samples = Math.ceil(frames * 48000 / fps);
            if (!Number.isSafeInteger(samples) || samples < 1 || samples * 2 > 0xffffffff - 36) throw new Error('Invalid silent audio duration');
            return writeAsset(`silence-${samples}.wav`, async (file) => {
                const header = Buffer.alloc(44);
                header.write('RIFF', 0);
                header.writeUInt32LE(36 + samples * 2, 4);
                header.write('WAVEfmt ', 8);
                header.writeUInt32LE(16, 16);
                header.writeUInt16LE(1, 20);
                header.writeUInt16LE(1, 22);
                header.writeUInt32LE(48000, 24);
                header.writeUInt32LE(96000, 28);
                header.writeUInt16LE(2, 32);
                header.writeUInt16LE(16, 34);
                header.write('data', 36);
                header.writeUInt32LE(samples * 2, 40);
                const output = await fs.open(file, 'wx');
                try {
                    await output.writeFile(header);
                    await output.truncate(44 + samples * 2);
                } finally {
                    await output.close();
                }
            });
        },
    };
}

module.exports = { openBuildStore };
