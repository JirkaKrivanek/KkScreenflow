const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { displayName, projectFolderName } = require('../../project-names.cjs');
const { ProjectError, readManifest, writeManifest } = require('./files.cjs');
const { createEmptyVersion, listVersions } = require('./versions.cjs');

const format = 'kk-screenflow/project';
const manifestName = 'project.json';

async function projectDirectory(directory) {
    if (typeof directory !== 'string' || !path.isAbsolute(directory)) throw new ProjectError('invalid-project');

    try {
        const resolved = await fs.realpath(directory);
        if (!(await fs.stat(resolved)).isDirectory()) throw new ProjectError('invalid-project');
        return resolved;
    } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') throw new ProjectError('missing-directory');
        throw error;
    }
}

async function readProject(directory) {
    const record = await readManifest(path.join(directory, manifestName), format, 'invalid-project');
    if (!displayName(record.name) || typeof record.id !== 'string'
        || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(record.id)) {
        throw new ProjectError('invalid-project');
    }
    return record;
}

async function openProject(directory) {
    directory = await projectDirectory(directory);
    const { editHistory, pendingEdit, ...record } = await readProject(directory);
    return { ...record, directory, versions: await listVersions(directory) };
}

function applyNameEdit(record, expectedName, requestedName) {
    const name = displayName(requestedName);
    if (!name) throw new ProjectError('invalid-project-name');
    if (record.name !== expectedName) throw new ProjectError('project-name-conflict');
    record.name = name;
    return { kind: 'name', expected: expectedName, name };
}

function newProjectRecord(name) {
    return { format, schemaVersion: 1, id: randomUUID(), name: displayName(name), createdAt: new Date().toISOString() };
}

async function createProject(parent, name, firstVersionName) {
    const folderName = projectFolderName(name);
    if (!folderName) throw new ProjectError('invalid-project-name');
    if (!displayName(firstVersionName)) throw new ProjectError('invalid-version-name');

    const directory = path.join(await projectDirectory(parent), folderName);
    try {
        await fs.mkdir(directory);
    } catch (error) {
        if (error.code === 'EEXIST') throw new ProjectError('directory-exists');
        throw error;
    }

    const record = newProjectRecord(name);
    try {
        await createEmptyVersion(directory, firstVersionName);
        await writeManifest(path.join(directory, manifestName), record);
    } catch (error) {
        // The folder belongs to this attempt. Move it out of the intended name without discarding its contents.
        try {
            await fs.rename(directory, path.join(path.dirname(directory), `.screenflow-incomplete-${record.id}`));
        } catch (cleanupError) {
            console.warn('Could not move the incomplete project:', cleanupError.message);
        }
        throw error;
    }
    return openProject(directory);
}

module.exports = { manifestName, projectDirectory, newProjectRecord, readProject, createProject, openProject, applyNameEdit };
