/* Central message envelope ids for insecure HTTP LAN (no Secure Context). */
(function (global) {
  'use strict';

  function uuidV4FromBytes(bytes) {
    var b = bytes;
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    var hex = '';
    for (var i = 0; i < 16; i += 1) {
      var h = b[i].toString(16);
      if (h.length < 2) h = '0' + h;
      hex += h;
    }
    return (
      hex.slice(0, 8) +
      '-' +
      hex.slice(8, 12) +
      '-' +
      hex.slice(12, 16) +
      '-' +
      hex.slice(16, 20) +
      '-' +
      hex.slice(20)
    );
  }

  /**
   * @returns {string} UUIDv4 for wire envelope `id`
   * @throws {Error} SECURE_RANDOM_UNAVAILABLE when no CSPRNG API exists
   */
  function createMessageId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      try {
        return crypto.randomUUID();
      } catch (_e) {
        /* Secure Context missing — fall through */
      }
    }
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      var bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      return uuidV4FromBytes(bytes);
    }
    throw new Error('SECURE_RANDOM_UNAVAILABLE');
  }

  var api = { createMessageId: createMessageId };
  global.MobileMessageId = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);