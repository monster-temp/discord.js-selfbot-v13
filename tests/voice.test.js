'use strict';

const assert = require('node:assert/strict');
const { Buffer } = require('node:buffer');
const { EventEmitter } = require('node:events');
const { test } = require('node:test');
const VoiceConnection = require('../src/client/voice/VoiceConnection');
const BaseDispatcher = require('../src/client/voice/dispatcher/BaseDispatcher');
const DAVESession = require('../src/client/voice/networking/DAVESession');
const VoiceWebSocket = require('../src/client/voice/networking/VoiceWebSocket');
const { H264Helpers, fromAnnexB, toAnnexB } = require('../src/client/voice/player/processing/AnnexBNalSplitter');
const PacketHandler = require('../src/client/voice/receiver/PacketHandler');
const { SILENCE_FRAME } = require('../src/client/voice/util/Silence');
const { VoiceOpcodes, VoiceStatus } = require('../src/util/Constants');

const USER = '123456789012345678';
const CHANNEL = '123456789012345679';

test('the installed Davey library generates a real key package and blocks media before keys are ready', t => {
  assert.ok(DAVESession.maxVersion >= 1);
  const session = new DAVESession(1, USER, CHANNEL);
  t.after(() => session.destroy());
  let keyPackage;
  session.on('keyPackage', payload => {
    keyPackage = payload;
  });
  session.start();
  assert.ok(Buffer.isBuffer(keyPackage) && keyPackage.length > 0);
  const audio = Buffer.from([1, 2, 3]);
  assert.equal(session.encrypt(audio, 'opus'), null);
  assert.equal(session.decryptAudio(audio, USER), null);
  assert.equal(session.encrypt(SILENCE_FRAME, 'opus'), SILENCE_FRAME);
  assert.equal(session.privacyCode, null);
});

test('media encryption follows DAVE transition execution and the chosen codec', t => {
  const session = new DAVESession(0, USER, CHANNEL);
  t.after(() => session.destroy());
  const frames = [];
  const native = (session.nativeSession = {
    ready: true,
    canEncrypt: true,
    protocolVersion: 1,
    prepareTransition() {},
    executeTransition: () => true,
    setPassthroughMode() {},
    encrypt(type, codec, frame) {
      frames.push({ type, codec, frame });
      return Buffer.concat([frame, Buffer.from([0xfa, 0xfa])]);
    },
    decrypt: (userId, type, frame) => frame.subarray(0, frame.length - 2),
    reset() {},
  });

  const media = Buffer.from([1, 2, 3]);
  assert.equal(session.encrypt(media, 'opus'), media);
  assert.equal(session.prepareTransition({ transition_id: 1, protocol_version: 1 }), true);
  assert.equal(session.encrypt(media, 'opus'), media);
  assert.equal(session.executeTransition(1), true);
  const encrypted = session.encrypt(media, 'opus');
  assert.deepEqual(session.decryptAudio(encrypted, USER), media);
  session.encrypt(media, 'H264');
  assert.deepEqual(
    frames.map(({ type, codec }) => [type, codec]),
    [
      [0, 1],
      [1, 4],
    ],
  );
  native.canEncrypt = false;
  assert.equal(session.encrypt(media, 'opus'), null);
  assert.equal(session.prepareTransition({ transition_id: 2, protocol_version: 0 }), true);
  assert.equal(session.executeTransition(2), true);
  assert.equal(session.encrypt(media, 'opus'), media);
});

