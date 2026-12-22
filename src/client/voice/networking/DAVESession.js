'use strict';

const { Buffer } = require('node:buffer');
const { EventEmitter } = require('node:events');
const { Error: DiscordError } = require('../../../errors');
const { SILENCE_FRAME } = require('../util/Silence');

let davey;
try {
  davey = require('@snazzah/davey');
} catch {} // eslint-disable-line no-empty

const DECRYPTION_FAILURE_LIMIT = 36;
const TRANSITION_GRACE_SECONDS = 10;

/**
 * Coordinates the DAVE voice protocol. All MLS operations and media cryptography are delegated to Davey.
 * @see {@link https://docs.discord.com/developers/topics/voice-connections#end-to-end-encryption-dave-protocol}
 * @private
 */
class DAVESession extends EventEmitter {
  constructor(version, userId, groupId) {
    super();
    this.userId = userId;
    this.groupId = groupId;
    this.activeVersion = version;
    this.negotiatedVersion = version;
    this.nativeSession = null;
    this.pending = new Map();
    this.externalSender = null;
    this.lastTransition = null;
    this.failures = 0;
    this.recovering = false;
  }

  static get maxVersion() {
    return davey?.DAVE_PROTOCOL_VERSION ?? 0;
  }

  get enabled() {
    return this.activeVersion > 0;
  }

  get privacyCode() {
    return (this.enabled && this.nativeSession?.voicePrivacyCode) || null;
  }

  start(version = this.negotiatedVersion) {
    if (!Number.isInteger(version) || version < 0 || version > DAVESession.maxVersion) {
      throw new DiscordError('VOICE_DAVE_REQUIRED');
    }
    this.negotiatedVersion = version;
    this.pending.clear();
    this.failures = 0;
    if (version === 0) return;

    if (this.nativeSession) {
      this.nativeSession.reinit(version, this.userId, this.groupId);
    } else {
      this.nativeSession = new davey.DAVESession(version, this.userId, this.groupId);
    }
    if (this.externalSender) this.nativeSession.setExternalSender(this.externalSender);
    if (!this.enabled) this.nativeSession.setPassthroughMode(true);
    this.emit('keyPackage', this.nativeSession.getSerializedKeyPackage());
  }

  setExternalSender(payload) {
    if (!payload.length) throw new RangeError('Empty DAVE external sender package');
    if (this.externalSender?.equals(payload)) return;
    this.nativeSession?.setExternalSender(payload);
    this.externalSender = Buffer.from(payload);
  }

  prepareEpoch({ epoch, protocol_version: version }) {
    if (epoch === 1) this.start(version);
  }

  prepareTransition({ transition_id: id, protocol_version: version }) {
    if (!Number.isInteger(id) || !Number.isInteger(version) || version < 0 || version > DAVESession.maxVersion) {
      return false;
    }
    if (!this.nativeSession) {
      if (version !== 0) return false;
    } else {
      try {
        this.nativeSession.prepareTransition(id, version);
        if (version === 0) this.nativeSession.setPassthroughMode(true);
      } catch {
        this.emit('debug', `DAVE could not prepare transition ${id}`);
        return false;
      }
    }
    this.pending.set(id, version);
    if (id === 0) {
      this.executeTransition(id);
      return false;
    }
    return true;
  }

  executeTransition(id) {
    if (!this.pending.has(id)) return false;
    const version = this.pending.get(id);
    this.pending.delete(id);
    try {
      if (id !== 0 && this.nativeSession && !this.nativeSession.executeTransition(id)) return false;
    } catch {
      this.recover(id);
      return false;
    }

    const wasEncrypted = this.enabled;
    this.activeVersion = version;
    if (!wasEncrypted && this.enabled) this.nativeSession?.setPassthroughMode(false, TRANSITION_GRACE_SECONDS);
    this.lastTransition = id;
    this.recovering = false;
    this.failures = 0;
    return true;
  }

  recover(id) {
    this.recovering = true;
    this.emit('invalidateTransition', id);
    this.start();
  }

  processProposals(payload, members) {
    if (!this.nativeSession) return null;
    if (payload.length < 2 || payload[0] > 1) throw new RangeError('Malformed DAVE proposals packet');
    const { commit, welcome } = this.nativeSession.processProposals(payload[0], payload.subarray(1), [
      ...new Set([this.userId, ...members]),
    ]);
    return commit ? (welcome ? Buffer.concat([commit, welcome]) : commit) : null;
  }

  processGroupChange(payload, members, isWelcome) {
    if (!this.nativeSession) return null;
    if (payload.length < 3) throw new RangeError('Malformed DAVE group transition packet');
    const id = payload.readUInt16BE(0);
    const message = payload.subarray(2);
    try {
      if (isWelcome) {
        this.nativeSession.processWelcome(message, [...new Set([this.userId, ...members])]);
      } else if (!this.nativeSession.processCommit(message)) {
        return null;
      }
      const version = this.nativeSession.protocolVersion;
      this.nativeSession.prepareTransition(id, version);
      this.pending.set(id, version);
      if (id === 0) {
        this.executeTransition(id);
        return null;
      }
      return id;
    } catch {
      this.emit('debug', `DAVE rejected MLS transition ${id}; requesting a fresh group state`);
      this.recover(id);
      return null;
    }
  }

  encrypt(frame, codec) {
    if (!this.enabled || (codec === 'opus' && frame.equals(SILENCE_FRAME))) return frame;
    // Never send unencrypted media while an encrypted call is still negotiating its keys.
    if (!this.nativeSession?.ready || !this.nativeSession.canEncrypt) return null;
    const codecId = davey.Codec[codec?.toUpperCase()];
    if (!codecId) throw new RangeError('Unsupported DAVE media codec');
    return this.nativeSession.encrypt(codec === 'opus' ? davey.MediaType.AUDIO : davey.MediaType.VIDEO, codecId, frame);
  }

  decryptAudio(frame, senderId) {
    if (frame.equals(SILENCE_FRAME)) return frame;
    const encrypted = frame.length > 2 && frame.readUInt16BE(frame.length - 2) === 0xfafa;
    if (!encrypted) return this.enabled ? null : frame;
    if (!this.nativeSession?.ready) return null;
    try {
      const decoded = this.nativeSession.decrypt(senderId, davey.MediaType.AUDIO, frame);
      this.failures = 0;
      return decoded;
    } catch {
      if (this.enabled && !this.recovering && this.pending.size === 0) {
        this.failures++;
        if (this.failures >= DECRYPTION_FAILURE_LIMIT && this.lastTransition !== null) {
          this.recover(this.lastTransition);
        }
      }
      return null;
    }
  }

  destroy() {
    this.pending.clear();
    try {
      this.nativeSession?.reset();
    } catch {
      this.emit('debug', 'DAVE session cleanup reported an error');
    } finally {
      this.nativeSession = null;
      this.externalSender = null;
      this.removeAllListeners();
    }
  }
}

module.exports = DAVESession;
