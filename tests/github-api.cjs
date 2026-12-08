const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { Socket } = require('node:net');

const exchanges = JSON.parse(readFileSync(0, 'utf8'));
const calls = [];

Socket.prototype.connect = () => {
    calls.push({ unexpectedNetworkConnection: true });
    throw new Error('Network access is disabled in action tests');
};

globalThis.fetch = async (input, options) => {
    const request = new Request(input, options);
    const url = new URL(request.url);
    const call = {
        method: request.method,
        url: `${url.origin}${url.pathname}`,
        authenticated: /^(token|bearer) test-token$/i.test(request.headers.get('authorization')),
    };

    if (url.searchParams.size) {
        call.query = Object.fromEntries(url.searchParams);
    }
    if (url.pathname === '/graphql') {
        const { query, variables } = await request.json();
        call.operation = /\b(pullRequest|rulesets|branchProtectionRules)\s*\(/.exec(query)?.[1];
        call.variables = variables;
    }

    calls.push(call);
    const response = exchanges[calls.length - 1]?.response;
    if (!response) {
        throw new Error(`Unexpected GitHub API request: ${call.method} ${call.url}`);
    }
    return Response.json(response.body, { status: response.status ?? 200 });
};

// Check even requests whose errors the action catches, including unexpected updates.
process.on('exit', () => {
    assert.deepEqual(calls, exchanges.map(({ request }) => ({ ...request, authenticated: true })));
});
