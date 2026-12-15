const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

class ProjectError extends Error {
    constructor(code) {
        super(code);
        this.code = code;
    }
}

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function readManifest(file, format, invalidCode) {
    try {
        if (!(await fs.lstat(file)).isFile()) throw new ProjectError(invalidCode);
        const document = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/u, ''));
        if (!isRecord(document) || document.format !== format) throw new ProjectError(invalidCode);
        if (document.schemaVersion !== 1) throw new ProjectError('unsupported-format');
        return document;
    } catch (error) {
        if (error instanceof SyntaxError || error.code === 'ENOENT' || error.code === 'ENOTDIR') {
            throw new ProjectError(invalidCode);
        }
        throw error;
    }
}

function writeManifest(file, document) {
    return fs.writeFile(file, `${JSON.stringify(document, null, 2)}\n`, { flag: 'wx' });
}

async function replaceManifest(file, document) {
    const temporary = path.join(path.dirname(file), `.${path.basename(file)}-${randomUUID()}.tmp`);
    try {
        await writeManifest(temporary, document);
        await fs.rename(temporary, file);
    } finally {
        await fs.rm(temporary, { force: true });
    }
}

module.exports = { ProjectError, isRecord, readManifest, writeManifest, replaceManifest };