test('MLS group messages validate membership and recover from a rejected commit', t => {
  const session = new DAVESession(1, USER, CHANNEL);
  t.after(() => session.destroy());
  const other = '123456789012345680';
  const membership = new Set([USER, other]);
  const keyPackage = Buffer.from([5, 6]);
  session.nativeSession = {
    protocolVersion: 1,
    processProposals: (type, payload, recognized) => {
      assert.deepEqual(recognized, [USER, other]);
      return { commit: Buffer.from([1]), welcome: Buffer.from([2]) };
    },
    processCommit() {
      throw new Error('Invalid commit');
    },
    processWelcome: (payload, recognized) => assert.deepEqual(recognized, [USER, other]),
    prepareTransition() {},
    executeTransition: () => true,
    reinit() {},
    getSerializedKeyPackage: () => keyPackage,
    reset() {},
  };
  assert.deepEqual(session.processProposals(Buffer.from([0, 1]), membership), Buffer.from([1, 2]));
  assert.equal(session.processGroupChange(Buffer.from([0, 4, 1]), membership, true), 4);
  assert.equal(session.executeTransition(4), true);
  const events = [];
  session.on('invalidateTransition', id => events.push(id));
  session.on('keyPackage', payload => events.push(payload));
  assert.equal(session.processGroupChange(Buffer.from([0, 5, 1]), membership, false), null);
  assert.deepEqual(events, [5, keyPackage]);
});

function voiceConnection() {
  return Object.assign(new EventEmitter(), {
    client: { user: { id: USER } },
    channel: { id: CHANNEL },
    voiceGatewayVersion: 9,
    voiceGatewayChannelId: CHANNEL,
    authentication: { endpoint: 'voice.example/route', token: 'test-voice-token', sessionId: 'test-session' },
    connectedClients: new Set(),
    ssrcMap: new Map(),
    resetMediaSession() {},
  });
}

test('voice gateway identifies with v9 channel data and handles DAVE binary packets', t => {
  const connection = voiceConnection();
  const ws = new VoiceWebSocket(connection);
  t.after(() => ws.shutdown());
  const sent = [];
  ws.sendPacket = async packet => sent.push(packet);
  ws.sendBinary = async (opcode, payload) => sent.push({ opcode, payload });
  const seen = [];
  connection.dave = {
    setExternalSender: payload => seen.push(payload),
    processProposals: () => Buffer.from([2, 3]),
    processGroupChange: () => 19,
    prepareTransition: () => true,
    executeTransition: id => seen.push(id),
  };
  ws.onOpen();
  assert.equal(sent[0].d.channel_id, CHANNEL);
  assert.equal(sent[0].d.max_dave_protocol_version, DAVESession.maxVersion);
  assert.equal(sent[0].d.streams[0].type, 'video');
  ws.onPacket({ op: VoiceOpcodes.CLIENTS_CONNECT, seq: 0, d: { user_ids: [USER] } });
  assert.equal(ws._sequenceNumber, 0);
  assert.ok(connection.connectedClients.has(USER));
  ws.onMessage({ data: Buffer.from([0, 1, VoiceOpcodes.MLS_EXTERNAL_SENDER, 8]) });
  ws.onMessage({ data: Buffer.from([0, 2, VoiceOpcodes.MLS_PROPOSALS, 0, 5]) });
  ws.onMessage({ data: Buffer.from([0, 3, VoiceOpcodes.MLS_WELCOME, 0, 19, 7]) });
  ws.onPacket({ op: VoiceOpcodes.DAVE_EXECUTE_TRANSITION, d: { transition_id: 19 } });
  assert.deepEqual(seen, [Buffer.from([8]), 19]);
  assert.deepEqual(sent[1], { opcode: VoiceOpcodes.MLS_COMMIT_WELCOME, payload: Buffer.from([2, 3]) });
  assert.deepEqual(sent[2], { op: VoiceOpcodes.DAVE_TRANSITION_READY, d: { transition_id: 19 } });
  assert.equal(ws._sequenceNumber, 3);
});

test('close code 4017 stops voice reconnects and reports the DAVE requirement', () => {
  const connection = voiceConnection();
  let failure;
  let disconnected = false;
  connection.authenticateFailed = reason => {
    failure = reason;
  };
  connection.disconnect = () => {
    disconnected = true;
  };
  const ws = new VoiceWebSocket(connection);
  ws.onClose({ code: 4017 });
  ws.shutdown();
  assert.equal(failure, 'VOICE_DAVE_REQUIRED');
  assert.equal(disconnected, true);
  assert.equal(ws.dead, true);
});

