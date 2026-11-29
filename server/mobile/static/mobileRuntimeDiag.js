/* Temporary runtime diagnostics — enable with ?diag=1 or localStorage loaMobileDiag=1 */
(function (global) {
  'use strict';

  function diagEnabled() {
    try {
      if (global.localStorage && global.localStorage.getItem('loaMobileDiag') === '1') return true;
    } catch (_e) {
      /* private mode */
    }
    const q = new URLSearchParams(global.location.search);
    if (q.get('diag') === '1') return true;
    const hash = (global.location.hash || '').replace(/^#/, '');
    if (hash === 'diag' || hash.indexOf('diag=1') >= 0) return true;
    return false;
  }

  const stats = {
    enabled: false,
    wsState: 'null',
    pairInFlight: false,
    slot: null,
    assignmentGeneration: 0,
    awaitingRearm: false,
    boundButtons: 0,
    listenersBound: 0,
    pointerDown: 0,
    pointerUp: 0,
    pointerCancel: 0,
    lastPointerAction: '',
    heldSummary: '',
    lastEdgesSummary: '',
    framesQueued: 0,
    framesSent: 0,
    sendFailures: 0,
    lastSendBlock: '',
    queueLength: 0,
    lastSeqSent: null,
    periodicSyncTicks: 0,
    lastServerError: '',
    wsCloseCode: null,
    wsCloseReason: '',
    queueBlockedRearm: 0,
    queueBlockedGate: 0,
    flushBlocked: 0,
  };

  let panel = null;
  let tickTimer = null;

  function summarizeHeld(held) {
    if (!held) return '∅';
    const on = [];
    for (const k of Object.keys(held)) {
      if (held[k]) on.push(k);
    }
    return on.length ? on.join(',') : 'neutral';
  }

  function summarizeEdges(edges) {
    if (!edges) return '∅';
    const on = [];
    for (const k of Object.keys(edges)) {
      if (edges[k]) on.push(k);
    }
    return on.length ? on.join(',') : 'none';
  }

  function render() {
    if (!panel || !stats.enabled) return;
    const lines = [
      'LOA Mobile DIAG',
      'ws=' + stats.wsState + ' pair=' + (stats.pairInFlight ? 'yes' : 'no'),
      'slot=' + (stats.slot != null ? stats.slot : '-') + ' gen=' + stats.assignmentGeneration + ' rearm=' + (stats.awaitingRearm ? 'Y' : 'N'),
      'btns=' + stats.boundButtons + ' listeners=' + stats.listenersBound,
      'ptr down=' + stats.pointerDown + ' up=' + stats.pointerUp + ' cancel=' + stats.pointerCancel,
      'last=' + (stats.lastPointerAction || '-'),
      'held=' + stats.heldSummary,
      'edges=' + stats.lastEdgesSummary,
      'q=' + stats.queueLength + ' queued=' + stats.framesQueued + ' sent=' + stats.framesSent + ' fail=' + stats.sendFailures,
      'seq=' + (stats.lastSeqSent != null ? stats.lastSeqSent : '-') + ' sync=' + stats.periodicSyncTicks,
      'blk rearm=' + stats.queueBlockedRearm + ' gate=' + stats.queueBlockedGate + ' flush=' + stats.flushBlocked,
      'block=' + (stats.lastSendBlock || '-'),
      'srvErr=' + (stats.lastServerError || '-'),
      'close=' + (stats.wsCloseCode != null ? stats.wsCloseCode + ' ' + stats.wsCloseReason : '-'),
    ];
    panel.textContent = lines.join('\n');
  }

  const api = {
    enabled: () => stats.enabled,
    stats: stats,
    init: function initMobileRuntimeDiag(panelEl) {
      if (!diagEnabled()) return false;
      stats.enabled = true;
      panel = panelEl;
      if (panel) panel.classList.remove('hidden');
      if (!tickTimer) tickTimer = setInterval(render, 400);
      render();
      return true;
    },
    setWsState: function (n) {
      stats.wsState = n;
    },
    setPairing: function (inFlight, slot, gen, rearm) {
      stats.pairInFlight = !!inFlight;
      if (slot !== undefined) stats.slot = slot;
      if (gen !== undefined) stats.assignmentGeneration = gen;
      if (rearm !== undefined) stats.awaitingRearm = !!rearm;
    },
    setBindings: function (buttons, listeners) {
      stats.boundButtons = buttons;
      stats.listenersBound = listeners;
    },
    notePointer: function (kind, detail) {
      if (kind === 'down') stats.pointerDown += 1;
      else if (kind === 'up') stats.pointerUp += 1;
      else stats.pointerCancel += 1;
      stats.lastPointerAction = kind + ' ' + (detail || '');
    },
    noteHeldEdges: function (held, edges) {
      stats.heldSummary = summarizeHeld(held);
      stats.lastEdgesSummary = summarizeEdges(edges);
    },
    noteQueuePush: function (queueLen) {
      stats.framesQueued += 1;
      stats.queueLength = queueLen;
    },
    noteFrameSent: function (seq, queueLen) {
      stats.framesSent += 1;
      stats.lastSeqSent = seq;
      stats.queueLength = queueLen;
    },
    noteSendFail: function (reason) {
      stats.sendFailures += 1;
      stats.lastSendBlock = reason;
    },
    noteQueueBlock: function (reason) {
      if (reason === 'rearm') stats.queueBlockedRearm += 1;
      else stats.queueBlockedGate += 1;
    },
    noteFlushBlock: function () {
      stats.flushBlocked += 1;
    },
    notePeriodicSync: function () {
      stats.periodicSyncTicks += 1;
    },
    noteServerError: function (code) {
      stats.lastServerError = String(code || '');
    },
    noteWsClose: function (code, reason) {
      stats.wsCloseCode = code;
      stats.wsCloseReason = reason || '';
    },
    snapshot: function () {
      return JSON.parse(JSON.stringify(stats));
    },
  };

  global.MobileRuntimeDiag = api;
})(typeof window !== 'undefined' ? window : globalThis);