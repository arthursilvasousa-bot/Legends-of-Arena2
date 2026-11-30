import { useCallback, useEffect, useRef, useState } from 'react';
import { Gamepad2, RotateCcw, Shield, Trophy, Users } from 'lucide-react';
import { soundEngine } from '../game/audio';
import {
  computeAiInputs,
  createEmptyInput,
  createMatchState,
  stepMatch,
} from '../game/combatEngine';
import {
  formatMatchTimer,
  getEnergyFillPercent,
  getHealthColorTier,
  getHealthFillPercent,
  isCriticalHealth,
  isEnergyFull,
} from '../game/combatHudHelpers';
import { elfSpriteCache } from '../game/elfSpritesLoader';
import { minotaurSpriteCache } from '../game/minotaurSpritesLoader';
import { necromancerSpriteCache } from '../game/necromancerSpritesLoader';
import { ninjaSpriteCache } from '../game/ninjaSpritesLoader';
import { priestSpriteCache } from '../game/priestSpritesLoader';
import { trollSpriteCache } from '../game/trollSpritesLoader';
import { jaylonSpriteCache } from '../game/jaylonSpritesLoader';
import { teslaSpriteCache } from '../game/teslaSpritesLoader';
import { beelzebuSpriteCache } from '../game/beelzebuSpritesLoader';
import { donoSpriteCache } from '../game/donoSpritesLoader';
import { ADAO_SPECIAL3_CHARGE_DURATION } from '../game/adaoAnimator';
import { adaoSpriteCache } from '../game/adaoSpritesLoader';
import { jackSpriteCache } from '../game/jackSpritesLoader';
import { ensureElvenForestAssets, ensureFavelaAssets, renderArena } from '../game/pixelArenas';
import { renderParticles, renderProjectilesAndHazards } from '../game/pixelEffects';
import { renderFighter } from '../game/pixelSprites';
import { ARENAS, CHARACTERS, STAGE_HEIGHT, STAGE_WIDTH } from '../game/roster';
import { ArenaId, CharacterId, Difficulty, GameMode, InputState, MatchState } from '../game/types';
import {
  CombatInputRouter,
  applyKeyboardKeyDown,
  getInstalledInputRuntime,
  loadInputPreferences,
  setSlotInputModePreference,
  type CombatInputRouterPublicView,
  type DeviceRegistryView,
  type KeyboardQueues,
} from '../game/input';
import { CombatHud, type CombatHudSnapshot } from './CombatHud';
import { PixelPortrait } from './PixelPortrait';
import { GamepadConfigPanel } from './GamepadConfigPanel';
import { MobileHostPanel } from './MobileHostPanel';
import { getMobileHostSession } from '../game/input/mobile/mobileHostSession';
import { registerCombatRouterForInspect } from '../game/input/mobile/mobileHostInspect';
import { bindCombatInputRouterForMobileHost } from '../game/input/mobile/mobileHostAppBinding';
import type { DeviceSessionRecord } from '../game/input/types';
import { useNavigationSurface } from '../game/navigation';
import type { NavDirection } from '../game/navigation';

function isP1MovementCode(code: string): boolean {
  return code === 'KeyA' || code === 'KeyD' || code === 'KeyW' || code === 'KeyS' || code === 'KeyH' || code === 'KeyY';
}

function isP1ActionCode(code: string, mode: GameMode): boolean {
  if (code === 'KeyF' || code === 'KeyG' || code === 'KeyE' || code === 'KeyR' || code === 'KeyT' || code === 'KeyU') return true;
  if (mode === 'arcade' && /^Digit[1-4]$/.test(code)) return true;
  if (mode === 'arcade' && /^Numpad[1-4]$/.test(code)) return true;
  return false;
}

function isP2MovementCode(code: string): boolean {
  return (
    code === 'ArrowLeft' ||
    code === 'ArrowRight' ||
    code === 'ArrowUp' ||
    code === 'ArrowDown' ||
    code === 'Digit3' ||
    code === 'Numpad3' ||
    code === 'Digit6' ||
    code === 'Numpad6'
  );
}

function isP2ActionCode(code: string): boolean {
  return /^Digit[0-7]$/.test(code) || /^Numpad[0-7]$/.test(code);
}

interface FightArenaProps {
  mode: GameMode;
  difficulty: Difficulty;
  p1Char: CharacterId;
  p2Char: CharacterId;
  arenaId: ArenaId;
  arcadeStage: number;
  arcadeTotalStages: number;
  muted: boolean;
  particlesEnabled?: boolean;
  visualEffectsEnabled?: boolean;
  tournamentActive?: boolean;
  onToggleMute: () => void;
  onPauseChange: (paused: boolean) => void;
  onMatchOver: (winnerSlot: 1 | 2, scoreLabel?: string) => void;
  onNextArcadeOpponent: () => void;
  onReturnToTournament?: () => void;
  onGoToSelect: () => void;
  onGoToTitle: () => void;
}

