const { dialog, ipcMain } = require('electron');
const path = require('node:path');
const { ProjectError } = require('./files.cjs');
const { createProject, openProject } = require('./projects.cjs');
const { cloneProject } = require('./clone-project.cjs');
const { recentProjects, rememberProject, forgetProject } = require('./recents.cjs');
const { readEditor, editProject } = require('./edit-history.cjs');
const { createNarrationGeneration, recordedNarration } = require('./narration-generation.cjs');
const { openAudioStore } = require('./narration-audio-store.cjs');
const { createTrimValidation } = require('./trim-validation.cjs');
const { createTimelineViewStore } = require('./timeline-view.cjs');

function registerProjects(mainWindow, settings, isMainFrame, ai, sourceProperties) {
    let chosenParent;
    let chosenCloneSource;
    let suggestedCloneParent;
    let activeProject;
    let writingProject = false;
    const trim = createTrimValidation(sourceProperties);
    const timelineViews = createTimelineViewStore(settings);
    mainWindow.once('closed', timelineViews.flush);

    function handle(channel, operation) {
        ipcMain.handle(channel, async (event, ...args) => {
            if (!isMainFrame(event)) throw new Error('Invalid project request');
            try {
                return { value: await operation(...args) };
            } catch (error) {
                if (error instanceof ProjectError) return { error: error.code };
                if (error.code === 'EACCES' || error.code === 'EPERM' || error.code === 'EROFS') {
                    return { error: 'directory-permissions' };
                }
                console.warn('Project operation failed:', error.message);
                return { error: 'project-operation-failed' };
            }
        });
    }

    async function pickDirectory(title, defaultPath) {
        const options = { properties: ['openDirectory'], defaultPath };
        if (typeof title === 'string') options.title = title;
        const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, options);
        return canceled ? null : filePaths[0] ?? null;
    }

    function opened(project) {
        activeProject = project;
        return { project, recents: rememberProject(settings, project) };
    }

    function editorProject(projectId) {
        if (!activeProject || activeProject.id !== projectId) throw new ProjectError('invalid-project');
        const version = activeProject.versions.at(-1);
        if (!version) throw new ProjectError('invalid-version');
        return { directory: activeProject.directory, versionId: version.id };
    }

    async function writeProject(operation) {
        if (writingProject) throw new ProjectError('project-operation-failed');
        writingProject = true;
        try {
            return await operation();
        } finally {
            writingProject = false;
        }
    }

    function editorResult(project, result) {
        if (activeProject !== project || result.name === project.name) return result;
        return { ...result, ...opened({ ...project, name: result.name }) };
    }

    async function readCloneSource(directory) {
        const { id, name, versions, directory: selected } = await openProject(directory);
        if (!versions.length) throw new ProjectError('invalid-version');
        return { id, name, versions, directory: selected };
    }

    handle('kk:projects:recent', () => recentProjects(settings));
    handle('kk:projects:forget-recent', (directory, id) => forgetProject(settings, directory, id));
    handle('kk:projects:choose-parent', async (title) => {
        const selected = await pickDirectory(title, chosenParent);
        if (selected) chosenParent = selected;
        return selected;
    });
    handle('kk:projects:create', async (parent, name, firstVersionName) => {
        if (!chosenParent || parent !== chosenParent) throw new ProjectError('choose-parent');
        return opened(await createProject(chosenParent, name, firstVersionName));
    });
    handle('kk:projects:choose-clone-source', async (title) => {
        const directory = await pickDirectory(title, chosenCloneSource?.directory);
        if (!directory) return null;
        chosenCloneSource = await readCloneSource(directory);
        return chosenCloneSource;
    });
    handle('kk:projects:prepare-recent-clone', async (directory, id) => {
        if (!recentProjects(settings).some((entry) => entry.directory === directory && entry.id === id)) {
            throw new ProjectError('invalid-project');
        }
        const source = await readCloneSource(directory);
        if (source.id !== id) throw new ProjectError('clone-source-changed');
        chosenCloneSource = source;
        suggestedCloneParent = path.dirname(source.directory);
        return { source, parent: suggestedCloneParent };
    });
    handle('kk:projects:clone', (request) => writeProject(async () => {
        if (!chosenCloneSource || request?.sourceId !== chosenCloneSource.id) throw new ProjectError('choose-clone-source');
        if (!request.parent || (request.parent !== chosenParent && request.parent !== suggestedCloneParent)) {
            throw new ProjectError('choose-parent');
        }
        return opened(await cloneProject(chosenCloneSource.directory, request.parent, request));
    }));
    handle('kk:projects:pick-and-open', async (title) => {
        const directory = await pickDirectory(title);
        return directory ? opened(await openProject(directory)) : null;
    });
    handle('kk:projects:open-recent', async (directory) => {
        if (!recentProjects(settings).some((entry) => entry.directory === directory)) throw new ProjectError('invalid-project');
        return opened(await openProject(directory));
    });
    handle('kk:projects:read-editor', async (id) => {
        const { directory, versionId } = editorProject(id);
        const project = activeProject;
        return { ...editorResult(project, await readEditor(directory, id, versionId)), timelineView: timelineViews.read(id) };
    });
    ipcMain.on('kk:projects:timeline-view', (event, id, view) => {
        if (isMainFrame(event) && activeProject && activeProject.id === id) timelineViews.save(id, view);
    });
    handle('kk:projects:edit', (id, action, edit) => writeProject(async () => {
        const { directory, versionId } = editorProject(id);
        const project = activeProject;
        const validate = (before, after, applied) => trim.edit(before, after, applied, async () => {
            const durations = new Map();
            if (!ai || !before.events.some(({ type }) => type === 'voiceover')) return durations;
            const store = await openAudioStore(directory, versionId);
            for (const { id, duration } of recordedNarration(before, ai.read(), store.items).ready) {
                durations.set(id, Math.max(durations.get(id) ?? 0, duration));
            }
            return durations;
        });
        return editorResult(project, await editProject(directory, id, versionId, action, edit, validate));
    }));
    if (ai) {
        const narration = createNarrationGeneration(ai, trim.recording);
        mainWindow.once('closed', narration.close);
        handle('kk:projects:narration-plan', (id, target) => narration.plan(editorProject(id), target));
        handle('kk:projects:narration-start', (id, mode, target) => narration.start(editorProject(id), id, mode, target));
        handle('kk:projects:narration-progress', (id, runId) => {
            editorProject(id);
            return narration.progress(id, runId);
        });
        handle('kk:projects:narration-cancel', (id, runId) => {
            editorProject(id);
            narration.cancel(id, runId);
        });
        handle('kk:projects:narration-recordings', (id) => narration.recordings(editorProject(id)));
        handle('kk:projects:narration-audio', (id, eventId, language) => narration.audio(editorProject(id), eventId, language));
    }
    return editorProject;
}

module.exports = { registerProjects };
