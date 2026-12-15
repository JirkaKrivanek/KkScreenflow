const fs = require('node:fs/promises');
const path = require('node:path');
const { projectFolderName } = require('../../project-names.cjs');
const { ProjectError, isRecord, writeManifest } = require('./files.cjs');
const { manifestName, projectDirectory, newProjectRecord, openProject } = require('./projects.cjs');
const { createEmptyVersion, readVersion } = require('./versions.cjs');

async function ensureUnused(directory) {
    try {
        await fs.lstat(directory);
    } catch (error) {
        if (error.code === 'ENOENT') return;
        throw error;
    }
    throw new ProjectError('directory-exists');
}

function includeProjectAsset(root, entry) {
    const parts = path.relative(root, entry).split(path.sep);
    const [first, second] = parts;
    if (first === manifestName || first.startsWith('.project.json-')
        || first.startsWith('.screenflow-staging-') || first.startsWith('.screenflow-incomplete-')) return false;
    return parts.length !== 2 || !/^v[1-9]\d*$/u.test(first) || !second.startsWith('.version.json-');
}

async function promoteProject(staged, destination, id) {
    try {
        await fs.mkdir(destination);
    } catch (error) {
        if (error.code === 'EEXIST') throw new ProjectError('directory-exists');
        throw error;
    }

    try {
        for (const entry of await fs.readdir(staged)) {
            if (entry !== manifestName) await fs.rename(path.join(staged, entry), path.join(destination, entry));
        }
        // A project is only openable after its manifest is in place.
        await fs.rename(path.join(staged, manifestName), path.join(destination, manifestName));
    } catch (error) {
        try {
            await fs.rename(destination, path.join(path.dirname(destination), `.screenflow-incomplete-${id}`));
        } catch (cleanupError) {
            console.warn('Could not move the incomplete project clone:', cleanupError.message);
        }
        throw error;
    }
}

async function cloneProject(sourceDirectory, parent, { sourceId, name, mode, versionId, firstVersionName }) {
    if (mode !== 'full' && mode !== 'template') throw new ProjectError('choose-clone-mode');
    const folderName = projectFolderName(name);
    if (!folderName) throw new ProjectError('invalid-project-name');
    const source = await openProject(sourceDirectory);
    if (source.id !== sourceId) throw new ProjectError('clone-source-changed');
    if (!source.versions.length) throw new ProjectError('invalid-version');
    const root = await projectDirectory(parent);
    const relative = path.relative(source.directory, root);
    if (!relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`))) {
        throw new ProjectError('clone-inside-source');
    }
    const destination = path.join(root, folderName);
    await ensureUnused(destination);

    const record = newProjectRecord(name);
    const workspace = await fs.mkdtemp(path.join(root, '.screenflow-staging-'));
    const staged = path.join(workspace, 'project');
    try {
        if (mode === 'full') {
            await fs.cp(source.directory, staged, {
                recursive: true,
                verbatimSymlinks: true,
                filter: (entry) => includeProjectAsset(source.directory, entry),
            });
        } else {
            const { data } = await readVersion(source.directory, versionId);
            await fs.mkdir(staged);
            await createEmptyVersion(staged, firstVersionName, isRecord(data.settings) ? data.settings : undefined);
        }
        await writeManifest(path.join(staged, manifestName), record);
        const checked = await openProject(staged);
        await promoteProject(staged, destination, record.id);
        return { ...checked, directory: destination };
    } finally {
        await fs.rm(workspace, { recursive: true, force: true }).catch((error) => {
            console.warn('Could not remove the temporary project clone:', error.message);
        });
    }
}

module.exports = { cloneProject };
