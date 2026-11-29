(function () {
  const V = 1;
  const HELD_KEYS = ['left', 'right', 'up', 'down', 'block', 'special3Held'];
  const EDGE_KEYS = [
    'punchPressed',
    'kickPressed',
    'grabPressed',
    'special1Pressed',
    'special2Pressed',
    'special3Pressed',
    'special4Pressed',
    'pausePressed',
    'confirmPressed',
    'backPressed',
    'selectPressed',
    'startPressed',
    'openMenuPressed',
  ];

  const $ = (id) => document.getElementById(id);
  const appRoot = $('app');
  const statusText = $('status-text');
  const connDot = $('conn-indicator');
  const slotBadge = $('slot-badge');
  const pairPanel = $('pair-panel');
  const waitPanel = $('wait-panel');
  const assignPanel = $('assign-panel');
  const lostPanel = $('lost-panel');
  const portraitHint = $('portrait-hint');
  const controls = $('controls');
  const banner = $('banner');
  const pairMsg = $('pair-msg');
  const btnFullscreen = $('btn-fullscreen');
  const btnReconnect = $('btn-reconnect');
  const recoveryPanel = $('recovery-panel');
  const btnRecoverNow = $('btn-recover-now');
  const btnRecoverCancel = $('btn-recover-cancel');

  const RECOVERY_STORE_KEY = 'loaMobileSessionRecovery_v1';
  const BACKOFF_MS = [500, 1000, 2000, 4000, 5000];

  let ws = null;
  let remoteSessionId = null;
  let recoveryCredential = null;
  let recoveryReservedUntil = 0;
  let recoverInFlight = false;
  let reconnectTimer = null;
  let reconnectAttempt = 0;
  let recoverCountdownTimer = null;
  let wakeLock = null;
  let seq = 0;
  let assignmentGeneration = 0;
  let awaitingRearm = false;
  let slot = null;
  let syncTimer = null;
  let lastHeldJson = '';
  let pairInFlight = false;
  let lastDiag = '';
  let pendingHeartbeat = null;
  let sendQueue = [];
  let sending = false;
  let hadCombatControl = false;
  let lastPairCode = '';
  let lastDeviceLabel = 'Celular';
  const pointers = new Map();
  const held = Object.fromEntries(HELD_KEYS.map((k) => [k, false]));
  const edges = Object.fromEntries(EDGE_KEYS.map((k) => [k, false]));

  function rd() {
    return typeof MobileRuntimeDiag !== 'undefined' ? MobileRuntimeDiag : null;
  }

  function syncDiagState() {
    const d = rd();
    if (!d) return;
    d.setPairing(pairInFlight, slot, assignmentGeneration, awaitingRearm);
    const wsState = !ws ? 'null' : ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'][ws.readyState] || String(ws.readyState);
    d.setWsState(wsState);
    d.noteHeldEdges(held, edges);
  }

  function wsUrl() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return proto + '//' + location.host + '/ws';
  }

  function setDiag(extra) {
    const origin = location.origin || '(sem origin)';
    const endpoint = wsUrl();
    lastDiag = 'origin=' + origin + ' ws=' + endpoint + (extra ? ' ' + extra : '');
    if (typeof console !== 'undefined' && console.info) {
      console.info('[mobile]', lastDiag);
    }
  }

  function secureRandomErrorMessage() {
    return 'Este navegador não oferece gerador seguro de IDs (HTTP na LAN). Atualize o navegador ou use Chrome/Firefox recente.';
  }

  function createMessageId() {
    if (typeof MobileMessageId === 'undefined' || typeof MobileMessageId.createMessageId !== 'function') {
      throw new Error('SECURE_RANDOM_UNAVAILABLE');
    }
    return MobileMessageId.createMessageId();
  }

  /** @returns {boolean} false when envelope could not be built or sent */
  function sendWire(type, payload) {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setDiag('ws.send.blocked type=' + type + ' state=' + (ws ? ws.readyState : 'null'));
      rd()?.noteSendFail('ws_not_open:' + type);
      return false;
    }
    let envelope;
    try {
      envelope = {
        v: V,
        type: type,
        id: createMessageId(),
        payload: payload || {},
      };
    } catch (err) {
      const isRand = err && String(err.message) === 'SECURE_RANDOM_UNAVAILABLE';
      const text = isRand ? secureRandomErrorMessage() : 'Falha ao montar mensagem para o servidor.';
      pairInFlight = false;
      statusText.textContent = 'Falha ao conectar';
      pairMsg.textContent = text;
      setDiag('envelope.error ' + (isRand ? 'SECURE_RANDOM_UNAVAILABLE' : 'build_failed'));
      rd()?.noteSendFail('envelope:' + (isRand ? 'SECURE_RANDOM_UNAVAILABLE' : 'build_failed'));
      showBanner(text);
      return false;
    }
    try {
      ws.send(JSON.stringify(envelope));
      setDiag('ws.send type=' + type);
      if (type === 'input.frame' && envelope.payload && typeof envelope.payload.seq === 'number') {
        rd()?.noteFrameSent(envelope.payload.seq, sendQueue.length);
      }
      syncDiagState();
      return true;
    } catch (_sendErr) {
      const text = 'Falha ao enviar mensagem ao servidor.';
      pairInFlight = false;
      statusText.textContent = 'Falha ao conectar';
      pairMsg.textContent = text;
      setDiag('ws.send.error type=' + type);
      rd()?.noteSendFail('ws_send:' + type);
      showBanner(text);
      return false;
    }
  }

  function closeReasonUserHint(code, reason) {
    if (code === 4000) {
      if (reason === 'transport_timeout') return 'Timeout de transporte (ping). Reconecte.';
      if (reason === 'idle_timeout') return 'Conexão encerrada por inatividade. Reconecte.';
      return 'Servidor encerrou a conexão (4000).';
    }
    if (code === 1006) return 'Conexão perdida. Confira Wi‑Fi e firewall (porta 3001).';
    return 'Conexão encerrada (código ' + code + ').';
  }

  function userMessageForPair(reason, errorCode) {
    const r = (reason || errorCode || '').toUpperCase();
    if (r === 'HOST_UNAVAILABLE') return 'Servidor sem host — abra o jogo no PC e conecte em Configurações > Celular.';
    if (r === 'EXPIRED' || r === 'PAIR_EXPIRED') return 'Código expirado. Gere um novo QR no computador.';
    if (r === 'INVALID' || r === 'PAIR_INVALID') return 'Código inválido. Confira o QR ou digite de novo.';
    if (r === 'DUPLICATE' || r === 'PAIR_DUPLICATE') return 'Este aparelho já enviou pareamento. Aguarde ou reconecte.';
    if (r === 'PENDING_FULL') return 'Muitas solicitações pendentes. Aguarde o professor aprovar.';
    if (r === 'RATE_LIMIT') return 'Muitas tentativas. Aguarde um minuto.';
    if (r === 'REJECTED') return 'Solicitação rejeitada pelo host.';
    return 'Não foi possível parear (' + (reason || errorCode || 'erro') + ').';
  }

  function userMessageForError(code) {
    switch (String(code || '').toUpperCase()) {
      case 'HOST_UNAVAILABLE':
        return 'Host indisponível — conecte o jogo no PC primeiro.';
      case 'INVALID_PAYLOAD':
        return 'Mensagem inválida. Atualize a página do celular.';
      case 'RATE_LIMIT':
        return 'Limite de mensagens. Aguarde e tente de novo.';
      case 'UNAUTHORIZED':
        return 'Não autorizado.';
      default:
        return 'Erro: ' + (code || 'desconhecido');
    }
  }

  function setConn(on, warn) {
    connDot.className = 'dot ' + (on ? (warn ? 'warn' : 'on') : 'off');
  }

  function setUiPhase(phase) {
    if (appRoot) appRoot.dataset.ui = phase;
    pairPanel.classList.add('hidden');
    waitPanel.classList.add('hidden');
    assignPanel.classList.add('hidden');
    lostPanel.classList.add('hidden');
    if (recoveryPanel) recoveryPanel.classList.add('hidden');
    if (phase === 'disconnected' || phase === 'connecting') {
      pairPanel.classList.remove('hidden');
    } else if (phase === 'pairing') {
      waitPanel.classList.remove('hidden');
    } else if (phase === 'assign') {
      assignPanel.classList.remove('hidden');
    } else if (phase === 'lost') {
      lostPanel.classList.remove('hidden');
    } else if (phase === 'recovering' || phase === 'rearming') {
      if (recoveryPanel) recoveryPanel.classList.remove('hidden');
    } else if (phase === 'active') {
      controls.classList.remove('hidden');
    }
    updateChromeForPhase(phase);
  }

  function fullscreenAvailable() {
    const el = document.documentElement;
    return !!(el.requestFullscreen || el.webkitRequestFullscreen);
  }

  function updateChromeForPhase(phase) {
    const active = phase === 'active';
    controls.classList.toggle('hidden', !active);
    if (btnFullscreen) {
      btnFullscreen.classList.toggle('hidden', !active || !fullscreenAvailable());
    }
    updateOrientationHint();
  }

  function updateOrientationHint() {
    if (!portraitHint) return;
    const active = appRoot && appRoot.dataset.ui === 'active';
    const portrait = typeof window.matchMedia === 'function' && window.matchMedia('(orientation: portrait)').matches;
    portraitHint.classList.toggle('hidden', !(active && portrait));
  }

  function canSessionStorage() {
    try {
      const k = '__loa_probe';
      sessionStorage.setItem(k, '1');
      sessionStorage.removeItem(k);
      return true;
    } catch (_e) {
      return false;
    }
  }

  function persistRecoveryBundle() {
    if (!canSessionStorage() || !remoteSessionId || !recoveryCredential) return;
    try {
      sessionStorage.setItem(
        RECOVERY_STORE_KEY,
        JSON.stringify({
          v: 1,
          origin: location.origin || '',
          remoteSessionId: remoteSessionId,
          slot: slot,
          recoveryCredential: recoveryCredential,
          reservedUntil: recoveryReservedUntil || 0,
        })
      );
    } catch (_err) {
      /* storage unavailable */
    }
  }

  function loadRecoveryBundle() {
    if (!canSessionStorage()) return false;
    try {
      const raw = sessionStorage.getItem(RECOVERY_STORE_KEY);
      if (!raw) return false;
      const o = JSON.parse(raw);
      if (!o || o.v !== 1 || o.origin !== (location.origin || '')) return false;
      if (typeof o.remoteSessionId !== 'string' || typeof o.recoveryCredential !== 'string') return false;
      remoteSessionId = o.remoteSessionId;
      recoveryCredential = o.recoveryCredential;
      if (o.slot === 1 || o.slot === 2) slot = o.slot;
      recoveryReservedUntil = Number(o.reservedUntil || 0);
      return true;
    } catch (_e) {
      return false;
    }
  }

  function clearRecoveryBundle() {
    remoteSessionId = null;
    recoveryCredential = null;
    recoveryReservedUntil = 0;
    if (!canSessionStorage()) return;
    try {
      sessionStorage.removeItem(RECOVERY_STORE_KEY);
    } catch (_e) {
      /* ignore */
    }
  }

  function clearReconnectTimer() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function clearRecoverCountdown() {
    if (recoverCountdownTimer) {
      clearInterval(recoverCountdownTimer);
      recoverCountdownTimer = null;
    }
  }

  function jitteredDelay(base) {
    const spread = Math.floor(base * 0.15);
    return base + Math.floor(Math.random() * (spread + 1));
  }

  function updateRecoveryUi() {
    const detail = $('recovery-detail');
    const cd = $('recovery-countdown');
    const title = $('recovery-title');
    if (title) {
      title.textContent =
        appRoot && appRoot.dataset.ui === 'rearming'
          ? 'Rearme necessário'
          : 'Recuperando sessão…';
    }
    if (detail) {
      const slotLabel = slot ? 'P' + slot : '—';
      detail.textContent =
        'Jogador ' +
        slotLabel +
        ' · tentativa ' +
        (reconnectAttempt + 1) +
        (recoverInFlight ? ' · conectando' : '');
    }
    if (cd) {
      const left = recoveryReservedUntil > Date.now() ? Math.ceil((recoveryReservedUntil - Date.now()) / 1000) : 0;
      cd.textContent =
        recoveryReservedUntil > 0
          ? 'Reserva aproximada: ' + Math.max(0, left) + 's'
          : 'Aguardando servidor…';
    }
  }

  function startRecoverCountdown() {
    clearRecoverCountdown();
    updateRecoveryUi();
    recoverCountdownTimer = setInterval(updateRecoveryUi, 1000);
  }

  function beginAutoRecovery() {
    if (!remoteSessionId || !recoveryCredential) {
      setUiPhase('lost');
      return;
    }
    if (recoveryReservedUntil > 0 && recoveryReservedUntil <= Date.now()) {
      clearRecoveryBundle();
      setUiPhase('lost');
      showBanner('Sessão expirada — pareie novamente.');
      return;
    }
    setUiPhase('recovering');
    statusText.textContent = 'Reconectando…';
    startRecoverCountdown();
    scheduleRecoverAttempt();
  }

  function scheduleRecoverAttempt() {
    clearReconnectTimer();
    const base = BACKOFF_MS[Math.min(reconnectAttempt, BACKOFF_MS.length - 1)];
    reconnectTimer = setTimeout(() => {
      reconnectAttempt += 1;
      attemptSessionRecover();
    }, jitteredDelay(base));
    updateRecoveryUi();
  }

  function teardownWsHandlers() {
    clearInterval(syncTimer);
    syncTimer = null;
    stopPendingHeartbeat();
  }

  function attemptSessionRecover() {
    if (recoverInFlight || !remoteSessionId || !recoveryCredential) return;
    if (recoveryReservedUntil > 0 && recoveryReservedUntil <= Date.now()) {
      clearRecoveryBundle();
      setUiPhase('lost');
      showBanner('Sessão expirada.');
      return;
    }
    recoverInFlight = true;
    updateRecoveryUi();
    if (ws) {
      try {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close(4000, 'recovering');
        }
      } catch (_) {
        /* ignore */
      }
      ws = null;
    }
    const endpoint = wsUrl();
    ws = new WebSocket(endpoint);
    ws.addEventListener('open', () => {
      syncDiagState();
      setDiag('ws.open.recover');
      setConn(true, true);
      sendWire('session.recover.request', {
        remoteSessionId: remoteSessionId,
        recoveryCredential: recoveryCredential,
      });
    });
    ws.addEventListener('message', onMessage);
    ws.addEventListener('error', () => {
      recoverInFlight = false;
      setConn(false, false);
      scheduleRecoverAttempt();
    });
    ws.addEventListener('close', (ev) => {
      if (appRoot && (appRoot.dataset.ui === 'active' || appRoot.dataset.ui === 'rearming')) return;
      recoverInFlight = false;
      setConn(false, false);
      const reason = ev.reason ? String(ev.reason) : '';
      setDiag('ws.close.recover code=' + ev.code + ' reason=' + reason);
      if (ev.code === 4000 && reason === 'recovery_expired') {
        clearRecoveryBundle();
        setUiPhase('lost');
        return;
      }
      if (appRoot && appRoot.dataset.ui === 'recovering') scheduleRecoverAttempt();
    });
  }

  async function acquireWakeLock() {
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
    } catch (_e) {
      /* optional */
    }
  }

  function releaseWakeLock() {
    if (wakeLock) {
      try {
        wakeLock.release();
      } catch (_e) {
        /* ignore */
      }
      wakeLock = null;
    }
  }

  function applyAssignConfirmed(payload) {
    slot = payload.slot;
    assignmentGeneration = payload.assignmentGeneration;
    awaitingRearm = true;
    hadCombatControl = true;
    recoverInFlight = false;
    reconnectAttempt = 0;
    clearReconnectTimer();
    clearRecoverCountdown();
    if (payload.recoveryCredential) {
      recoveryCredential = String(payload.recoveryCredential);
    }
    persistRecoveryBundle();
    syncDiagState();
    setUiPhase(awaitingRearm ? 'rearming' : 'active');
    slotBadge.textContent = 'P' + slot;
    slotBadge.classList.remove('hidden');
    statusText.textContent = 'Controle ativo · J' + slot;
    resetInputState();
    showBanner('Solte todos os botões (frame neutro) para armar');
    queueFrame(null);
    hideBanner();
    if (!syncTimer) syncTimer = setInterval(periodicSync, 100);
    void acquireWakeLock();
    if (awaitingRearm) {
      statusText.textContent = 'Rearmando · J' + slot;
      setUiPhase('rearming');
    } else {
      setUiPhase('active');
    }
  }

  function showBanner(text) {
    banner.textContent = text;
    banner.classList.remove('hidden');
  }

  function hideBanner() {
    banner.classList.add('hidden');
  }

  function stopPendingHeartbeat() {
    if (pendingHeartbeat) {
      clearInterval(pendingHeartbeat);
      pendingHeartbeat = null;
    }
  }

  function startPendingHeartbeat() {
    stopPendingHeartbeat();
    pendingHeartbeat = setInterval(() => {
      sendWire('heartbeat.ping', {});
    }, 4_000);
  }

  function emptyEdges() {
    const o = {};
    for (const k of EDGE_KEYS) o[k] = false;
    return o;
  }

  function emptyHeld() {
    const o = {};
    for (const k of HELD_KEYS) o[k] = false;
    return o;
  }

  function neutralFrame() {
    return { held: emptyHeld(), edges: emptyEdges() };
  }

  function flushSendQueue() {
    if (sending || !ws || ws.readyState !== WebSocket.OPEN || assignmentGeneration < 1) {
      rd()?.noteFlushBlock();
      rd()?.noteSendFail('flush_gate');
      return;
    }
    if (!slot) {
      rd()?.noteFlushBlock();
      rd()?.noteSendFail('flush_no_slot');
      return;
    }
    if (sendQueue.length === 0) return;
    if (ws.bufferedAmount > 16 * 1024) {
      sendQueue = sendQueue.slice(-2);
      rd()?.noteFlushBlock();
      rd()?.noteSendFail('flush_backpressure');
      return;
    }
    const frame = sendQueue.shift();
    sending = true;
    if (
      !sendWire('input.frame', {
        assignmentGeneration: assignmentGeneration,
        seq: frame.seq,
        held: frame.held,
        edges: frame.edges,
      })
    ) {
      sendQueue.unshift(frame);
    }
    sending = false;
  }

  function queueFrame(edgeBurst) {
    if (!ws || ws.readyState !== WebSocket.OPEN || assignmentGeneration < 1 || !slot) {
      rd()?.noteQueueBlock('gate');
      return;
    }
    if (awaitingRearm) {
      const n = neutralFrame();
      const allNeutral =
        !Object.values(edgeBurst || {}).some(Boolean) &&
        !Object.values(held).some(Boolean);
      if (!allNeutral) {
        rd()?.noteQueueBlock('rearm');
        return;
      }
      seq += 1;
      sendQueue.push({ seq, held: n.held, edges: n.edges });
      awaitingRearm = false;
      syncDiagState();
      flushSendQueue();
      if (appRoot && appRoot.dataset.ui === 'rearming') {
        setUiPhase('active');
        statusText.textContent = slot ? 'Controle ativo · J' + slot : 'Controle ativo';
      }
      return;
    }
    seq += 1;
    const edgePayload = emptyEdges();
    if (edgeBurst) {
      for (const k of EDGE_KEYS) {
        if (edgeBurst[k]) edgePayload[k] = true;
      }
    }
    sendQueue.push({ seq, held: { ...held }, edges: edgePayload });
    rd()?.noteQueuePush(sendQueue.length);
    flushSendQueue();
  }

  function periodicSync() {
    if (!ws || ws.readyState !== WebSocket.OPEN || assignmentGeneration < 1 || !slot || awaitingRearm) return;
    rd()?.notePeriodicSync();
    queueFrame(null);
  }

  function applyVisual() {
    document.querySelectorAll('[data-held]').forEach((el) => {
      const k = el.getAttribute('data-held');
      if (k === 'block') el.classList.toggle('active', held.block);
      else if (k === 'special3Held') el.classList.toggle('active', held.special3Held);
      else el.classList.toggle('active', held[k]);
    });
  }

  function pointerDown(el, pid) {
    const heldKey = el.getAttribute('data-held');
    const edgeKey = el.getAttribute('data-edge');
    rd()?.notePointer('down', (heldKey || '') + (edgeKey ? '/' + edgeKey : ''));
    pointers.set(pid, { el, heldKey, edgeKey });
    if (heldKey) {
      held[heldKey === 'special3Held' ? 'special3Held' : heldKey] = true;
      applyVisual();
      queueFrame(null);
    }
    if (edgeKey) {
      const burst = emptyEdges();
      burst[edgeKey] = true;
      if (edgeKey === 'special3Pressed') held.special3Held = true;
      queueFrame(burst);
      applyVisual();
    }
  }

  function pointerUp(pid) {
    const rec = pointers.get(pid);
    if (!rec) return;
    rd()?.notePointer('up', (rec.heldKey || '') + (rec.edgeKey ? '/' + rec.edgeKey : ''));
    pointers.delete(pid);
    if (rec.heldKey) {
      held[rec.heldKey === 'special3Held' ? 'special3Held' : rec.heldKey] = false;
      applyVisual();
      queueFrame(null);
    }
    if (rec.edgeKey === 'special3Pressed' && ![...pointers.values()].some((p) => p.heldKey === 'special3Held')) {
      held.special3Held = false;
      applyVisual();
      queueFrame(null);
    }
  }

  function bindControl(el) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      pointerDown(el, e.pointerId);
    });
    el.addEventListener('pointerup', (e) => {
      e.preventDefault();
      pointerUp(e.pointerId);
    });
    el.addEventListener('pointercancel', (e) => {
      rd()?.notePointer('cancel', String(e.pointerId));
      pointerUp(e.pointerId);
    });
    el.addEventListener('lostpointercapture', (e) => pointerUp(e.pointerId));
  }

  const controlButtons = document.querySelectorAll('#controls button');
  controlButtons.forEach(bindControl);
  const diagPanel = $('mobile-diag-panel');
  if (typeof MobileRuntimeDiag !== 'undefined' && MobileRuntimeDiag.init(diagPanel)) {
    MobileRuntimeDiag.setBindings(controlButtons.length, controlButtons.length);
  }

  function resetInputState() {
    for (const k of HELD_KEYS) held[k] = false;
    seq = 0;
    awaitingRearm = true;
    lastHeldJson = '';
    sendQueue = [];
    applyVisual();
  }

  function onMessage(ev) {
    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }
    switch (msg.type) {
      case 'pair.pending':
        statusText.textContent = 'Aguardando aprovação do host';
        setUiPhase('pairing');
        setConn(true, true);
        startPendingHeartbeat();
        break;
      case 'pair.accepted':
        stopPendingHeartbeat();
        pairInFlight = false;
        if (msg.payload && msg.payload.remoteSessionId) {
          remoteSessionId = String(msg.payload.remoteSessionId);
        }
        setDiag('rx pair.accepted');
        statusText.textContent = 'Pareado';
        setUiPhase('assign');
        setConn(true, false);
        break;
      case 'pair.rejected': {
        const reason = msg.payload && (msg.payload.reason || msg.payload.errorCode);
        const text = userMessageForPair(reason, msg.payload && msg.payload.errorCode);
        pairInFlight = false;
        stopPendingHeartbeat();
        setDiag('pair.rejected reason=' + (reason || ''));
        pairMsg.textContent = text;
        showBanner(text);
        statusText.textContent = 'Pareamento falhou';
        setUiPhase('disconnected');
        setConn(true, true);
        break;
      }
      case 'assign.confirmed':
        setDiag('rx assign.confirmed slot=' + msg.payload.slot);
        applyAssignConfirmed(msg.payload || {});
        break;
      case 'session.recover.accepted':
        recoverInFlight = false;
        if (msg.payload && msg.payload.recoveryCredential) {
          recoveryCredential = String(msg.payload.recoveryCredential);
        }
        if (typeof msg.payload.reservedUntil === 'number') {
          recoveryReservedUntil = Number(msg.payload.reservedUntil);
        }
        persistRecoveryBundle();
        setDiag('rx session.recover.accepted');
        break;
      case 'session.recover.rejected': {
        recoverInFlight = false;
        const code = msg.payload && (msg.payload.errorCode || msg.payload.reason);
        rd()?.noteServerError(code);
        if (code === 'RECOVERY_EXPIRED' || code === 'EXPIRED') {
          clearRecoveryBundle();
          setUiPhase('lost');
          showBanner('Sessão expirada — gere um novo pareamento.');
          return;
        }
        scheduleRecoverAttempt();
        break;
      }
      case 'session.expired':
        clearRecoveryBundle();
        hadCombatControl = false;
        teardownWsHandlers();
        releaseWakeLock();
        resetInputState();
        showBanner('Sessão revogada ou expirada.');
        statusText.textContent = 'Sessão encerrada';
        setUiPhase('disconnected');
        break;
      case 'assign.revoked':
        slot = null;
        assignmentGeneration = 0;
        hadCombatControl = false;
        clearRecoveryBundle();
        slotBadge.classList.add('hidden');
        resetInputState();
        setUiPhase('assign');
        showBanner('Atribuição revogada');
        break;
      case 'input.suspended':
        resetInputState();
        showBanner('Entrada suspensa — solte todos os botões para rearmar');
        statusText.textContent = 'Rearme necessário';
        setConn(true, true);
        break;
      case 'session.close': {
        const reason = msg.payload && msg.payload.reason;
        resetInputState();
        if (reason === 'expired' || reason === 'revoked') {
          clearRecoveryBundle();
          showBanner('Sessão encerrada pelo host.');
          setUiPhase('disconnected');
        } else if (remoteSessionId && recoveryCredential) {
          beginAutoRecovery();
        } else {
          showBanner('Conexão encerrada pelo servidor');
          setUiPhase(hadCombatControl ? 'lost' : 'disconnected');
        }
        statusText.textContent = 'Conexão perdida';
        setConn(false, false);
        break;
      }
      case 'error': {
        const code = msg.payload && msg.payload.code;
        const text = userMessageForError(code);
        if (pairInFlight) {
          pairMsg.textContent = text;
          pairInFlight = false;
        }
        setDiag('error code=' + (code || ''));
        rd()?.noteServerError(code);
        showBanner(text);
        break;
      }
      default:
        break;
    }
  }

  function connectAndPair() {
    const code = $('pair-code').value.trim();
    const label = $('device-label').value.trim() || 'Celular';
    if (!code) {
      pairMsg.textContent = 'Informe o código.';
      return;
    }
    pairMsg.textContent = '';
    lastPairCode = code;
    lastDeviceLabel = label;
    const endpoint = wsUrl();
    setDiag('');
    setUiPhase('connecting');
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.close();
      } catch (_) {
        /* ignore */
      }
    }
    ws = new WebSocket(endpoint);
    pairInFlight = true;
    statusText.textContent = 'Conectando…';
    setConn(false, false);
    ws.addEventListener('open', () => {
      syncDiagState();
      setDiag('ws.open');
      statusText.textContent = 'Validando autorização…';
      setConn(true, true);
      if (!sendWire('pair.request', { pairCode: code, deviceLabel: label })) {
        pairInFlight = false;
      }
    });
    ws.addEventListener('message', onMessage);
    ws.addEventListener('error', () => {
      const text = 'Falha na conexão WebSocket. Confira Wi‑Fi, firewall (porta 3001) e o endereço.';
      if (pairInFlight) pairMsg.textContent = text;
      setDiag('ws.error');
      showBanner(text);
      statusText.textContent = 'Falha de conexão';
    });
    ws.addEventListener('close', (ev) => {
      teardownWsHandlers();
      pairInFlight = false;
      statusText.textContent = 'Desconectado';
      setConn(false, false);
      releaseWakeLock();
      const reason = ev.reason ? String(ev.reason) : '';
      setDiag('ws.close code=' + ev.code + ' reason=' + reason);
      rd()?.noteWsClose(ev.code, reason);
      syncDiagState();
      if (hadCombatControl && remoteSessionId && recoveryCredential && reason !== 'superseded') {
        if (!recoveryReservedUntil) recoveryReservedUntil = Date.now() + 120000;
        persistRecoveryBundle();
        beginAutoRecovery();
        return;
      }
      if (ev.code !== 1000 && ev.code !== 1001) {
        const hint = closeReasonUserHint(ev.code, reason);
        if (hadCombatControl) {
          const lostText = $('lost-text');
          if (lostText) lostText.textContent = hint + (reason ? ' (' + reason + ')' : '');
          showBanner(hint);
        } else if (!pairMsg.textContent || pairMsg.textContent.indexOf('Conexão encerrada') === 0) {
          pairMsg.textContent = hint + (reason ? ' (' + reason + ')' : '');
        }
      }
      if (hadCombatControl) setUiPhase('lost');
      else setUiPhase('disconnected');
    });
    if (!syncTimer) syncTimer = setInterval(periodicSync, 100);
  }

  function applyPrefillPairCode() {
    const hash = (location.hash || '').replace(/^#/, '');
    const hashParams = new URLSearchParams(hash.includes('=') ? hash : `pair=${hash}`);
    const fromHash = hashParams.get('pair') || hashParams.get('pairCode');
    const fromQuery =
      new URLSearchParams(location.search).get('pair') ||
      new URLSearchParams(location.search).get('pairCode');
    const code = (fromHash || fromQuery || '').trim();
    if (code) {
      $('pair-code').value = code;
      $('pair-msg').textContent = 'Código recebido. Toque em Conectar.';
    }
  }

  applyPrefillPairCode();
  $('btn-pair').addEventListener('click', connectAndPair);
  if (btnReconnect) {
    btnReconnect.addEventListener('click', () => {
      if (remoteSessionId && recoveryCredential) {
        reconnectAttempt = 0;
        beginAutoRecovery();
        return;
      }
      if (lastPairCode) $('pair-code').value = lastPairCode;
      if ($('device-label')) $('device-label').value = lastDeviceLabel;
      connectAndPair();
    });
  }
  if (btnRecoverNow) {
    btnRecoverNow.addEventListener('click', () => {
      clearReconnectTimer();
      reconnectAttempt = 0;
      attemptSessionRecover();
    });
  }
  if (btnRecoverCancel) {
    btnRecoverCancel.addEventListener('click', () => {
      clearReconnectTimer();
      clearRecoverCountdown();
      recoverInFlight = false;
      clearRecoveryBundle();
      hadCombatControl = false;
      setUiPhase('disconnected');
      showBanner('Pareamento cancelado — informe o código para conectar de novo.');
    });
  }
  if (btnFullscreen) {
    btnFullscreen.addEventListener('click', () => {
      const el = document.documentElement;
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (!req) return;
      Promise.resolve(req.call(el)).catch(() => {});
    });
  }
  window.addEventListener('resize', updateOrientationHint);
  window.addEventListener('orientationchange', updateOrientationHint);
  if (loadRecoveryBundle() && recoveryCredential) {
    hadCombatControl = true;
    recoveryReservedUntil = recoveryReservedUntil || Date.now() + 120000;
    persistRecoveryBundle();
    beginAutoRecovery();
  } else {
    setUiPhase('disconnected');
  }

  window.addEventListener('blur', () => {
    for (const pid of [...pointers.keys()]) pointerUp(pid);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') {
      for (const pid of [...pointers.keys()]) pointerUp(pid);
      releaseWakeLock();
    } else if (appRoot && appRoot.dataset.ui === 'active') {
      void acquireWakeLock();
    }
    if (document.visibilityState === 'visible' && remoteSessionId && recoveryCredential && !recoverInFlight) {
      if (!ws || ws.readyState !== WebSocket.OPEN) beginAutoRecovery();
    }
  });
  window.addEventListener('pageshow', () => {
    if (remoteSessionId && recoveryCredential && (!ws || ws.readyState !== WebSocket.OPEN)) {
      beginAutoRecovery();
    }
  });
  window.addEventListener('pagehide', () => {
    for (const pid of [...pointers.keys()]) pointerUp(pid);
    releaseWakeLock();
    ws?.close();
  });

  if (typeof window !== 'undefined') {
    window.__loaMobileClientInspect = function () {
      syncDiagState();
      return typeof MobileRuntimeDiag !== 'undefined' ? MobileRuntimeDiag.snapshot() : { enabled: false };
    };
  }
})();