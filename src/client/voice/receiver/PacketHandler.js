'use strict';

const EventEmitter = require('events');
const { Buffer } = require('node:buffer');
const crypto = require('node:crypto');
const { setTimeout } = require('node:timers');
const { RtpPacket } = require('werift-rtp');
const Recorder = require('./Recorder');
const Speaking = require('../../../util/Speaking');
const Util = require('../../../util/Util');
const secretbox = require('../util/Secretbox');
const { SILENCE_FRAME } = require('../util/Silence');

// The delay between packets when a user is considered to have stopped speaking
// https://github.com/discordjs/discord.js/issues/3524#issuecomment-540373200
const DISCORD_SPEAKING_DELAY = 250;

// Unused: const HEADER_EXTENSION_BYTE = Buffer.from([0xbe, 0xde]);
const UNPADDED_NONCE_LENGTH = 4;
const AUTH_TAG_LENGTH = 16;

class Readable extends require('stream').Readable {
  _read() {} // eslint-disable-line no-empty-function
}

class PacketHandler extends EventEmitter {
  constructor(receiver) {
    super();
    this.receiver = receiver;
    this.streams = new Map();
    this.videoStreams = new Map();
    this.speakingTimeouts = new Map();
    this.warnedEncryptedVideo = false;
  }

  getNonceBuffer() {
    return this.receiver.connection.authentication.mode === 'aead_aes256_gcm_rtpsize'
      ? Buffer.alloc(12)
      : Buffer.alloc(24);
  }

  get connection() {
    return this.receiver.connection;
  }

  _stoppedSpeaking(userId) {
    const streamInfo = this.streams.get(userId);
    if (streamInfo && streamInfo.end === 'silence') {
      this.streams.delete(userId);
      streamInfo.stream.push(null);
    }
  }

  makeStream(user, end) {
    if (this.streams.has(user)) return this.streams.get(user).stream;
    const stream = new Readable();
    stream.on('end', () => this.streams.delete(user));
    this.streams.set(user, { stream, end });
    return stream;
  }

  makeVideoStream(user, output) {
    if (this.videoStreams.has(user)) return this.videoStreams.get(user);
    const stream = new Recorder(this, {
      userId: user,
      output,
      portUdpH264: 65506,
      portUdpOpus: 65510,
    });
    stream.on('ready', () => {
      this.videoStreams.set(user, stream);
    });
    return stream;
  }

  parseBuffer(buffer) {
    const { secret_key, mode } = this.receiver.connection.authentication;
    // Open packet
    if (!secret_key) return new Error('secret_key cannot be null or undefined');
    if (buffer.length < 12 + AUTH_TAG_LENGTH + UNPADDED_NONCE_LENGTH) return new RangeError('Invalid voice RTP packet');
    const nonce = this.getNonceBuffer();
    // Copy the last 4 bytes of unpadded nonce to the padding of (12 - 4) or (24 - 4) bytes
    buffer.copy(nonce, 0, buffer.length - UNPADDED_NONCE_LENGTH);

    const first = buffer.readUint8();
    let headerSize = 12 + (first & 0x0f) * 4;
    if ((first >> 4) & 0x01) headerSize += 4;
    if (headerSize + AUTH_TAG_LENGTH + UNPADDED_NONCE_LENGTH > buffer.length) {
      return new RangeError('Invalid voice RTP header');
    }

    // The unencrypted RTP header contains 12 bytes, HEADER_EXTENSION and the extension size
    const header = buffer.slice(0, headerSize);

    // Encrypted contains the extension, if any, the opus packet, and the auth tag
    const encrypted = buffer.slice(headerSize, buffer.length - AUTH_TAG_LENGTH - UNPADDED_NONCE_LENGTH);
    const authTag = buffer.slice(
      buffer.length - AUTH_TAG_LENGTH - UNPADDED_NONCE_LENGTH,
      buffer.length - UNPADDED_NONCE_LENGTH,
    );

    let packet;
    switch (mode) {
      case 'aead_aes256_gcm_rtpsize': {
        const decipheriv = crypto.createDecipheriv('aes-256-gcm', secret_key, nonce);
        decipheriv.setAAD(header);
        decipheriv.setAuthTag(authTag);

        packet = Buffer.concat([decipheriv.update(encrypted), decipheriv.final()]);
        break;
      }
      case 'aead_xchacha20_poly1305_rtpsize': {
        // Combined mode expects authtag in the encrypted message
        packet = secretbox.methods.crypto_aead_xchacha20poly1305_ietf_decrypt(
          Buffer.concat([encrypted, authTag]),
          header,
          nonce,
          secret_key,
        );

        packet = Buffer.from(packet);
        break;
      }
      default: {
        return new RangeError(`Unsupported decryption method: ${mode}`);
      }
    }

    /*
    // Strip decrypted RTP Header Extension if present
    if (buffer.slice(12, 14).compare(HEADER_EXTENSION_BYTE) === 0) {
      const headerExtensionLength = buffer.slice(14).readUInt16BE();
      packet = packet.subarray(4 * headerExtensionLength);
    }
    */

    return RtpPacket.deSerialize(Buffer.concat([header, packet]));
  }

