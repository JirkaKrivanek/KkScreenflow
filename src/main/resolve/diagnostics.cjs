const { ResolveError } = require('./bridge.cjs');

async function confirmResolve(operation, call, code = 'timeline-create-failed') {
    let value;
    try {
        value = await call();
    } catch (error) {
        throw new ResolveError(code, [operation, error.message ?? String(error)]);
    }
    if (!value) throw new ResolveError(code, [`${operation} → ${String(value)}`]);
    return value;
}

function timelineFailure(error, context) {
    if (error instanceof ResolveError) {
        return new ResolveError(error.code, [context, ...error.details]);
    }
    return new ResolveError('timeline-create-failed', [context, error.message ?? String(error)]);
}

module.exports = { confirmResolve, timelineFailure };
