const fs = require('node:fs/promises');
const path = require('node:path');
const { displayName } = require('../../project-names.cjs');
const { readProjectLanguages } = require('../../project-languages.cjs');
const { ProjectError, isRecord, readManifest, writeManifest } = require('./files.cjs');

const format = 'kk-screenflow/version';
const manifestName = 'version.json';
const reservationsName = '.screenflow-version-ids';

function versionNumber(id) {
    if (typeof id !== 'string' || !/^v[1-9]\d*$/u.test(id)) return 0;
    const number = Number(id.slice(1));
    return Number.isSafeInteger(number) ? number : 0;
}

async function readVersion(projectDirectory, id) {
    if (!versionNumber(id)) throw new ProjectError('invalid-version');
    const directory = path.join(projectDirectory, id);
    const entry = await fs.lstat(directory).catch((error) => {
        if (error.code === 'ENOENT') throw new ProjectError('invalid-version');
        throw error;
    });
    if (!entry.isDirectory()) throw new ProjectError('invalid-version');

    const record = await readManifest(path.join(directory, manifestName), format, 'invalid-version');
    if (record.id !== id || !displayName(record.name) || !isRecord(record.data)) {
        throw new ProjectError('invalid-version');
    }
    return record;
}

async function listVersions(projectDirectory) {
    const entries = (await fs.readdir(projectDirectory)).filter(versionNumber);
    entries.sort((left, right) => versionNumber(left) - versionNumber(right));
    return Promise.all(entries.map(async (id) => {
        const { name, createdAt, clonedFrom } = await readVersion(projectDirectory, id);
        return { id, name, createdAt, clonedFrom };
    }));
}

async function reserveVersion(projectDirectory) {
    const reservations = path.join(projectDirectory, reservationsName);
    await fs.mkdir(reservations, { recursive: true });
    if (!(await fs.lstat(reservations)).isDirectory()) throw new ProjectError('invalid-project');

    const existing = await fs.readdir(projectDirectory);
    const reserved = await fs.readdir(reservations);
    let number = [...existing, ...reserved].reduce((maximum, id) => Math.max(maximum, versionNumber(id)), 0) + 1;

    while (Number.isSafeInteger(number)) {
        const id = `v${number}`;
        try {
            await fs.writeFile(path.join(reservations, id), '', { flag: 'wx' });
            return id;
        } catch (error) {
            if (error.code !== 'EEXIST') throw error;
            number++;
        }
    }

    throw new ProjectError('version-limit');
}

async function saveNewVersion(projectDirectory, name, sourceId, settings) {
    name = displayName(name);
    if (!name) throw new ProjectError('invalid-version-name');
    const original = sourceId === undefined ? null : await readVersion(projectDirectory, sourceId);
    const staged = await fs.mkdtemp(path.join(projectDirectory, '.screenflow-staging-'));
    const pending = path.join(staged, 'version');

    try {
        if (original) {
            await fs.cp(path.join(projectDirectory, sourceId), pending, { recursive: true, verbatimSymlinks: true });
            await fs.unlink(path.join(pending, manifestName));
        } else {
            await fs.mkdir(pending);
        }

        const id = await reserveVersion(projectDirectory);
        const record = {
            ...(original ?? { data: {
                inputs: {}, events: [],
                settings: { ...settings, languages: readProjectLanguages(settings?.languages) },
                texts: {}, translations: {}, assets: {},
            } }),
            format,
            schemaVersion: 1,
            id,
            name,
            createdAt: new Date().toISOString(),
        };
        if (original) record.clonedFrom = sourceId;
        await writeManifest(path.join(pending, manifestName), record);
        await fs.rename(pending, path.join(projectDirectory, id));
        return record;
    } finally {
        await fs.rm(staged, { recursive: true, force: true }).catch((error) => {
            console.warn('Could not remove the temporary version directory:', error.message);
        });
    }
}

function createEmptyVersion(projectDirectory, name, settings) {
    return saveNewVersion(projectDirectory, name, undefined, settings);
}

function cloneVersion(projectDirectory, sourceId, name) {
    return saveNewVersion(projectDirectory, name, sourceId);
}

async function deleteVersion(projectDirectory, id, trashItem = (directory) => require('electron').shell.trashItem(directory)) {
    await readVersion(projectDirectory, id);
    await trashItem(path.join(projectDirectory, id));
}

module.exports = { listVersions, createEmptyVersion, cloneVersion, deleteVersion, readVersion };