  audioReceiver(ssrc, userStat, opusPacket) {
    const streamInfo = this.streams.get(userStat.userId);
    // If the user is in video, we need to check if the packet is just silence
    if (userStat.hasVideo) {
      if (opusPacket instanceof Error) {
        // Only emit an error if we were actively receiving packets from this user
        if (streamInfo) {
          this.emit('error', opusPacket);
        }
        return;
      }
      // Check payload type
      if (opusPacket.header.payloadType !== Util.getPayloadType('opus')) {
        return;
      }
      if (!opusPacket.payload) {
        return;
      }
      if (SILENCE_FRAME.equals(opusPacket.payload)) {
        // If this is a silence frame, pretend we never received it
        return;
      }
    }

    let speakingTimeout = this.speakingTimeouts.get(ssrc);
    if (typeof speakingTimeout === 'undefined') {
      // Ensure at least the speaking bit is set.
      // As the object is by reference, it's only needed once per client re-connect.
      if (userStat.speaking === 0) {
        userStat.speaking = Speaking.FLAGS.SPEAKING;
      }
      this.connection.onSpeaking({ user_id: userStat.userId, ssrc: ssrc, speaking: userStat.speaking });
      speakingTimeout = setTimeout(() => {
        try {
          this.connection.onSpeaking({ user_id: userStat.userId, ssrc: ssrc, speaking: 0 });
          clearTimeout(speakingTimeout);
          this.speakingTimeouts.delete(ssrc);
        } catch {
          // Connection already closed, ignore
        }
      }, DISCORD_SPEAKING_DELAY).unref();
      this.speakingTimeouts.set(ssrc, speakingTimeout);
    } else {
      speakingTimeout.refresh();
    }

    if (streamInfo) {
      const { stream } = streamInfo;
      if (opusPacket instanceof Error) {
        this.emit('error', opusPacket);
        return;
      }
      if (opusPacket.header.payloadType !== Util.getPayloadType('opus')) {
        return;
      }
      stream.push(opusPacket.payload);
    }
  }

  audioReceiverForStream(ssrc, userStat, packet) {
    const streamInfo = this.videoStreams.get(userStat.userId);
    if (!streamInfo) return;
    if (packet instanceof Error) {
      return;
    }
    if (packet.header.payloadType !== Util.getPayloadType('opus')) {
      return;
    }
    streamInfo.feed(packet);
  }

  /**
   * Test
   * @param {number} ssrc ssrc
   * @param {Object} userStat { userId, hasVideo }
   * @param {RtpPacket} packet RtpPacket
   * @returns {void}
   */
  videoReceiver(ssrc, userStat, packet) {
    const streamInfo = this.videoStreams.get(userStat.userId);
    // If the user is in video, we need to check if the packet is just silence
    if (userStat.hasVideo) {
      if (packet instanceof Error) {
        return;
      }

      if (packet.header.payloadType === Util.getPayloadType('opus')) {
        return;
      }

      if (streamInfo) {
        streamInfo.feed(packet);
      }
    }
  }

  push(buffer) {
    if (buffer.length < 12 || !this.connection.authentication.secret_key) return;
    const ssrc = buffer.readUInt32BE(8);
    const isAudio = this.connection.ssrcMap.has(ssrc);
    const userStat = this.connection.ssrcMap.get(isAudio ? ssrc : ssrc - 1);
    if (!userStat) return;
    if (!isAudio && this.connection.dave?.enabled) {
      if (!this.warnedEncryptedVideo && this.videoStreams.has(userStat.userId)) {
        this.warnedEncryptedVideo = true;
        this.emit('error', new Error('Receiving end-to-end encrypted video is not supported'));
      }
      return;
    }
    let packet;
    try {
      packet = this.parseBuffer(buffer);
      if (packet instanceof Error) return;
      if (isAudio && this.connection.dave) {
        if (packet.header.payloadType === Util.getPayloadType('opus')) {
          const decrypted = this.connection.dave.decryptAudio(packet.payload, userStat.userId);
          if (!decrypted) return;
          packet.payload = decrypted;
        } else if (this.connection.dave.enabled) {
          return;
        }
      }
    } catch {
      return; // Malformed or unauthenticated RTP datagrams must not escape the UDP receive callback.
    }
    if (isAudio) {
      this.audioReceiver(ssrc, userStat, packet);
      this.audioReceiverForStream(ssrc, userStat, packet);
    } else {
      this.videoReceiver(ssrc, userStat, packet);
    }
    this.receiver.emit('receiverData', userStat, packet);
  }

  // When udp connection is closed (STREAM_DELETE), destroy all streams (Memory leak)
  destroyAllStream() {
    for (const timeout of this.speakingTimeouts.values()) clearTimeout(timeout);
    this.speakingTimeouts.clear();
    for (const stream of this.streams.values()) {
      stream.stream.destroy();
    }
    this.streams.clear();
    for (const stream of this.videoStreams.values()) {
      stream.destroy();
    }
    this.videoStreams.clear();
  }
}

module.exports = PacketHandler;