test('voice endpoints retain paths, nondefault ports, and query parameters', () => {
  const connection = Object.assign(new EventEmitter(), {
    authentication: {},
    status: VoiceStatus.AUTHENTICATING,
    checkAuthenticated() {},
  });
  VoiceConnection.prototype.setTokenAndEndpoint.call(connection, 'test', 'voice.example:8443/route?x=1');
  assert.equal(connection.authentication.endpoint, 'voice.example:8443/route?x=1');
  VoiceConnection.prototype.setTokenAndEndpoint.call(connection, 'test', 'voice.example:443/route');
  assert.equal(connection.authentication.endpoint, 'voice.example/route');
});

test('H264 access units restore emulation prevention bytes for DAVE and return to length-prefixed RTP input', () => {
  const unit = Buffer.from([0x67, 0, 0, 1, 5]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(unit.length);
  const annexB = toAnnexB(Buffer.concat([length, unit]), H264Helpers);
  assert.deepEqual(annexB, Buffer.from([0, 0, 0, 1, 0x67, 0, 0, 3, 1, 5]));
  assert.deepEqual(fromAnnexB(annexB), Buffer.from([0, 0, 0, 6, 0x67, 0, 0, 3, 1, 5]));
  assert.throws(() => toAnnexB(Buffer.from([0, 0, 0, 10, 1]), H264Helpers));
});

test('audio and video dispatchers use a unique transport nonce for the shared key', t => {
  const connection = {
    transportNonce: 0,
    nextTransportNonce: VoiceConnection.prototype.nextTransportNonce,
    authentication: { mode: 'aead_aes256_gcm_rtpsize', secret_key: Buffer.alloc(32, 1) },
  };
  const player = { voiceConnection: connection };
  const audio = new BaseDispatcher(player, 12, 120);
  const video = new BaseDispatcher(player, 12, 105);
  t.after(() => {
    audio.destroy();
    video.destroy();
  });
  const [, first] = audio._encrypt(Buffer.from([1]), Buffer.alloc(12));
  const [, second] = video._encrypt(Buffer.from([1]), Buffer.alloc(12));
  assert.equal(first.readUInt32BE(), 1);
  assert.equal(second.readUInt32BE(), 2);
});

test('received audio removes transport encryption before DAVE decrypts the Opus frame', t => {
  const plaintext = Buffer.from([1, 2, 3]);
  const encryptedFrame = Buffer.from([9, 8, 7, 0xfa, 0xfa]);
  const connection = {
    transportNonce: 0,
    nextTransportNonce: VoiceConnection.prototype.nextTransportNonce,
    authentication: { mode: 'aead_aes256_gcm_rtpsize', secret_key: Buffer.alloc(32, 2), ssrc: 50 },
    ssrcMap: new Map([[50, { userId: USER }]]),
    dave: {
      enabled: true,
      encrypt: () => encryptedFrame,
      decryptAudio(frame, sender) {
        assert.deepEqual(frame, encryptedFrame);
        assert.equal(sender, USER);
        return plaintext;
      },
    },
  };
  const dispatcher = new BaseDispatcher({ voiceConnection: connection }, 12, 120);
  t.after(() => dispatcher.destroy());
  const receiver = Object.assign(new EventEmitter(), { connection });
  const handler = new PacketHandler(receiver);
  handler.audioReceiver = () => {};
  handler.audioReceiverForStream = () => {};
  const received = [];
  receiver.on('receiverData', (user, packet) => received.push(packet.payload));

  const frame = dispatcher._encryptFrame(plaintext);
  const datagram = dispatcher._createPacket(frame);
  handler.push(datagram);
  assert.deepEqual(received, [plaintext]);

  const corrupted = Buffer.from(datagram);
  corrupted[12] ^= 1;
  handler.push(corrupted);
  assert.equal(received.length, 1);
});
