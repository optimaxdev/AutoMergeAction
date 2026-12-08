const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');
const { test } = require('node:test');

const owner = 'example';
const repo = 'action';
const base = 'release';
const api = 'https://api.github.com';
const pulls = `${api}/repos/${owner}/${repo}/pulls`;

function runAction(exchanges, { debug = false } = {}) {
    const result = spawnSync(process.execPath, [
        '--require', join(__dirname, 'github-api.cjs'),
        join(__dirname, '../.test-build/index.js'),
    ], {
        input: JSON.stringify(exchanges),
        encoding: 'utf8',
        timeout: 10_000,
        env: {
            GITHUB_REPOSITORY: `${owner}/${repo}`,
            INPUT_TOKEN: 'test-token',
            INPUT_HEAD: base,
            INPUT_ISDEBUG: debug ? 'true' : '',
        },
    });

    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr + result.stdout);
}

const autoMerge = number => ({ number, auto_merge: { merge_method: 'squash' } });
const checkRun = (name, conclusion = 'SUCCESS') => ({ name, conclusion });

function list(...prs) {
    return {
        request: { method: 'GET', url: pulls, query: { base, sort: 'long-running', direction: 'desc' } },
        response: { body: prs },
    };
}

function graphql(operation, repository, variables = {}) {
    return {
        request: { method: 'POST', url: `${api}/graphql`, operation, variables: { owner, repo, ...variables } },
        response: { body: { data: { repository } } },
    };
}

function details(number, { reviewDecision = 'APPROVED', checks = [checkRun('build')] } = {}) {
    return graphql('pullRequest', {
        pullRequest: {
            number,
            baseRefName: base,
            reviewDecision,
            commits: {
                nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: checks } } } }],
            },
        },
    }, { num: number });
}

function rulesets(...contexts) {
    const rules = contexts.length ? [{
        type: 'required_status_checks',
        requiredStatusChecks: contexts.map(context => ({ context })),
    }] : [];
    return graphql('rulesets', { rulesets: { nodes: [{ rules: { nodes: rules } }] } });
}

function branchProtection(...contexts) {
    const nodes = contexts.length ? [{ requiredStatusCheckContexts: contexts }] : [];
    return graphql('branchProtectionRules', { branchProtectionRules: { nodes } });
}

function update(number, status = 202) {
    return {
        request: { method: 'PUT', url: `${pulls}/${number}/update-branch` },
        response: {
            status,
            body: { message: status === 202 ? 'Updating pull request branch.' : 'Update branch failed' },
        },
    };
}

test('updates only the first eligible PR and ignores failed optional checks', () => {
    runAction([
        list({ number: 1, auto_merge: null }, autoMerge(2), autoMerge(3)),
        details(2, { checks: [checkRun('build'), checkRun('lint'), checkRun('preview', 'FAILURE')] }),
        rulesets('build', 'lint'),
        update(2),
    ]);
});

test('does not fetch details or update when no PR has auto-merge enabled', () => {
    runAction([list({ number: 1, auto_merge: null })]);
});

for (const [reason, pr] of [
    ['changes were requested', { reviewDecision: 'CHANGES_REQUESTED' }],
    ['review is required', { reviewDecision: 'REVIEW_REQUIRED' }],
    ['a required check failed', { checks: [checkRun('build'), checkRun('lint', 'FAILURE')] }],
    ['a required check is missing', { checks: [checkRun('build')] }],
]) {
    test(`tries the next PR when ${reason}`, () => {
        runAction([
            list(autoMerge(1), autoMerge(2)),
            details(1, { checks: [checkRun('build'), checkRun('lint')], ...pr }),
            rulesets('build', 'lint'),
            details(2),
            rulesets('build'),
            update(2),
        ]);
    });
}

test('falls back to required branch protection checks when the rulesets query fails', () => {
    runAction([
        list(autoMerge(1)),
        details(1, { checks: [checkRun('build', 'FAILURE')] }),
        {
            ...rulesets(),
            response: { body: { errors: [{ message: 'Rulesets unavailable' }] } },
        },
        branchProtection('build'),
    ]);
});

test('allows an update when legacy branch protection checks pass', () => {
    runAction([
        list(autoMerge(1)),
        details(1),
        rulesets(),
        branchProtection('build'),
        update(1),
    ]);
});

test('allows an update when neither rulesets nor branch protection requires checks', () => {
    runAction([
        list(autoMerge(1)),
        details(1, { checks: [checkRun('preview', 'FAILURE')] }),
        rulesets(),
        branchProtection(),
        update(1),
    ]);
});

test('checks eligibility but does not update in debug mode', () => {
    runAction([list(autoMerge(1)), details(1), rulesets('build')], { debug: true });
});

test('tries the next PR when GitHub rejects an update', () => {
    runAction([
        list(autoMerge(1), autoMerge(2)),
        details(1),
        rulesets('build'),
        update(1, 422),
        details(2),
        rulesets('build'),
        update(2),
    ]);
});