export function FightArena({
  mode,
  difficulty,
  p1Char,
  p2Char,
  arenaId,
  arcadeStage,
  arcadeTotalStages,
  muted,
  particlesEnabled = true,
  visualEffectsEnabled = true,
  tournamentActive = false,
  onToggleMute,
  onPauseChange,
  onMatchOver,
  onNextArcadeOpponent,
  onReturnToTournament,
  onGoToSelect,
  onGoToTitle,
}: FightArenaProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const p1HpBarRef = useRef<HTMLDivElement | null>(null);
  const p1GhostBarRef = useRef<HTMLDivElement | null>(null);
  const p2HpBarRef = useRef<HTMLDivElement | null>(null);
  const p2GhostBarRef = useRef<HTMLDivElement | null>(null);
  const p1EnergyBarRef = useRef<HTMLDivElement | null>(null);
  const p2EnergyBarRef = useRef<HTMLDivElement | null>(null);
  const timerTextRef = useRef<HTMLDivElement | null>(null);

  const [isPaused, setIsPaused] = useState(false);
  const [pauseMenuIndex, setPauseMenuIndex] = useState(0);
  const [gameOverMenuIndex, setGameOverMenuIndex] = useState(0);
  const [showTouch, setShowTouch] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 920 || 'ontouchstart' in window;
  });

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth < 920) {
        setShowTouch(true);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const [hud, setHud] = useState<CombatHudSnapshot>({
    roundNumber: 1,
    roundPhase: 'intro',
    roundBannerText: 'ROUND 1',
    p1Rounds: 0,
    p2Rounds: 0,
    p1Combo: 0,
    p2Combo: 0,
    p1Energy: 50,
    p2Energy: 50,
    p1FurySec: 0,
    p1FuryCooldownSec: 0,
    p2FurySec: 0,
    p2FuryCooldownSec: 0,
    p1SpecialLockSec: 0,
    p2SpecialLockSec: 0,
    p1PoisonSec: 0,
    p2PoisonSec: 0,
    p1CageUses: 0,
    p2CageUses: 0,
    p1DonoAmmo: 5,
    p2DonoAmmo: 5,
    p1DonoReloadTenths: 0,
    p2DonoReloadTenths: 0,
    p1DonoCamoTenths: 0,
    p2DonoCamoTenths: 0,
    p1DonoSpeedTenths: 0,
    p2DonoSpeedTenths: 0,
    p1DonoEnergyFlash: false,
    p2DonoEnergyFlash: false,
    p1AdaoChargePct: 0,
    p2AdaoChargePct: 0,
    p1AdaoCopiedName: '',
    p2AdaoCopiedName: '',
    p1JackKnives: 0,
    p2JackKnives: 0,
    p1BleedSec: 0,
    p2BleedSec: 0,
    p1VulnerableSec: 0,
    p2VulnerableSec: 0,
    winnerSlot: null,
    p1Damage: 0,
    p2Damage: 0,
    p1MaxCombo: 0,
    p2MaxCombo: 0,
    elapsedTime: 0,
  });

  const matchRef = useRef<MatchState>(createMatchState(p1Char, p2Char, arenaId, mode, difficulty));
  const pausedRef = useRef(false);
  const particlesEnabledRef = useRef(particlesEnabled);
  particlesEnabledRef.current = particlesEnabled;
  const visualEffectsEnabledRef = useRef(visualEffectsEnabled);
  visualEffectsEnabledRef.current = visualEffectsEnabled;
  const heldCodesRef = useRef<Set<string>>(new Set());
  const keyboardQueuesRef = useRef<KeyboardQueues>({ p1: {}, p2: {} });
  const combatRouterRef = useRef<CombatInputRouter | null>(null);
  if (!combatRouterRef.current) {
    combatRouterRef.current = new CombatInputRouter({ mode });
  }
  const [controllerUi, setControllerUi] = useState<CombatInputRouterPublicView | null>(null);
  const [configSession, setConfigSession] = useState<DeviceSessionRecord | null>(null);
  const [p1GamepadActive, setP1GamepadActive] = useState(false);
  const touchHeldRef = useRef<{
    left: boolean;
    right: boolean;
    up: boolean;
    down: boolean;
    block: boolean;
    special3: boolean;
  }>({
    left: false,
    right: false,
    up: false,
    down: false,
    block: false,
    special3: false,
  });

  const refreshControllerUi = useCallback(() => {
    const router = combatRouterRef.current;
    const rt = getInstalledInputRuntime();
    setControllerUi(router?.getPublicView(rt?.getView()?.registry ?? null) ?? null);
  }, []);

  const tryAutoAssignGamepads = useCallback(
    (router: CombatInputRouter, reg: DeviceRegistryView | null | undefined, currentMode: GameMode) => {
      if (!reg || reg.apiStatus !== 'available') return false;
      const prefs = loadInputPreferences();
      const view = router.getPublicView(reg);
      const recoverySlots = new Set(view.recoveryPending.map((r) => r.slot));
      const candidateIds = view.availableSessions
        .filter((s) => s.profileAccepted)
        .map((s) => s.sessionId);
      if (candidateIds.length === 0) return false;

      let changed = false;
      const usedSessions = new Set<string>();
      const p1Current = router.getSlotAssignment(1);
      const p2Current = router.getSlotAssignment(2);
      if (p1Current.source === 'gamepad' && p1Current.sessionId) usedSessions.add(p1Current.sessionId);
      if (p2Current.source === 'gamepad' && p2Current.sessionId) usedSessions.add(p2Current.sessionId);

      const slots: (1 | 2)[] = currentMode === 'arcade' ? [1] : [1, 2];
      for (const slot of slots) {
        if (prefs.slotMode[slot] === 'keyboard') continue;
        if (recoverySlots.has(slot)) continue;
        const current = router.getSlotAssignment(slot);
        if (current.source !== 'keyboard') continue;
        const nextSession = candidateIds.find((id) => !usedSessions.has(id));
        if (!nextSession) continue;
        if (router.queueGamepadAssignment(slot, nextSession, reg) && router.confirmPendingAssignment(reg)) {
          usedSessions.add(nextSession);
          changed = true;
        }
      }

      if (changed) {
        heldCodesRef.current.clear();
        router.clearKeyboardQueues(keyboardQueuesRef.current);
        setP1GamepadActive(router.usesGamepad(1) || router.usesMobile(1));
      }
      return changed;
    },
    []
  );

  useEffect(() => {
    if (!isPaused) return;
    const session = getMobileHostSession();
    getInstalledInputRuntime()?.pollImmediate();
    refreshControllerUi();
    const unsubClient = session.client.subscribe(() => refreshControllerUi());
    return unsubClient;
  }, [isPaused, refreshControllerUi]);

  const syncPaused = useCallback(
    (next: boolean) => {
      const router = combatRouterRef.current;
      if (!next && router && !router.canResume()) {
        return;
      }
      router?.setAssignmentAllowed(next);
      if (next) {
        router?.onPause();
        router?.clearKeyboardQueues(keyboardQueuesRef.current);
        heldCodesRef.current.clear();
      } else if (router && !router.requestResume()) {
        return;
      }
      pausedRef.current = next;
      setIsPaused(next);
      onPauseChange(next);
      if (!next) {
        setConfigSession(null);
      }
      if (next) {
        const rt = getInstalledInputRuntime();
        rt?.pollImmediate();
        setControllerUi(router?.getPublicView(rt?.getView()?.registry ?? null) ?? null);
      }
    },
    [onPauseChange]
  );

  useEffect(() => {
    if (isPaused) setPauseMenuIndex(0);
  }, [isPaused]);

  useEffect(() => {
    combatRouterRef.current?.setMode(mode);
  }, [mode]);

  useEffect(() => {
    const rt = getInstalledInputRuntime();
    rt?.pollImmediate();
    const router = combatRouterRef.current;
    router?.attachToRuntime(rt);
    const session = getMobileHostSession();
    router?.attachMobileBridge(session.bridge);
    bindCombatInputRouterForMobileHost(router);
    registerCombatRouterForInspect(router);

    const buildSig = (reg: DeviceRegistryView | null | undefined): string => {
      if (!reg) return 'none';
      return `${reg.apiStatus}|${reg.connectedCount}|${reg.sessions
        .map((s) => `${s.sessionId}:${s.connectionState}:${s.mapping}:${s.latestSnapshot ? 1 : 0}`)
        .join(',')}`;
    };

    if (router && rt) {
      tryAutoAssignGamepads(router, rt.getView().registry, matchRef.current.mode);
      refreshControllerUi();
    }

    let lastTopologySig = buildSig(rt?.getView().registry);
    const unsubRuntime = rt?.subscribe(() => {
      const reg = rt.getView().registry;
      const sig = buildSig(reg);
      if (sig === lastTopologySig) return;
      lastTopologySig = sig;
      if (router && !pausedRef.current) {
        tryAutoAssignGamepads(router, reg, matchRef.current.mode);
      }
      if (pausedRef.current) {
        refreshControllerUi();
      }
      setConfigSession((prev) => {
        if (!prev) return null;
        return reg.sessions.find((s) => s.sessionId === prev.sessionId) ?? null;
      });
    });

    const unsubBridge = session.bridge.subscribe(() => {
      if (pausedRef.current) refreshControllerUi();
    });
    return () => {
      unsubRuntime?.();
      unsubBridge();
      bindCombatInputRouterForMobileHost(null);
      registerCombatRouterForInspect(null);
      combatRouterRef.current?.attachMobileBridge(null);
      combatRouterRef.current?.dispose();
    };
  }, [refreshControllerUi, tryAutoAssignGamepads]);

  const handleRestartMatch = useCallback(() => {
    soundEngine.playUiConfirm();
    matchRef.current = createMatchState(p1Char, p2Char, arenaId, mode, difficulty);
    heldCodesRef.current.clear();
    combatRouterRef.current?.clearKeyboardQueues(keyboardQueuesRef.current);
    combatRouterRef.current?.onMatchBegin();
    if (combatRouterRef.current) {
      const rt = getInstalledInputRuntime();
      rt?.pollImmediate();
      tryAutoAssignGamepads(combatRouterRef.current, rt?.getView().registry, mode);
    }
    setP1GamepadActive(
      (combatRouterRef.current?.usesGamepad(1) || combatRouterRef.current?.usesMobile(1)) ?? false
    );
    syncPaused(false);
    setHud({
      roundNumber: 1,
      roundPhase: 'intro',
      roundBannerText: 'ROUND 1',
      p1Rounds: 0,
      p2Rounds: 0,
      p1Combo: 0,
      p2Combo: 0,
      p1Energy: 50,
      p2Energy: 50,
      p1FurySec: 0,
      p1FuryCooldownSec: 0,
      p2FurySec: 0,
      p2FuryCooldownSec: 0,
      p1SpecialLockSec: 0,
      p2SpecialLockSec: 0,
      p1PoisonSec: 0,
      p2PoisonSec: 0,
      p1CageUses: 0,
      p2CageUses: 0,
      p1DonoAmmo: 5,
      p2DonoAmmo: 5,
      p1DonoReloadTenths: 0,
      p2DonoReloadTenths: 0,
      p1DonoCamoTenths: 0,
      p2DonoCamoTenths: 0,
      p1DonoSpeedTenths: 0,
      p2DonoSpeedTenths: 0,
      p1DonoEnergyFlash: false,
      p2DonoEnergyFlash: false,
      p1AdaoChargePct: 0,
      p2AdaoChargePct: 0,
      p1AdaoCopiedName: '',
      p2AdaoCopiedName: '',
      p1JackKnives: 0,
      p2JackKnives: 0,
      p1BleedSec: 0,
      p2BleedSec: 0,
      p1VulnerableSec: 0,
      p2VulnerableSec: 0,
      winnerSlot: null,
      p1Damage: 0,
      p2Damage: 0,
      p1MaxCombo: 0,
      p2MaxCombo: 0,
      elapsedTime: 0,
    });
  }, [p1Char, p2Char, arenaId, mode, difficulty, syncPaused]);

  const gameOverActionCount = useCallback(() => {
    let n = 0;
    if (tournamentActive && onReturnToTournament) n += 1;
    if (!tournamentActive && mode === 'arcade' && hud.winnerSlot === 1 && arcadeStage < arcadeTotalStages) n += 1;
    n += 1; // jogar novamente
    if (!tournamentActive) n += 1;
    n += 1; // menu
    return n;
  }, [tournamentActive, onReturnToTournament, mode, hud.winnerSlot, arcadeStage, arcadeTotalStages]);

  const activateGameOverIndex = useCallback(
    (index: number) => {
      let cursor = 0;
      if (tournamentActive && onReturnToTournament) {
        if (index === cursor) {
          onReturnToTournament();
          return;
        }
        cursor += 1;
      }
      if (!tournamentActive && mode === 'arcade' && hud.winnerSlot === 1 && arcadeStage < arcadeTotalStages) {
        if (index === cursor) {
          onNextArcadeOpponent();
          return;
        }
        cursor += 1;
      }
      if (index === cursor) {
        handleRestartMatch();
        return;
      }
      cursor += 1;
      if (!tournamentActive) {
        if (index === cursor) {
          onGoToSelect();
          return;
        }
        cursor += 1;
      }
      if (index === cursor) onGoToTitle();
    },
    [
      tournamentActive,
      onReturnToTournament,
      mode,
      hud.winnerSlot,
      arcadeStage,
      arcadeTotalStages,
      onNextArcadeOpponent,
      handleRestartMatch,
      onGoToSelect,
      onGoToTitle,
    ]
  );

  const activatePauseMenuIndex = useCallback(
    (index: number) => {
      if (index === 0) {
        refreshControllerUi();
        syncPaused(false);
      } else if (index === 1) {
        handleRestartMatch();
      } else if (index === 2) {
        if (tournamentActive && onReturnToTournament) onReturnToTournament();
        else onGoToSelect();
      } else if (index === 3) {
        onGoToTitle();
      }
    },
    [
      refreshControllerUi,
      syncPaused,
      handleRestartMatch,
      tournamentActive,
      onReturnToTournament,
      onGoToSelect,
      onGoToTitle,
    ]
  );

  const navContext =
    isPaused && hud.roundPhase !== 'match_over'
      ? 'pause_menu'
      : hud.roundPhase === 'match_over'
        ? 'game_over'
        : 'combat';

  useNavigationSurface(
    navContext,
    {
      enabled: !configSession,
      authority: 'either',
      onNavigate: (dir: NavDirection) => {
        if (hud.roundPhase === 'match_over') {
          const max = Math.max(0, gameOverActionCount() - 1);
          if (dir === 'up') setGameOverMenuIndex((i) => Math.max(0, i - 1));
          else if (dir === 'down') setGameOverMenuIndex((i) => Math.min(max, i + 1));
          return;
        }
        if (!isPaused) return;
        if (dir === 'up') setPauseMenuIndex((i) => Math.max(0, i - 1));
        else if (dir === 'down') setPauseMenuIndex((i) => Math.min(3, i + 1));
      },
      onConfirm: () => {
        if (!isPaused) return;
        if (pauseMenuIndex === 0 && controllerUi?.canResume === false) return;
        activatePauseMenuIndex(pauseMenuIndex);
      },
      onSelect: () => {
        if (isPaused) {
          if (pauseMenuIndex === 0 && controllerUi?.canResume === false) return;
          activatePauseMenuIndex(pauseMenuIndex);
          return;
        }
        if (hud.roundPhase === 'match_over') {
          activateGameOverIndex(gameOverMenuIndex);
        }
      },
      onBack: () => {
        if (!isPaused) return;
        if (controllerUi?.canResume === false) return;
        refreshControllerUi();
        syncPaused(false);
      },
      onStart: () => {
        if (!isPaused) return;
        if (controllerUi?.canResume === false) return;
        refreshControllerUi();
        syncPaused(false);
      },
      onOpenMenu: () => {
        if (isPaused) return;
        if (hud.roundPhase === 'match_over') {
          onGoToTitle();
          return;
        }
        syncPaused(true);
      },
    },
    [
      navContext,
      isPaused,
      hud.roundPhase,
      pauseMenuIndex,
      gameOverMenuIndex,
      configSession,
      controllerUi,
      activatePauseMenuIndex,
      activateGameOverIndex,
      gameOverActionCount,
      refreshControllerUi,
      syncPaused,
      onGoToTitle,
    ]
  );

  // Reset match if matchup/arena props change
  useEffect(() => {
    if (arenaId === 'elven_forest') {
      ensureElvenForestAssets();
    } else if (arenaId === 'favela_vida_loka') {
      ensureFavelaAssets();
    }
    handleRestartMatch();
  }, [arenaId, handleRestartMatch]);

  // Keyboard Listeners (isolated, clearing on blur)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'Space'
      ) {
        e.preventDefault();
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (!e.repeat && matchRef.current.roundPhase !== 'match_over') {
          syncPaused(!pausedRef.current);
        }
        return;
      }

      if (pausedRef.current) return;

      const router = combatRouterRef.current;
      const mMode = matchRef.current.mode;
      const p1Kb = !router?.usesGamepad(1);
      const p2Kb = mMode !== 'arcade' && !router?.usesGamepad(2);

      const trackHeld =
        (p1Kb && (isP1MovementCode(e.code) || isP1ActionCode(e.code, mMode))) ||
        (p2Kb && (isP2MovementCode(e.code) || isP2ActionCode(e.code)));

      if (!trackHeld) return;

      const isNew = !heldCodesRef.current.has(e.code);
      heldCodesRef.current.add(e.code);
      if (!isNew) return;

      soundEngine.unlock();

      let target: 1 | 2 | 'none' = 'none';
      if (p1Kb && (isP1MovementCode(e.code) || isP1ActionCode(e.code, mMode))) target = 1;
      else if (p2Kb && (isP2MovementCode(e.code) || isP2ActionCode(e.code))) target = 2;

      if (target !== 'none') {
        applyKeyboardKeyDown(e.code, mMode, keyboardQueuesRef.current, target);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      heldCodesRef.current.delete(e.code);
    };

    const clearHeld = () => {
      heldCodesRef.current.clear();
      touchHeldRef.current = { left: false, right: false, up: false, down: false, block: false, special3: false };
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearHeld);
    document.addEventListener('visibilitychange', clearHeld);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearHeld);
      document.removeEventListener('visibilitychange', clearHeld);
    };
  }, [syncPaused]);

  // Main 60FPS Simulation & Render Loop (never tears down on React state changes)
  useEffect(() => {
    ninjaSpriteCache.ensureLoaded();
    minotaurSpriteCache.ensureLoaded();
    elfSpriteCache.ensureLoaded();
    priestSpriteCache.ensureLoaded();
    necromancerSpriteCache.ensureLoaded();
    trollSpriteCache.ensureLoaded();
    jaylonSpriteCache.ensureLoaded();
    teslaSpriteCache.ensureLoaded();
    beelzebuSpriteCache.ensureLoaded();
    donoSpriteCache.ensureLoaded();
    adaoSpriteCache.ensureLoaded();
    jackSpriteCache.ensureLoaded();
    let raf = 0;
    let last = performance.now();
    const start = last;
    let lastSnapshotKey = '';
    let reportedMatchOver = false;
    let prevP1Energy = matchRef.current.f1.energy;
    let prevP2Energy = matchRef.current.f2.energy;
    let p1EnergyPulseTimer = 0;
    let p2EnergyPulseTimer = 0;
    let p1EnergyPulseKind: 'none' | 'gain' | 'spend' = 'none';
    let p2EnergyPulseKind: 'none' | 'gain' | 'spend' = 'none';

    const tick = (now: number) => {
      const rawDt = (now - last) / 1000;
      last = now;
      const dt = Math.min(rawDt, 0.05);
      const globalTime = (now - start) / 1000;
      const state = matchRef.current;

      const router = combatRouterRef.current;
      getMobileHostSession().bridge.runWatchdog(now);
      if (router?.consumePauseRequest() && !pausedRef.current && state.roundPhase !== 'match_over') {
        syncPaused(true);
        const rt = getInstalledInputRuntime();
        setControllerUi(router.getPublicView(rt?.getView()?.registry ?? null));
      }

      if (!pausedRef.current) {
        const held = heldCodesRef.current;
        const tHeld = touchHeldRef.current;

        const p1Input: InputState = router
          ? router.buildPlayerInput(1, held, keyboardQueuesRef.current, tHeld)
          : {
              ...createEmptyInput(),
              left: held.has('KeyA') || tHeld.left,
              right: held.has('KeyD') || tHeld.right,
              up: held.has('KeyW') || tHeld.up,
              down: held.has('KeyS') || tHeld.down,
              block: held.has('KeyH') || tHeld.block,
              special3Held:
                held.has('KeyY') ||
                (state.mode === 'arcade' && (held.has('Digit3') || held.has('Numpad3'))) ||
                tHeld.special3,
            };

        let p2Input: InputState;
        if (state.mode === 'arcade') {
          p2Input = computeAiInputs(state, dt);
        } else if (router) {
          p2Input = router.buildPlayerInput(2, held, keyboardQueuesRef.current, null);
        } else {
          p2Input = {
            ...createEmptyInput(),
            left: held.has('ArrowLeft'),
            right: held.has('ArrowRight'),
            up: held.has('ArrowUp'),
            down: held.has('ArrowDown'),
            block: held.has('Digit3') || held.has('Numpad3'),
            special3Held: held.has('Digit6') || held.has('Numpad6'),
          };
        }

        stepMatch(state, p1Input, p2Input, dt);

        // Process discrete audio events
        for (const ev of state.events) {
          if (ev.type === 'hit_light') soundEngine.playHitLight();
          else if (ev.type === 'hit_heavy') soundEngine.playHitHeavy();
          else if (ev.type === 'block') soundEngine.playBlock();
          else if (ev.type === 'grab') soundEngine.playGrab();
          else if (ev.type === 'jump') soundEngine.playJump();
          else if (ev.type === 'land') soundEngine.playLand();
          else if (ev.type === 'special') soundEngine.playSpecial();
          else if (ev.type === 'teleport') soundEngine.playTeleport();
          else if (ev.type === 'round_start') soundEngine.playRoundStart();
          else if (ev.type === 'ko') soundEngine.playKo();
          else if (ev.type === 'victory') soundEngine.playVictory();
        }
      }

      if (!pausedRef.current && (state.roundPhase === 'fighting' || state.roundPhase === 'finisher')) {
        const e1Delta = state.f1.energy - prevP1Energy;
        const e2Delta = state.f2.energy - prevP2Energy;
        if (e1Delta >= 1) {
          p1EnergyPulseKind = 'gain';
          p1EnergyPulseTimer = 0.28;
        } else if (e1Delta <= -1) {
          p1EnergyPulseKind = 'spend';
          p1EnergyPulseTimer = 0.28;
        }
        if (e2Delta >= 1) {
          p2EnergyPulseKind = 'gain';
          p2EnergyPulseTimer = 0.28;
        } else if (e2Delta <= -1) {
          p2EnergyPulseKind = 'spend';
          p2EnergyPulseTimer = 0.28;
        }
        if (p1EnergyPulseTimer > 0) {
          p1EnergyPulseTimer = Math.max(0, p1EnergyPulseTimer - dt);
          if (p1EnergyPulseTimer <= 0) p1EnergyPulseKind = 'none';
        }
        if (p2EnergyPulseTimer > 0) {
          p2EnergyPulseTimer = Math.max(0, p2EnergyPulseTimer - dt);
          if (p2EnergyPulseTimer <= 0) p2EnergyPulseKind = 'none';
        }
      } else if (state.roundPhase === 'intro') {
        p1EnergyPulseKind = 'none';
        p2EnergyPulseKind = 'none';
        p1EnergyPulseTimer = 0;
        p2EnergyPulseTimer = 0;
      }
      prevP1Energy = state.f1.energy;
      prevP2Energy = state.f2.energy;

      // Direct DOM bar & timer updates (zero React reconciliation at 60Hz!)
      const p1Pct = getHealthFillPercent(state.f1.hp, state.f1.maxHp);
      const p1GhostPct = getHealthFillPercent(state.f1.ghostHp, state.f1.maxHp);
      const p2Pct = getHealthFillPercent(state.f2.hp, state.f2.maxHp);
      const p2GhostPct = getHealthFillPercent(state.f2.ghostHp, state.f2.maxHp);

      if (p1HpBarRef.current) {
        p1HpBarRef.current.style.width = `${p1Pct}%`;
        p1HpBarRef.current.dataset.hpTier = getHealthColorTier(state.f1.hp, state.f1.maxHp);
        p1HpBarRef.current.dataset.hpCritical = String(isCriticalHealth(state.f1.hp, state.f1.maxHp));
      }
      if (p1GhostBarRef.current) p1GhostBarRef.current.style.width = `${p1GhostPct}%`;
      if (p2HpBarRef.current) {
        p2HpBarRef.current.style.width = `${p2Pct}%`;
        p2HpBarRef.current.dataset.hpTier = getHealthColorTier(state.f2.hp, state.f2.maxHp);
        p2HpBarRef.current.dataset.hpCritical = String(isCriticalHealth(state.f2.hp, state.f2.maxHp));
      }
      if (p2GhostBarRef.current) p2GhostBarRef.current.style.width = `${p2GhostPct}%`;
      if (p1EnergyBarRef.current) {
        p1EnergyBarRef.current.style.width = `${getEnergyFillPercent(state.f1.energy)}%`;
        p1EnergyBarRef.current.dataset.energyFull = String(isEnergyFull(state.f1.energy));
        p1EnergyBarRef.current.dataset.energyPulse = p1EnergyPulseKind;
      }
      if (p2EnergyBarRef.current) {
        p2EnergyBarRef.current.style.width = `${getEnergyFillPercent(state.f2.energy)}%`;
        p2EnergyBarRef.current.dataset.energyFull = String(isEnergyFull(state.f2.energy));
        p2EnergyBarRef.current.dataset.energyPulse = p2EnergyPulseKind;
      }
      if (timerTextRef.current) {
        timerTextRef.current.textContent = formatMatchTimer(state.roundTimeLeft);
      }

      // Discrete HUD snapshot check
      const p1Can = Math.floor(state.f1.energy / 5);
      const p2Can = Math.floor(state.f2.energy / 5);
      const p1FurySec = state.f1.characterId === 'troll' ? Math.ceil(state.f1.furyTime) : 0;
      const p1FuryCooldownSec = state.f1.characterId === 'troll' && state.f1.furyTime <= 0 ? Math.ceil(state.f1.furyCooldown) : 0;
      const p2FurySec = state.f2.characterId === 'troll' ? Math.ceil(state.f2.furyTime) : 0;
      const p2FuryCooldownSec = state.f2.characterId === 'troll' && state.f2.furyTime <= 0 ? Math.ceil(state.f2.furyCooldown) : 0;
      const p1SpecialLockSec = state.f1.specialLockTime > 0 ? Math.ceil(state.f1.specialLockTime) : 0;
      const p2SpecialLockSec = state.f2.specialLockTime > 0 ? Math.ceil(state.f2.specialLockTime) : 0;
      const p1PoisonSec = state.f1.poisonTime > 0 ? Math.ceil(state.f1.poisonTime) : 0;
      const p2PoisonSec = state.f2.poisonTime > 0 ? Math.ceil(state.f2.poisonTime) : 0;
      const p1CageUses = state.f1.characterId === 'tesla' ? state.f1.cageUsesThisRound : 0;
      const p2CageUses = state.f2.characterId === 'tesla' ? state.f2.cageUsesThisRound : 0;
      const p1DonoAmmo = state.f1.characterId === 'dono' ? state.f1.donoAmmo : 0;
      const p2DonoAmmo = state.f2.characterId === 'dono' ? state.f2.donoAmmo : 0;
      const p1DonoReloadTenths = state.f1.characterId === 'dono' && state.f1.donoReloadTimer > 0 ? Math.ceil(state.f1.donoReloadTimer * 10) : 0;
      const p2DonoReloadTenths = state.f2.characterId === 'dono' && state.f2.donoReloadTimer > 0 ? Math.ceil(state.f2.donoReloadTimer * 10) : 0;
      const p1DonoCamoTenths = state.f1.characterId === 'dono' && state.f1.donoCamoTime > 0 ? Math.ceil(state.f1.donoCamoTime * 10) : 0;
      const p2DonoCamoTenths = state.f2.characterId === 'dono' && state.f2.donoCamoTime > 0 ? Math.ceil(state.f2.donoCamoTime * 10) : 0;
      const p1DonoSpeedTenths = state.f1.characterId === 'dono' && state.f1.donoSpeedTime > 0 ? Math.ceil(state.f1.donoSpeedTime * 10) : 0;
      const p2DonoSpeedTenths = state.f2.characterId === 'dono' && state.f2.donoSpeedTime > 0 ? Math.ceil(state.f2.donoSpeedTime * 10) : 0;
      const p1DonoEnergyFlash = state.f1.characterId === 'dono' && state.f1.donoEnergyGainFlash > 0;
      const p2DonoEnergyFlash = state.f2.characterId === 'dono' && state.f2.donoEnergyGainFlash > 0;
      const p1AdaoChargePct =
        state.f1.characterId === 'adao' && state.f1.adaoChargingSpecial3
          ? Math.min(100, Math.round((state.f1.adaoChargeTime / ADAO_SPECIAL3_CHARGE_DURATION) * 100))
          : 0;
      const p2AdaoChargePct =
        state.f2.characterId === 'adao' && state.f2.adaoChargingSpecial3
          ? Math.min(100, Math.round((state.f2.adaoChargeTime / ADAO_SPECIAL3_CHARGE_DURATION) * 100))
          : 0;
      const p1AdaoCopiedName =
        state.f1.characterId === 'adao' && state.f1.adaoCopiedSpecial
          ? state.f1.adaoCopiedSpecial.name.replace('Replicação: ', '')
          : '';
      const p2AdaoCopiedName =
        state.f2.characterId === 'adao' && state.f2.adaoCopiedSpecial
          ? state.f2.adaoCopiedSpecial.name.replace('Replicação: ', '')
          : '';
      const p1JackKnives = state.f1.characterId === 'jack' ? state.f1.jackKnives : 0;
      const p2JackKnives = state.f2.characterId === 'jack' ? state.f2.jackKnives : 0;
      const p1BleedSec = state.f1.bleedTime > 0 ? Math.ceil(state.f1.bleedTime) : 0;
      const p2BleedSec = state.f2.bleedTime > 0 ? Math.ceil(state.f2.bleedTime) : 0;
      const p1VulnerableSec = state.f1.vulnerableTime > 0 ? Math.ceil(state.f1.vulnerableTime) : 0;
      const p2VulnerableSec = state.f2.vulnerableTime > 0 ? Math.ceil(state.f2.vulnerableTime) : 0;
      const snapKey = `${state.roundNumber}|${state.roundPhase}|${state.roundBannerText}|${state.f1.roundsWon}|${state.f2.roundsWon}|${state.f1.comboCount}|${state.f2.comboCount}|${p1Can}|${p2Can}|${p1FurySec}|${p1FuryCooldownSec}|${p2FurySec}|${p2FuryCooldownSec}|${p1SpecialLockSec}|${p2SpecialLockSec}|${p1PoisonSec}|${p2PoisonSec}|${p1CageUses}|${p2CageUses}|${p1DonoAmmo}|${p2DonoAmmo}|${p1DonoReloadTenths}|${p2DonoReloadTenths}|${p1DonoCamoTenths}|${p2DonoCamoTenths}|${p1DonoSpeedTenths}|${p2DonoSpeedTenths}|${p1DonoEnergyFlash}|${p2DonoEnergyFlash}|${Math.floor(p1AdaoChargePct / 5)}|${Math.floor(p2AdaoChargePct / 5)}|${p1AdaoCopiedName}|${p2AdaoCopiedName}|${p1JackKnives}|${p2JackKnives}|${p1BleedSec}|${p2BleedSec}|${p1VulnerableSec}|${p2VulnerableSec}`;
      if (snapKey !== lastSnapshotKey) {
        lastSnapshotKey = snapKey;
        setHud({
          roundNumber: state.roundNumber,
          roundPhase: state.roundPhase,
          roundBannerText: state.roundBannerText,
          p1Rounds: state.f1.roundsWon,
          p2Rounds: state.f2.roundsWon,
          p1Combo: state.f1.comboCount,
          p2Combo: state.f2.comboCount,
          p1Energy: Math.round(state.f1.energy),
          p2Energy: Math.round(state.f2.energy),
          p1FurySec,
          p1FuryCooldownSec,
          p2FurySec,
          p2FuryCooldownSec,
          p1SpecialLockSec,
          p2SpecialLockSec,
          p1PoisonSec,
          p2PoisonSec,
          p1CageUses,
          p2CageUses,
          p1DonoAmmo,
          p2DonoAmmo,
          p1DonoReloadTenths,
          p2DonoReloadTenths,
          p1DonoCamoTenths,
          p2DonoCamoTenths,
          p1DonoSpeedTenths,
          p2DonoSpeedTenths,
          p1DonoEnergyFlash,
          p2DonoEnergyFlash,
          p1AdaoChargePct,
          p2AdaoChargePct,
          p1AdaoCopiedName,
          p2AdaoCopiedName,
          p1JackKnives,
          p2JackKnives,
          p1BleedSec,
          p2BleedSec,
          p1VulnerableSec,
          p2VulnerableSec,
          winnerSlot: state.winnerSlot,
          p1Damage: state.f1.totalDamageDealt,
          p2Damage: state.f2.totalDamageDealt,
          p1MaxCombo: state.f1.maxComboAchieved,
          p2MaxCombo: state.f2.maxComboAchieved,
          elapsedTime: state.elapsedMatchTime,
        });

        if (state.roundPhase === 'match_over' && state.winnerSlot && !reportedMatchOver) {
          reportedMatchOver = true;
          combatRouterRef.current?.onMatchEnd();
          const scoreLabel =
            state.winnerSlot === 1
              ? `${state.f1.roundsWon} - ${state.f2.roundsWon}`
              : `${state.f2.roundsWon} - ${state.f1.roundsWon}`;
          onMatchOver(state.winnerSlot, scoreLabel);
        }
      }

      // Render Canvas
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingEnabled = false;
          const shakeMag = visualEffectsEnabledRef.current
            ? state.shakeTrauma * state.shakeTrauma * 6
            : 0;
          const shakeX = shakeMag > 0.2 ? Math.round((Math.random() - 0.5) * 2 * shakeMag) : 0;
          const shakeY = shakeMag > 0.2 ? Math.round((Math.random() - 0.5) * 2 * shakeMag) : 0;

          ctx.save();
          ctx.translate(shakeX, shakeY);
          const focusX = (state.f1.x + state.f2.x) * 0.5;
          const midOffset =
            state.roundPhase === 'finisher' || state.roundPhase === 'match_over'
              ? 0
              : (focusX - STAGE_WIDTH * 0.5) * 0.35;
          renderArena(ctx, state.arenaId, globalTime, midOffset, focusX);
          renderFighter(ctx, state.f1, globalTime);
          renderFighter(ctx, state.f2, globalTime);
          renderProjectilesAndHazards(ctx, state, globalTime);
          if (particlesEnabledRef.current) {
            renderParticles(ctx, state);
          }
          ctx.restore();
        }
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [onMatchOver, syncPaused]);

  const p1Def = CHARACTERS[p1Char];
  const p2Def = CHARACTERS[p2Char];
  const arenaDef = ARENAS[arenaId];
  const winnerDef = hud.winnerSlot === 1 ? p1Def : hud.winnerSlot === 2 ? p2Def : null;

  const setTouchDir = (key: keyof typeof touchHeldRef.current, val: boolean) => {
    if (pausedRef.current) return;
    if (!combatRouterRef.current?.p1TouchCombatEnabled()) return;
    soundEngine.unlock();
    touchHeldRef.current[key] = val;
  };

  const triggerP1Action = (key: keyof InputState) => {
    if (!combatRouterRef.current?.p1TouchCombatEnabled()) return;
    soundEngine.unlock();
    (keyboardQueuesRef.current.p1 as Record<string, boolean>)[key] = true;
  };

  return (
    <div className="relative w-full h-full bg-[#09070d] flex flex-col items-center justify-center overflow-hidden">
      {/* Isolated Pixel-Art Stage Container */}
      <div className="relative w-full max-w-[1440px] aspect-video max-h-full bg-[#09070d] shadow-2xl overflow-hidden">
        <canvas
          ref={canvasRef}
          data-testid="fight-canvas"
          width={STAGE_WIDTH}
          height={STAGE_HEIGHT}
          className="w-full h-full object-contain pixelated block"
        />

        {/* Slanted Combat HUD Overlay (pointer-events: none) */}
        <CombatHud
          mode={mode}
          p1Char={p1Char}
          p2Char={p2Char}
          p1Def={p1Def}
          p2Def={p2Def}
          winnerDef={winnerDef}
          arcadeStage={arcadeStage}
          arcadeTotalStages={arcadeTotalStages}
          muted={muted}
          showTouch={showTouch}
          hud={hud}
          p1HpBarRef={p1HpBarRef}
          p1GhostBarRef={p1GhostBarRef}
          p2HpBarRef={p2HpBarRef}
          p2GhostBarRef={p2GhostBarRef}
          p1EnergyBarRef={p1EnergyBarRef}
          p2EnergyBarRef={p2EnergyBarRef}
          timerTextRef={timerTextRef}
          onToggleMute={onToggleMute}
          onToggleTouch={() => setShowTouch((v) => !v)}
          onTogglePause={() => syncPaused(!pausedRef.current)}
        />
      </div>

      {/* ON-SCREEN TOUCH CONTROLS (Shown on mobile/touch or when toggled) */}
      {showTouch && !p1GamepadActive && hud.roundPhase !== 'match_over' && !isPaused && (
        <div
          data-testid="touch-controls"
          className="w-full max-w-[1440px] px-2 sm:px-3 py-2 flex items-center justify-between gap-2 bg-[#110c1b] border-t-2 border-[#2d2142] shrink-0"
        >
          {/* Left Directional Pad */}
          <div className="grid grid-cols-3 gap-1 w-28 sm:w-44 shrink-0">
            <div />
            <button
              type="button"
              onPointerDown={() => setTouchDir('up', true)}
              onPointerUp={() => setTouchDir('up', false)}
              onPointerLeave={() => setTouchDir('up', false)}
              onPointerCancel={() => setTouchDir('up', false)}
              className="h-10 sm:h-11 bg-[#1e162e] active:bg-amber-500 active:text-[#09070d] border-2 border-[#3c2d57] font-bold text-sm touch-none cursor-pointer"
              aria-label="Pular"
            >
              ▲
            </button>
            <div />
            <button
              type="button"
              onPointerDown={() => setTouchDir('left', true)}
              onPointerUp={() => setTouchDir('left', false)}
              onPointerLeave={() => setTouchDir('left', false)}
              onPointerCancel={() => setTouchDir('left', false)}
              className="h-10 sm:h-11 bg-[#1e162e] active:bg-amber-500 active:text-[#09070d] border-2 border-[#3c2d57] font-bold text-sm touch-none cursor-pointer"
              aria-label="Mover esquerda"
            >
              ◀
            </button>
            <button
              type="button"
              onPointerDown={() => setTouchDir('down', true)}
              onPointerUp={() => setTouchDir('down', false)}
              onPointerLeave={() => setTouchDir('down', false)}
              onPointerCancel={() => setTouchDir('down', false)}
              className="h-10 sm:h-11 bg-[#1e162e] active:bg-amber-500 active:text-[#09070d] border-2 border-[#3c2d57] font-bold text-sm touch-none cursor-pointer"
              aria-label="Agachar"
            >
              ▼
            </button>
            <button
              type="button"
              onPointerDown={() => setTouchDir('right', true)}
              onPointerUp={() => setTouchDir('right', false)}
              onPointerLeave={() => setTouchDir('right', false)}
              onPointerCancel={() => setTouchDir('right', false)}
              className="h-10 sm:h-11 bg-[#1e162e] active:bg-amber-500 active:text-[#09070d] border-2 border-[#3c2d57] font-bold text-sm touch-none cursor-pointer"
              aria-label="Mover direita"
            >
              ▶
            </button>
          </div>

          {/* Right Combat & Specials Cluster */}
          <div className="grid grid-cols-4 gap-1 sm:gap-1.5 flex-1 max-w-[260px] sm:max-w-[340px]">
            <button
              type="button"
              onPointerDown={() => triggerP1Action('punchPressed')}
              className="h-10 sm:h-11 px-1 bg-red-800 active:bg-red-500 border-2 border-red-400 text-[9px] sm:text-[11px] font-bold uppercase touch-none cursor-pointer truncate"
            >
              Soco
            </button>
            <button
              type="button"
              onPointerDown={() => triggerP1Action('kickPressed')}
              className="h-10 sm:h-11 px-1 bg-orange-800 active:bg-orange-500 border-2 border-orange-400 text-[9px] sm:text-[11px] font-bold uppercase touch-none cursor-pointer truncate"
            >
              Chute
            </button>
            <button
              type="button"
              onPointerDown={() => setTouchDir('block', true)}
              onPointerUp={() => setTouchDir('block', false)}
              onPointerLeave={() => setTouchDir('block', false)}
              onPointerCancel={() => setTouchDir('block', false)}
              className="h-10 sm:h-11 px-1 bg-sky-900 active:bg-sky-500 border-2 border-sky-400 text-[9px] sm:text-[11px] font-bold uppercase touch-none cursor-pointer truncate"
            >
              Defesa
            </button>
            <button
              type="button"
              onPointerDown={() => triggerP1Action('grabPressed')}
              className="h-10 sm:h-11 px-1 bg-amber-800 active:bg-amber-500 border-2 border-amber-400 text-[9px] sm:text-[11px] font-bold uppercase touch-none cursor-pointer truncate"
            >
              Agarrão
            </button>
            {(['special1', 'special2', 'special3', 'special4'] as const).map((slot, idx) => {
              const sp = p1Def.specials[slot];
              const isLocked = hud.p1SpecialLockSec > 0;
              const isCageExhausted = p1Char === 'tesla' && slot === 'special4' && hud.p1CageUses >= 2;
              const isDonoReloading = p1Char === 'dono' && slot === 'special1' && (hud.p1DonoReloadTenths > 0 || hud.p1DonoAmmo <= 0);
              const isJackNoKnives = p1Char === 'jack' && slot === 'special1' && hud.p1JackKnives <= 0;
              const canCast = hud.p1Energy >= sp.energyCost && !isLocked && !isCageExhausted && !isDonoReloading && !isJackNoKnives;
              const pressedKey =
                slot === 'special1'
                  ? 'special1Pressed'
                  : slot === 'special2'
                  ? 'special2Pressed'
                  : slot === 'special3'
                  ? 'special3Pressed'
                  : 'special4Pressed';
              const suffix = isLocked
                ? ` 🔒${hud.p1SpecialLockSec}s`
                : p1Char === 'tesla' && slot === 'special4'
                ? ` (${hud.p1CageUses}/2)`
                : p1Char === 'dono' && slot === 'special1'
                ? hud.p1DonoReloadTenths > 0
                  ? ` ⏳${(hud.p1DonoReloadTenths / 10).toFixed(1)}`
                  : ` (${hud.p1DonoAmmo}/5)`
                : p1Char === 'jack' && slot === 'special1'
                ? ` (${hud.p1JackKnives}/8)`
                : '';
              return (
                <button
                  key={slot}
                  type="button"
                  onPointerDown={() => {
                    if (slot === 'special3') {
                      setTouchDir('special3', true);
                    }
                    triggerP1Action(pressedKey);
                  }}
                  onPointerUp={slot === 'special3' ? () => setTouchDir('special3', false) : undefined}
                  onPointerLeave={slot === 'special3' ? () => setTouchDir('special3', false) : undefined}
                  onPointerCancel={slot === 'special3' ? () => setTouchDir('special3', false) : undefined}
                  aria-label={`Especial ${idx + 1}: ${sp.name}`}
                  title={`${sp.name} (${sp.energyCost} Energia)`}
                  className={`h-9 sm:h-10 px-0.5 border text-[7.5px] sm:text-[10px] font-bold touch-none cursor-pointer truncate ${
                    canCast
                      ? 'bg-purple-900 active:bg-purple-500 border-purple-400 text-white'
                      : 'bg-[#1a1329] border-[#3a2b54] text-slate-500'
                  }`}
                >
                  {idx + 1}·{sp.name.split(' ')[0]}
                  {suffix}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* PAUSE MODAL */}
      {isPaused && hud.roundPhase !== 'match_over' && (
        <div className="fixed inset-0 z-30 bg-[#09070d]/85 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-label="Combate Pausado"
            className="w-full max-w-md bg-[#140e1f] border-2 border-amber-500 p-6 arcade-box text-center"
          >
            <div className="flex items-center justify-center gap-2 text-amber-400 mb-1">
              <Shield className="w-5 h-5" />
              <span className="text-xs font-bold uppercase tracking-widest">{arenaDef.name}</span>
            </div>
            <h2 className="font-arcade text-2xl text-white mb-5">PAUSA</h2>

            {(controllerUi?.recoveryPending.length ?? 0) > 0 && (
              <ul className="text-sm text-amber-300 mb-3 border border-amber-600/50 bg-amber-950/40 px-3 py-2 text-left space-y-1">
                {controllerUi?.recoveryPending.map((r) => (
                  <li key={r.slot}>• {r.message}</li>
                ))}
              </ul>
            )}

            <div className="text-left border border-[#3c2d57] bg-[#191127] p-3 mb-4 text-xs text-slate-200">
              <div className="flex items-center gap-2 font-bold uppercase text-amber-400 mb-2">
                <Gamepad2 className="w-4 h-4" />
                Controles
              </div>
              <p className="text-slate-400 mb-2">
                P1:{' '}
                {controllerUi?.p1.source === 'gamepad'
                  ? 'Gamepad'
                  : controllerUi?.p1.source === 'mobile'
                    ? 'Celular'
                    : 'Teclado'}{' '}
                · P2:{' '}
                {mode === 'arcade'
                  ? 'IA'
                  : controllerUi?.p2.source === 'gamepad'
                    ? 'Gamepad'
                    : controllerUi?.p2.source === 'mobile'
                      ? 'Celular'
                      : 'Teclado'}
              </p>
              <div className="mb-4 border-t border-[#3c2d57] pt-3">
                <MobileHostPanel
                  mode={mode}
                  router={combatRouterRef.current}
                  combatPaused={isPaused}
                  compact
                  onControllerChange={() => {
                    setP1GamepadActive(
                      (combatRouterRef.current?.usesGamepad(1) || combatRouterRef.current?.usesMobile(1)) ?? false
                    );
                    heldCodesRef.current.clear();
                    refreshControllerUi();
                  }}
                />
              </div>
              {(controllerUi?.availableSessions.length ?? 0) === 0 ? (
                <div className="mb-2 space-y-1.5">
                  <p className="text-slate-400">
                    Nenhum gamepad detectado. Se o controle Xbox ou PS5 já estiver pareado via Bluetooth, pressione
                    qualquer botão no controle para ativá-lo.
                  </p>
                </div>
              ) : (
                <ul className="space-y-1 mb-2 max-h-28 overflow-y-auto">
                  {controllerUi?.availableSessions.map((s) => {
                    const isP1 = controllerUi.p1.source === 'gamepad' && controllerUi.p1.sessionId === s.sessionId;
                    const isP2 = controllerUi.p2.source === 'gamepad' && controllerUi.p2.sessionId === s.sessionId;
                    const assignSlotImmediate = (slot: 1 | 2) => {
                      const rt = getInstalledInputRuntime();
                      const reg = rt?.getView().registry;
                      const router = combatRouterRef.current;
                      if (!reg || !router) return;
                      if (router.queueGamepadAssignment(slot, s.sessionId, reg) && router.confirmPendingAssignment(reg)) {
                        setSlotInputModePreference(slot, 'auto');
                        setP1GamepadActive(router.usesGamepad(1) || router.usesMobile(1));
                        heldCodesRef.current.clear();
                        router.clearKeyboardQueues(keyboardQueuesRef.current);
                        refreshControllerUi();
                      }
                    };
                    return (
                      <li key={s.sessionId} className="flex flex-wrap items-center gap-2">
                        <span className="truncate flex-1 min-w-0">{s.label}</span>
                        {!s.profileAccepted && !s.recommendedModern && (
                          <span className="text-rose-300 text-[10px]">configurar perfil</span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const rt = getInstalledInputRuntime();
                            const rec = rt
                              ?.getView()
                              .registry.sessions.find((r) => r.sessionId === s.sessionId);
                            if (rec) setConfigSession(rec);
                          }}
                          className="px-2 py-0.5 border border-amber-600/60 text-[10px] uppercase cursor-pointer"
                        >
                          Configurar
                        </button>
                        <button
                          type="button"
                          disabled={!s.profileAccepted}
                          onClick={() => assignSlotImmediate(1)}
                          className={`px-2 py-0.5 border disabled:opacity-40 cursor-pointer ${
                            isP1
                              ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                              : 'border-[#493769] bg-[#221836] hover:bg-[#2d2047]'
                          }`}
                        >
                          P1
                        </button>
                        {mode !== 'arcade' && (
                          <button
                            type="button"
                            disabled={!s.profileAccepted}
                            onClick={() => assignSlotImmediate(2)}
                            className={`px-2 py-0.5 border disabled:opacity-40 cursor-pointer ${
                              isP2
                                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                                : 'border-[#493769] bg-[#221836] hover:bg-[#2d2047]'
                            }`}
                          >
                            P2
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    getInstalledInputRuntime()?.pollImmediate();
                    refreshControllerUi();
                  }}
                  className="px-2 py-1 border border-amber-500/60 bg-amber-950/30 text-amber-200 text-[10px] uppercase cursor-pointer"
                >
                  Verificar controles
                </button>
                <button
                  type="button"
                  onClick={() => {
                    combatRouterRef.current?.assignKeyboard(1);
                    setSlotInputModePreference(1, 'keyboard');
                    setP1GamepadActive(
                      (combatRouterRef.current?.usesGamepad(1) || combatRouterRef.current?.usesMobile(1)) ?? false
                    );
                    refreshControllerUi();
                  }}
                  className="px-2 py-1 border border-[#493769] bg-[#221836] text-[10px] uppercase cursor-pointer"
                >
                  P1 Teclado
                </button>
                {mode !== 'arcade' && (
                  <button
                    type="button"
                    onClick={() => {
                      combatRouterRef.current?.assignKeyboard(2);
                      setSlotInputModePreference(2, 'keyboard');
                      refreshControllerUi();
                    }}
                    className="px-2 py-1 border border-[#493769] bg-[#221836] text-[10px] uppercase cursor-pointer"
                  >
                    P2 Teclado
                  </button>
                )}
              </div>
              {configSession && combatRouterRef.current && (
                <GamepadConfigPanel
                  session={configSession}
                  registry={getInstalledInputRuntime()?.getView().registry ?? {
                    apiStatus: 'unavailable',
                    lastQueryMs: 0,
                    lastError: null,
                    connectedCount: 0,
                    sessions: [],
                    generation: 0,
                  }}
                  runtime={getInstalledInputRuntime() ?? null}
                  router={combatRouterRef.current}
                  mode={mode}
                  onClose={() => {
                    setConfigSession(null);
                    refreshControllerUi();
                  }}
                  onApplied={() => {
                    setP1GamepadActive(
                      (combatRouterRef.current?.usesGamepad(1) || combatRouterRef.current?.usesMobile(1)) ?? false
                    );
                    heldCodesRef.current.clear();
                    combatRouterRef.current?.clearKeyboardQueues(keyboardQueuesRef.current);
                    refreshControllerUi();
                  }}
                />
              )}
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  refreshControllerUi();
                  syncPaused(false);
                }}
                disabled={controllerUi?.canResume === false}
                className={`w-full py-2.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-[#09070d] font-arcade text-sm font-bold uppercase cursor-pointer ${
                  pauseMenuIndex === 0 ? 'ring-2 ring-cyan-300 ring-offset-2 ring-offset-[#140e1f]' : ''
                }`}
              >
                Continuar
              </button>
              <button
                type="button"
                onClick={handleRestartMatch}
                className={`w-full py-2.5 bg-[#221836] hover:bg-[#2d2047] border border-[#493769] text-white font-bold text-sm uppercase cursor-pointer ${
                  pauseMenuIndex === 1 ? 'ring-2 ring-cyan-300 ring-offset-2 ring-offset-[#140e1f]' : ''
                }`}
              >
                Reiniciar Combate
              </button>
              {tournamentActive && onReturnToTournament ? (
                <button
                  type="button"
                  onClick={onReturnToTournament}
                  className={`w-full py-2.5 bg-[#221836] hover:bg-[#2d2047] border border-[#493769] text-white font-bold text-sm uppercase cursor-pointer ${
                    pauseMenuIndex === 2 ? 'ring-2 ring-cyan-300 ring-offset-2 ring-offset-[#140e1f]' : ''
                  }`}
                >
                  Voltar ao Torneio
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onGoToSelect}
                  className={`w-full py-2.5 bg-[#221836] hover:bg-[#2d2047] border border-[#493769] text-white font-bold text-sm uppercase cursor-pointer ${
                    pauseMenuIndex === 2 ? 'ring-2 ring-cyan-300 ring-offset-2 ring-offset-[#140e1f]' : ''
                  }`}
                >
                  Seleção de Lutadores
                </button>
              )}
              <button
                type="button"
                onClick={onGoToTitle}
                className={`w-full py-2.5 bg-[#191127] hover:bg-[#251938] border border-[#3a2b54] text-slate-300 font-bold text-sm uppercase cursor-pointer ${
                  pauseMenuIndex === 3 ? 'ring-2 ring-cyan-300 ring-offset-2 ring-offset-[#140e1f]' : ''
                }`}
              >
                Menu Principal
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VICTORY / GAME OVER MODAL */}
      {hud.roundPhase === 'match_over' && winnerDef && (
        <div className="fixed inset-0 z-30 bg-[#09070d]/88 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-label={mode === 'arcade' && hud.winnerSlot === 2 ? 'Game Over' : 'Vitória na Arena'}
            className="w-full max-w-lg bg-[#140e1f] border-2 border-amber-500 p-6 arcade-box text-center"
          >
            <div className="flex items-center justify-center gap-2 text-amber-400 text-xs font-bold uppercase tracking-widest mb-2">
              <Trophy className="w-4 h-4" />
              {mode === 'arcade' && hud.winnerSlot === 2
                ? 'GAME OVER'
                : mode === 'arcade' && arcadeStage >= arcadeTotalStages
                ? 'CAMPEÃO SUPREMO DA ARENA!'
                : `VITÓRIA DO JOGADOR ${hud.winnerSlot}`}
            </div>

            <div className="flex items-center justify-center gap-4 mb-4">
              <PixelPortrait
                characterId={winnerDef.id}
                size={84}
                className="border-2 border-amber-400 shrink-0"
              />
              <div className="text-left">
                <h2 className="font-arcade text-xl sm:text-2xl text-white">
                  {!winnerDef.playerName || winnerDef.name.toLowerCase() === winnerDef.playerName.toLowerCase()
                    ? winnerDef.name
                    : `${winnerDef.name} (${winnerDef.playerName})`}
                </h2>
                <p
                  data-testid="victory-quote"
                  className="animate-victory-quote text-xs sm:text-sm text-amber-300 italic mt-1"
                >
                  “{winnerDef.victoryQuote.replace(/^[“"]|[”"]$/g, '')}”
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  {winnerDef.finisherText}
                </p>
              </div>
            </div>

            {/* 3 Tabular Match Stats */}
            <div className="grid grid-cols-3 gap-2 mb-5 bg-[#0e0a17] border border-[#2d2142] p-3">
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-400">Placar</div>
                <div className="font-mono-num text-lg font-bold text-white">
                  {hud.p1Rounds} - {hud.p2Rounds}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-400">Maior Combo</div>
                <div className="font-mono-num text-lg font-bold text-amber-400">
                  {Math.max(hud.p1MaxCombo, hud.p2MaxCombo)}x
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-400">Dano Total</div>
                <div className="font-mono-num text-lg font-bold text-cyan-300">
                  {hud.winnerSlot === 1 ? hud.p1Damage : hud.p2Damage}
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              {tournamentActive && onReturnToTournament && (
                <button
                  type="button"
                  onClick={onReturnToTournament}
                  className="flex-1 py-3 px-4 bg-emerald-500 hover:bg-emerald-400 text-[#09070d] font-arcade text-xs sm:text-sm font-bold uppercase cursor-pointer"
                >
                  Avançar no Torneio
                </button>
              )}

              {!tournamentActive && mode === 'arcade' && hud.winnerSlot === 1 && arcadeStage < arcadeTotalStages && (
                <button
                  type="button"
                  onClick={onNextArcadeOpponent}
                  className="flex-1 py-3 px-4 bg-emerald-500 hover:bg-emerald-400 text-[#09070d] font-arcade text-xs sm:text-sm font-bold uppercase cursor-pointer"
                >
                  Próximo Desafiante ({arcadeStage + 1}/{arcadeTotalStages})
                </button>
              )}

              <button
                type="button"
                data-start="true"
                onClick={handleRestartMatch}
                className="flex-1 flex items-center justify-center gap-2 py-3 px-4 bg-amber-500 hover:bg-amber-400 text-[#09070d] font-arcade text-xs sm:text-sm font-bold uppercase cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Jogar Novamente
              </button>

              {!tournamentActive && (
                <button
                  type="button"
                  onClick={onGoToSelect}
                  className="flex items-center justify-center gap-1.5 py-3 px-4 bg-[#221836] hover:bg-[#2d2047] border border-[#493769] text-white font-bold text-xs uppercase cursor-pointer"
                >
                  <Users className="w-4 h-4" />
                  Lutadores
                </button>
              )}

              <button
                type="button"
                onClick={onGoToTitle}
                className="py-3 px-4 bg-[#191127] hover:bg-[#251938] border border-[#3a2b54] text-slate-300 font-bold text-xs uppercase cursor-pointer"
              >
                Menu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
