import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Gamepad2, Keyboard, Smartphone } from 'lucide-react';
import { getMobileHostSession } from '../game/input/mobile/mobileHostSession';
import {
  buildPairQrUrl,
  fetchMobileBootstrap,
  getMobileServiceAvailability,
  type MobileBootstrapPayload,
} from '../game/input/mobile/mobileBootstrap';
import type { MobileHostPublicState, PlayerSlot } from '../game/input/mobile/types';
import type { MobileSetupSnapshot, PhoneCountMode } from '../game/input/mobile/mobileSetupFlow';
import type { CombatInputRouter } from '../game/input/combatInputRouter';
import type { GameMode } from '../game/types';
import { isForbiddenNavigationScheme, parseHttpUrl, parseWebSocketUrl } from '../game/input/mobile/safeUrl';
import { pairDisplayFromHostState, secondsRemaining, type PairDisplayState } from '../game/input/mobile/pairDisplay';

export interface MobileControlSettingsProps {
  mode: GameMode;
  router: CombatInputRouter | null;
  allowAssignment: boolean;
  compact?: boolean;
}

type InputTab = 'keyboard' | 'gamepad' | 'mobile';

export function MobileControlSettings({ mode, router, allowAssignment, compact }: MobileControlSettingsProps) {
  const session = getMobileHostSession();
  const [tab, setTab] = useState<InputTab>('mobile');
  const [state, setState] = useState<MobileHostPublicState>(() => session.client.getState());
  const [bootstrap, setBootstrap] = useState<MobileBootstrapPayload | null>(null);
  const [availability, setAvailability] = useState(getMobileServiceAvailability());
  const [autoTried, setAutoTried] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [pairDisplay, setPairDisplay] = useState<PairDisplayState | null>(null);
  const [pairTick, setPairTick] = useState(() => Date.now());
  const [selectedLan, setSelectedLan] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [manualWs, setManualWs] = useState('');
  const [manualHttp, setManualHttp] = useState('');
  const [manualCredential, setManualCredential] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [setupSnap, setSetupSnap] = useState<MobileSetupSnapshot>(() => session.setup.getSnapshot());
  const [phoneCount, setPhoneCount] = useState<PhoneCountMode>(1);
  const [onePhoneSlot, setOnePhoneSlot] = useState<PlayerSlot>(1);

  useEffect(() => session.client.subscribe(setState), [session]);
  useEffect(() => session.subscribeSetup(setSetupSnap), [session]);

  useEffect(() => {
    session.configurePhoneCount(phoneCount, mode === 'arcade');
  }, [phoneCount, mode, session]);

  useEffect(() => {
    if (mode === 'arcade' && onePhoneSlot === 2) setOnePhoneSlot(1);
  }, [mode, onePhoneSlot]);

  useEffect(() => {
    let cancelled = false;
    fetchMobileBootstrap().then((b) => {
      if (cancelled) return;
      setBootstrap(b);
      setAvailability(getMobileServiceAvailability());
      if (b?.lanIPv4) setSelectedLan(b.lanIPv4);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (autoTried || availability !== 'available') return;
    if (state.phase !== 'disconnected' && state.phase !== 'error') return;
    setAutoTried(true);
    void session.autoConnectOnceFromBootstrap();
  }, [autoTried, availability, session, state.phase]);

  useEffect(() => {
    const next = pairDisplayFromHostState(state.pairCode, state.pairExpiresAt);
    if (next) setPairDisplay(next);
    else if (!state.pairCode && state.phase !== 'authenticated') {
      setPairDisplay(null);
    }
  }, [state.pairCode, state.pairExpiresAt, state.phase]);

  useEffect(() => {
    if (state.phase === 'disconnected' || state.phase === 'error') {
      setPairDisplay(null);
      setQrDataUrl(null);
    }
  }, [state.phase]);

  useEffect(() => {
    if (!pairDisplay) return;
    const id = window.setInterval(() => setPairTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [pairDisplay]);

  useEffect(() => {
    if (!pairDisplay) return;
    if (pairDisplay.expiresAtMs <= pairTick) {
      setPairDisplay(null);
      setQrDataUrl(null);
    }
  }, [pairDisplay, pairTick]);

  const mobilePageBase =
    selectedLan && bootstrap?.mobilePageLanUrl
      ? bootstrap.mobilePageLanUrl.replace(bootstrap.lanIPv4 ?? '', selectedLan)
      : bootstrap?.mobilePageLanUrl ?? bootstrap?.mobilePageLoopbackUrl ?? null;

  useEffect(() => {
    const pairCode = pairDisplay?.pairCode ?? null;
    const url = mobilePageBase && pairCode ? buildPairQrUrl(mobilePageBase, pairCode) : null;
    if (!url || isForbiddenNavigationScheme(url)) {
      if (!pairDisplay) setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(url, { margin: 1, width: compact ? 160 : 220 })
      .then((data) => {
        if (!cancelled) setQrDataUrl(data);
      })
      .catch(() => {
        if (!cancelled && !pairDisplay) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [pairDisplay?.pairCode, mobilePageBase, compact, pairDisplay]);

  const pairExpired = pairDisplay !== null && pairDisplay.expiresAtMs <= pairTick;
  const pairSecondsLeft = pairDisplay ? secondsRemaining(pairDisplay.expiresAtMs, pairTick) : 0;
  const activeStepSlot: PlayerSlot =
    phoneCount === 2 ? (setupSnap.stepIndex === 0 ? 1 : 2) : onePhoneSlot;
  const authSlot = state.pairAuthorizedSlot ?? activeStepSlot;

  const startPairing = () => {
    void session.beginPairingStep(activeStepSlot);
  };

  const assign = useCallback(
    (remoteSessionId: string, slot: PlayerSlot) => {
      session.client.assignSlot(remoteSessionId, slot);
    },
    [session]
  );

  useEffect(() => {
    if (!router) return;
    return session.client.subscribe((snap) => {
      for (const ctrl of snap.controllers) {
        if (ctrl.slot && ctrl.assignmentGeneration > 0) {
          router.applyMobileAssignment(ctrl.slot, ctrl.remoteSessionId, ctrl.assignmentGeneration);
        }
      }
    });
  }, [router, session]);

  const connectAdvanced = () => {
    setUrlError(null);
    if (isForbiddenNavigationScheme(manualWs) || isForbiddenNavigationScheme(manualHttp)) {
      setUrlError('URLs file:/// não são permitidas (use http:// ou ws://).');
      return;
    }
    const ws = parseWebSocketUrl(manualWs);
    const http = parseHttpUrl(manualHttp);
    if (!ws || !http) {
      setUrlError('Endereços WebSocket ou HTTP inválidos.');
      return;
    }
    session.connect(ws.toString(), manualCredential.trim(), http.toString());
  };

  const lanChoices = bootstrap?.lanIPv4 ? [bootstrap.lanIPv4] : [];

  return (
    <div className={compact ? 'text-xs' : 'text-sm'}>
      <div className="flex flex-wrap gap-2 mb-3">
        <button
          type="button"
          onClick={() => setTab('keyboard')}
          className={`px-2 py-1 border cursor-pointer flex items-center gap-1 ${tab === 'keyboard' ? 'border-amber-400 text-amber-200' : 'border-[#493769]'}`}
        >
          <Keyboard className="w-3.5 h-3.5" /> Teclado
        </button>
        <button
          type="button"
          onClick={() => setTab('gamepad')}
          className={`px-2 py-1 border cursor-pointer flex items-center gap-1 ${tab === 'gamepad' ? 'border-amber-400 text-amber-200' : 'border-[#493769]'}`}
        >
          <Gamepad2 className="w-3.5 h-3.5" /> USB / Bluetooth
        </button>
        <button
          type="button"
          onClick={() => setTab('mobile')}
          className={`px-2 py-1 border cursor-pointer flex items-center gap-1 ${tab === 'mobile' ? 'border-violet-400 text-violet-200' : 'border-[#493769]'}`}
        >
          <Smartphone className="w-3.5 h-3.5" /> Celular
        </button>
      </div>

      {tab === 'keyboard' && (
        <p className="text-slate-400">
          Jogador 1: WASD, FGHR… · Jogador 2: setas (modo 2P). Pause: Esc / P. Configure antes da partida ou recupere na pausa.
        </p>
      )}

      {tab === 'gamepad' && (
        <p className="text-slate-400">
          Conecte o gamepad antes da luta. Atribua e calibre no menu de <strong className="text-slate-200">pausa</strong> durante o combate.
        </p>
      )}

      {tab === 'mobile' && (
        <>
          <p className="text-slate-400 mb-2">
            Servidor:{' '}
            <span className="text-slate-200">
              {availability === 'available'
                ? 'disponível (dev local)'
                : availability === 'unavailable'
                  ? 'indisponível neste ambiente'
                  : 'verificando…'}
            </span>
            {state.phase !== 'disconnected' ? ` · host: ${state.phase}` : null}
          </p>

          {availability === 'unavailable' && (
            <p className="text-slate-500 mb-2 border border-[#3c2d57] p-2 rounded">
              Em hospedagem estática (ex.: Netlify) o controle mobile local não está ativo. Use teclado ou gamepad. Para LAN, execute{' '}
              <code className="text-violet-300">npm run play</code> no computador do professor.
            </p>
          )}

          {availability === 'available' && (
            <>
              <div className="mb-3 border border-[#3c2d57] rounded p-2 space-y-2">
                <p className="text-violet-200 text-xs uppercase tracking-wide">Quantos celulares?</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={`px-2 py-1 border cursor-pointer ${phoneCount === 1 ? 'border-violet-400 text-violet-100' : 'border-[#493769]'}`}
                    onClick={() => setPhoneCount(1)}
                  >
                    1 celular
                  </button>
                  {mode !== 'arcade' && (
                    <button
                      type="button"
                      className={`px-2 py-1 border cursor-pointer ${phoneCount === 2 ? 'border-violet-400 text-violet-100' : 'border-[#493769]'}`}
                      onClick={() => setPhoneCount(2)}
                    >
                      2 celulares
                    </button>
                  )}
                </div>
                {phoneCount === 1 && mode !== 'arcade' && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={`px-2 py-1 border cursor-pointer ${onePhoneSlot === 1 ? 'border-amber-400' : 'border-[#493769]'}`}
                      onClick={() => {
                        session.setOnePhoneSlot(1);
                        setOnePhoneSlot(1);
                      }}
                    >
                      Player 1
                    </button>
                    <button
                      type="button"
                      className={`px-2 py-1 border cursor-pointer ${onePhoneSlot === 2 ? 'border-amber-400' : 'border-[#493769]'}`}
                      onClick={() => {
                        session.setOnePhoneSlot(2);
                        setOnePhoneSlot(2);
                      }}
                    >
                      Player 2
                    </button>
                  </div>
                )}
                {phoneCount === 2 && (
                  <p className="text-slate-500 text-xs">
                    Etapa atual:{' '}
                    <span className="text-amber-200">
                      P{activeStepSlot}
                      {setupSnap.p1 === 'connected' ? ' · P1 conectado' : ''}
                    </span>
                  </p>
                )}
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <p className="border border-[#493769] p-1 rounded">
                    P1: <span className="text-slate-200">{setupSnap.p1}</span>
                  </p>
                  {mode !== 'arcade' && (
                    <p className="border border-[#493769] p-1 rounded">
                      P2: <span className="text-slate-200">{setupSnap.p2}</span>
                    </p>
                  )}
                </div>
                {setupSnap.lastMessage && (
                  <p className="text-slate-400 text-xs">{setupSnap.lastMessage}</p>
                )}
              </div>

              <div className="flex flex-wrap gap-2 mb-2">
                {(state.phase === 'disconnected' || state.phase === 'error') && (
                  <button
                    type="button"
                    className="px-3 py-1 border border-violet-500 bg-violet-900/40 cursor-pointer"
                    onClick={() => void session.autoConnectFromBootstrap()}
                  >
                    Conectar automaticamente
                  </button>
                )}
                {state.phase === 'authenticated' && (
                  <>
                    <button
                      type="button"
                      className="px-3 py-1 border border-amber-500 cursor-pointer"
                      onClick={startPairing}
                    >
                      {pairDisplay ? `Novo QR (P${activeStepSlot})` : `Gerar QR · P${activeStepSlot}`}
                    </button>
                    {pairDisplay && (
                      <button
                        type="button"
                        className="px-3 py-1 border border-[#493769] cursor-pointer"
                        onClick={() => session.cancelPairingStep()}
                      >
                        Cancelar etapa
                      </button>
                    )}
                  </>
                )}
                {state.phase !== 'disconnected' && (
                  <button type="button" className="px-3 py-1 border border-[#493769] cursor-pointer" onClick={() => session.disconnect()}>
                    Desconectar host
                  </button>
                )}
              </div>

              {lanChoices.length > 1 && (
                <label className="block mb-2">
                  Interface de rede
                  <select
                    className="w-full mt-1 bg-[#1a1327] border border-[#493769] rounded px-2 py-1"
                    value={selectedLan ?? ''}
                    onChange={(e) => setSelectedLan(e.target.value || null)}
                  >
                    {lanChoices.map((ip) => (
                      <option key={ip} value={ip}>
                        {ip}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {state.lastError && (
                <p className="mb-2 text-rose-300 text-xs border border-rose-900/50 p-2 rounded">{state.lastError}</p>
              )}

              {pairDisplay && !pairExpired && (
                <>
                  {qrDataUrl && (
                    <div className="mb-3 flex flex-col items-center gap-1">
                      <img src={qrDataUrl} alt="QR Code para página mobile" className="bg-white p-1 rounded" />
                      <p className="text-slate-500 text-center">
                        Escaneie para abrir o controle · válido por{' '}
                        <span className="text-amber-200">{pairSecondsLeft}s</span>
                      </p>
                      <p className="text-violet-200 text-center">
                        Autorização automática para <span className="text-amber-200">P{authSlot}</span>
                      </p>
                      <p className="text-slate-500 text-center">
                        {setupSnap.phase === 'assigning' || setupSnap.phase === 'approving'
                          ? 'Atribuindo jogador…'
                          : setupSnap.phase === 'connected'
                            ? 'Conectado — aguarde confirmação no celular.'
                            : 'Aguardando celular (pareamento automático ao conectar).'}
                      </p>
                    </div>
                  )}
                  <p className="mb-2 text-amber-200 font-mono text-lg tracking-widest text-center">
                    Código: {pairDisplay.pairCode}
                  </p>
                </>
              )}

              {pairDisplay && pairExpired && (
                <p className="mb-2 text-amber-400 text-center border border-amber-800/50 p-2 rounded">
                  Código expirado — gere um novo código para parear.
                </p>
              )}

              {mobilePageBase && parseHttpUrl(mobilePageBase) && (
                <p className="mb-2 text-slate-400 break-all">
                  Endereço:{' '}
                  <span className="text-slate-200 select-all">{mobilePageBase}</span>
                </p>
              )}


              <ul className="space-y-2 mb-3">
                {state.controllers.map((c) => (
                  <li key={c.remoteSessionId} className="border border-[#3c2d57] p-2 rounded">
                    <span>
                      {c.deviceLabel} · {c.slot ? `P${c.slot}` : 'aguardando slot'}
                      {!c.transportConnected && c.recoveryReservedUntilMs
                        ? ' · aguardando reconexão'
                        : c.transportConnected
                          ? ' · conectado'
                          : ''}
                      {c.suspended ? ' · rearme' : ''}
                    </span>
                    <div className="flex flex-wrap gap-1 mt-1">
                      <button type="button" disabled={!allowAssignment} className="px-2 py-0.5 border border-[#493769] disabled:opacity-40 cursor-pointer" onClick={() => assign(c.remoteSessionId, 1)}>
                        P1
                      </button>
                      {mode !== 'arcade' && (
                        <button type="button" disabled={!allowAssignment} className="px-2 py-0.5 border border-[#493769] disabled:opacity-40 cursor-pointer" onClick={() => assign(c.remoteSessionId, 2)}>
                          P2
                        </button>
                      )}
                      <button
                        type="button"
                        className="px-2 py-0.5 border border-rose-800 cursor-pointer"
                        onClick={() => {
                          session.client.revoke(c.remoteSessionId);
                          if (c.slot) router?.releaseMobileSlot(c.slot);
                        }}
                      >
                        Revogar
                      </button>
                      {c.slot && (
                        <button
                          type="button"
                          className="px-2 py-0.5 border border-amber-700 cursor-pointer"
                          onClick={() => {
                            session.client.revoke(c.remoteSessionId);
                            router?.releaseMobileSlot(c.slot!);
                            router?.assignKeyboard(c.slot!);
                          }}
                        >
                          Voltar ao teclado
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}

          <button type="button" className="text-violet-300 underline text-xs mb-2 cursor-pointer" onClick={() => setShowAdvanced((v) => !v)}>
            {showAdvanced ? 'Ocultar' : 'Mostrar'} configurações avançadas
          </button>
          {showAdvanced && (
            <div className="border border-[#3c2d57] p-2 rounded space-y-2">
              <p className="text-slate-500 text-xs">Fallback manual — somente se o bootstrap automático falhar. Nunca use file:///.</p>
              <input className="w-full px-2 py-1 bg-[#1a1327] border border-[#493769] rounded" placeholder="ws://127.0.0.1:3001/ws" value={manualWs} onChange={(e) => setManualWs(e.target.value)} />
              <input className="w-full px-2 py-1 bg-[#1a1327] border border-[#493769] rounded" placeholder="http://192.168.x.x:3001/mobile/" value={manualHttp} onChange={(e) => setManualHttp(e.target.value)} />
              <input type="password" className="w-full px-2 py-1 bg-[#1a1327] border border-[#493769] rounded" placeholder="Credencial admin (operador)" value={manualCredential} onChange={(e) => setManualCredential(e.target.value)} />
              {urlError && <p className="text-rose-300 text-xs">{urlError}</p>}
              <button type="button" className="px-2 py-1 border border-violet-600 cursor-pointer" onClick={connectAdvanced}>
                Conectar manualmente
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}