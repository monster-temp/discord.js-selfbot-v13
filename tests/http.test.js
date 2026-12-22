'use strict';

const assert = require('node:assert/strict');
const { Buffer } = require('node:buffer');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { Readable } = require('node:stream');
const { buffer } = require('node:stream/consumers');
const { test } = require('node:test');
const { Client } = require('../src');
const APIRequest = require('../src/rest/APIRequest');
const { proxyURL } = require('../src/util/HTTP');

test('HTTP proxy URLs retain existing supported formats and Basic credentials', () => {
  assert.equal(proxyURL({}), undefined);
  assert.equal(proxyURL('http://localhost:8080'), 'http://localhost:8080/');
  assert.equal(proxyURL(new URL('http://localhost:8080')), 'http://localhost:8080/');
  const token = `Basic ${Buffer.from('name:p@ss:word').toString('base64')}`;
  assert.equal(proxyURL({ uri: 'http://localhost:8080', token }), 'http://name:p%40ss%3Aword@localhost:8080/');
  assert.throws(() => proxyURL({ uri: 'http://localhost:8080', token: 'Bearer example' }));
});

test('Impit HTTP requests preserve cookies, response cloning, and repeatable multipart attachments', async t => {
  const requests = [];
  const server = createServer(async (request, response) => {
    requests.push({ url: request.url, headers: request.headers, body: await buffer(request) });
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('Set-Cookie', 'test-session=one; Path=/');
    response.end(JSON.stringify({ ok: true }));
  });
  server.listen(0, '127.0.0.1');
  t.after(() => {
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  });
  await once(server, 'listening');
  const api = `http://127.0.0.1:${server.address().port}`;
  const client = new Client({ restSweepInterval: 0, http: { api } });
  const other = new Client({ restSweepInterval: 0, http: { api } });
  t.after(() => {
    client.destroy();
    other.destroy();
  });

  const initial = await client.rest.fetch(`${api}/cookie`);
  const clone = initial.clone();
  assert.deepEqual(await initial.json(), { ok: true });
  assert.deepEqual(await clone.json(), { ok: true });
  await (await client.rest.fetch(`${api}/cookie`)).json();
  await (await other.rest.fetch(`${api}/cookie`)).json();
  assert.equal(requests[0].headers.cookie, undefined);
  assert.equal(requests[1].headers.cookie, 'test-session=one');
  assert.equal(requests[2].headers.cookie, undefined);

  const attachment = new APIRequest(client.rest, 'post', '/upload', {
    auth: false,
    route: '/upload',
    files: [{ file: Readable.from([Buffer.from('streamed attachment')]), name: 'file.txt' }],
    data: { content: 'payload' },
  });
  await (await attachment.make()).json();
  await (await attachment.make()).json();
  for (const upload of requests.slice(3)) {
    assert.match(upload.headers['content-type'], /^multipart\/form-data; boundary=/);
    const contents = upload.body.toString('utf8');
    assert.ok(contents.includes('streamed attachment'));
    assert.ok(contents.includes('filename="file.txt"'));
    assert.ok(contents.includes('"content":"payload"'));
  }
});
