'use strict';

const EventEmitter = require('node:events');
const process = require('node:process');
const RESTManager = require('../rest/RESTManager');
const Options = require('../util/Options');
const Util = require('../util/Util');

/**
 * The base class for all clients.
 * @extends {EventEmitter}
 */
class BaseClient extends EventEmitter {
  constructor(options = {}) {
    super({ captureRejections: true });

    if (options.intents) {
      process.emitWarning('Intents is not available.', 'DeprecationWarning');
    }

    const configuredHeaders = options.http?.headers ?? {};
    const userAgentKey = Object.keys(configuredHeaders).find(key => key.toLowerCase() === 'user-agent');
    const configuredUserAgent = configuredHeaders[userAgentKey] ?? options.ws?.properties?.browser_user_agent;

    /**
     * The options the client was instantiated with
     * @type {ClientOptions}
     */
    this.options = Util.mergeDefault(Options.createDefault(), options);

    if (typeof configuredUserAgent === 'string' && configuredUserAgent.trim()) {
      const headers = this.options.http.headers;
      for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === 'user-agent') delete headers[key];
      }
      headers['User-Agent'] = configuredUserAgent;
      this.options.ws.properties.browser_user_agent = configuredUserAgent;
    }

    /**
     * The REST manager of the client
     * @type {RESTManager}
     * @private
     */
    this.rest = new RESTManager(this);
  }

  /**
   * API shortcut
   * @type {Object}
   * @readonly
   * @private
   */
  get api() {
    return this.rest.api;
  }

  /**
   * Destroys all assets used by the base client.
   * @returns {void}
   */
  destroy() {
    if (this.rest.sweepInterval) clearInterval(this.rest.sweepInterval);
  }

  /**
   * Increments max listeners by one, if they are not zero.
   * @private
   */
  incrementMaxListeners() {
    const maxListeners = this.getMaxListeners();
    if (maxListeners !== 0) {
      this.setMaxListeners(maxListeners + 1);
    }
  }

  /**
   * Decrements max listeners by one, if they are not zero.
   * @private
   */
  decrementMaxListeners() {
    const maxListeners = this.getMaxListeners();
    if (maxListeners !== 0) {
      this.setMaxListeners(maxListeners - 1);
    }
  }

  toJSON(...props) {
    return Util.flatten(this, { domain: false }, ...props);
  }
}

module.exports = BaseClient;

/**
 * Emitted for general debugging information.
 * @event BaseClient#debug
 * @param {string} info The debug information
 */
