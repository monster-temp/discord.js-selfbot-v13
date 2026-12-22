'use strict';

const assert = require('node:assert/strict');
const { Buffer } = require('node:buffer');
const { test } = require('node:test');
const { Client } = require('../src');
const WebSocketShard = require('../src/client/websocket/WebSocketShard');
const { Error: DiscordError } = require('../src/errors');
const APIRequest = require('../src/rest/APIRequest');
const { BrowserVersion, Events, ShardEvents, Status, UserAgent } = require('../src/util/Constants');

function createClient(t, options = {}) {
  const client = new Client({ restSweepInterval: 0, ...options });
  t.after(() => client.destroy());
  return client;
}

async function requestHeaders(client) {
  client.rest.fetch = async (url, options) => options.headers;
  const request = new APIRequest(client.rest, 'get', '/gateway', { auth: false, route: '/gateway' });
  return request.make();
}

test('default HTTP and gateway identification use the same client information', async t => {
  const client = createClient(t);
  const headers = await requestHeaders(client);
  const properties = JSON.parse(Buffer.from(headers['x-super-properties'], 'base64').toString('utf8'));

  assert.equal(headers['User-Agent'], UserAgent);
  assert.equal(properties.browser_user_agent, UserAgent);
  assert.equal(properties.browser_version, BrowserVersion);
  assert.equal(properties.client_build_number, 700444);
  assert.deepEqual(properties, client.options.ws.properties);
  assert.ok(headers['sec-ch-ua'].includes(BrowserVersion.split('.')[0]));
});

test('a custom gateway user agent is preserved in HTTP requests and the identify payload', async t => {
  const userAgent = 'Example browser/1.0';
  const client = createClient(t, { ws: { properties: { browser_user_agent: userAgent } } });
  client.token = 'test-token';

  const shard = new WebSocketShard(client.ws, 0);
  let payload;
  shard.send = packet => {
    payload = packet;
  };
  shard.identifyNew();
  const headers = await requestHeaders(client);

  assert.equal(payload.d.properties.browser_user_agent, userAgent);
  assert.equal(headers['User-Agent'], userAgent);
  assert.equal(JSON.parse(Buffer.from(headers['x-super-properties'], 'base64')).browser_user_agent, userAgent);
  assert.equal(headers['sec-ch-ua'], undefined);
});

test('an explicitly configured HTTP user agent takes precedence regardless of casing', async t => {
  const client = createClient(t, {
    http: { headers: { 'user-agent': 'custom browser/2.0', 'sec-ch-ua': 'custom hint' } },
    ws: { properties: { browser_user_agent: 'other-browser' } },
  });

  const headers = await requestHeaders(client);
  assert.equal(headers['User-Agent'], 'custom browser/2.0');
  assert.equal(headers['user-agent'], undefined);
  assert.equal(headers['sec-ch-ua'], 'custom hint');
  assert.equal(client.options.ws.properties.browser_user_agent, 'custom browser/2.0');
});

test('login trims the token, preserves valid prefixes, and never logs credential fragments', async t => {
  const client = createClient(t);
  const messages = [];
  client.on(Events.DEBUG, message => messages.push(message));
  client.ws.connect = async () => {};

  const token = 'BotExample.secret.value';
  assert.equal(await client.login(` Bearer ${token} \n`), token);
  assert.equal(client.token, token);
  assert.ok(messages.every(message => !message.includes('BotExample') && !message.includes('secret')));
});

test('empty or prefix-only credentials fail before any gateway connection', async t => {
  const client = createClient(t);
  client.ws.connect = () => assert.fail('Invalid credentials should never connect');

  for (const token of ['', '  ', 'Bearer ', 'Bot ', null]) {
    // eslint-disable-next-line no-await-in-loop
    await assert.rejects(client.login(token), { code: 'TOKEN_INVALID' });
  }
});

test('an initial gateway authentication rejection rejects login and clears the stored token', async t => {
  const client = createClient(t);
  client.rest.fetch = async () => new Response(JSON.stringify({ url: 'wss://example.invalid' }));
  t.mock.method(WebSocketShard.prototype, 'connect', async () => {
    throw Object.assign(new Error('Authentication rejected'), { code: 4004 });
  });

  await assert.rejects(client.login('test-token'), { code: 'TOKEN_INVALID' });
  assert.equal(client.token, null);
  assert.equal(client.ws.destroyed, true);
});

test('a gateway authentication rejection after connecting invalidates the session', async t => {
  const client = createClient(t);
  const shard = new WebSocketShard(client.ws, 0);
  shard.connect = async () => {};
  client.ws.shardQueue.add(shard);
  await client.ws.createShards();
  client.ws.status = Status.READY;

  let invalidated = 0;
  client.on(Events.INVALIDATED, () => invalidated++);
  shard.emit(ShardEvents.CLOSE, { code: 4004 });

  assert.equal(invalidated, 1);
  assert.equal(client.ws.destroyed, true);
  assert.equal(await client.ws.reconnect(), false);
});

test('a token rejection during reconnection stops retrying', async t => {
  const client = createClient(t);
  client.ws.status = Status.READY;
  let attempts = 0;
  client.ws.createShards = async () => {
    attempts++;
    throw new DiscordError('TOKEN_INVALID');
  };

  await client.ws.reconnect();

  assert.equal(attempts, 1);
  assert.equal(client.ws.destroyed, true);
  assert.equal(await client.ws.reconnect(), false);
});
