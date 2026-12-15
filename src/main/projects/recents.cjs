const path = require('node:path');

const key = 'recent-projects';
const limit = 12;

function recentProjects(settings) {
    const stored = settings.read(key);
    if (!Array.isArray(stored)) return [];

    return stored.filter((entry) => typeof entry?.name === 'string' && typeof entry.directory === 'string'
        && path.isAbsolute(entry.directory) && typeof entry.id === 'string').slice(0, limit);
}

function rememberProject(settings, project) {
    const current = recentProjects(settings);
    const previous = current.filter(({ id, directory }) => id !== project.id && directory !== project.directory);
    const entry = { id: project.id, directory: project.directory, name: project.name, openedAt: new Date().toISOString() };
    const updated = [entry, ...previous].slice(0, limit);
    try {
        settings.write(key, updated);
    } catch (error) {
        console.warn('Could not save recent projects:', error.message);
        return current;
    }
    return updated;
}

function forgetProject(settings, directory, projectId) {
    const current = recentProjects(settings);
    const updated = current.filter(({ id, directory: stored }) => stored !== directory || id !== projectId);
    if (updated.length !== current.length) settings.write(key, updated);
    return updated;
}

module.exports = { recentProjects, rememberProject, forgetProject };
