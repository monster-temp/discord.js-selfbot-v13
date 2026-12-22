'use strict';

const { Buffer } = require('node:buffer');
const { Impit } = require('impit');

function proxyURL(agent) {
  const address = typeof agent === 'string' || agent instanceof URL ? agent : agent?.uri;
  if (!address) return undefined;

  const url = new URL(address);
  const token = agent?.token ?? (agent?.auth ? `Basic ${agent.auth}` : undefined);
  if (token) {
    if (!/^Basic\s+/i.test(token)) throw new TypeError('Impit supports proxy authentication using Basic credentials.');
    const credentials = Buffer.from(token.replace(/^Basic\s+/i, ''), 'base64').toString('utf8');
    const separator = credentials.indexOf(':');
    if (separator === -1) throw new TypeError('Invalid Basic proxy credentials.');
    url.username = credentials.slice(0, separator);
    url.password = credentials.slice(separator + 1);
  }

  return url.toString();
}

function createFetch({ agent, cookieJar, timeout } = {}) {
  const transport = new Impit({ proxyUrl: proxyURL(agent), cookieJar, timeout });
  return transport.fetch.bind(transport);
}

let publicFetch;

function fetch(resource, options) {
  publicFetch ??= createFetch();
  return publicFetch(resource, options);
}

module.exports = { createFetch, fetch, proxyURL };
