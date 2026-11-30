import type { RefObject } from 'react';
import { Gamepad2, Pause, Volume2, VolumeX } from 'lucide-react';
import type { CharacterDef, CharacterId, GameMode, RoundPhase } from '../game/types';

export interface CombatHudSnapshot {
  roundNumber: number;
  roundPhase: RoundPhase;
  roundBannerText: string;
  p1Rounds: number;
  p2Rounds: number;
  p1Combo: number;
  p2Combo: number;
  p1Energy: number;
  p2Energy: number;
  p1FurySec: number;
  p1FuryCooldownSec: number;
  p2FurySec: number;
  p2FuryCooldownSec: number;
  p1SpecialLockSec: number;
  p2SpecialLockSec: number;
  p1PoisonSec: number;
  p2PoisonSec: number;
  p1CageUses: number;
  p2CageUses: number;
  p1DonoAmmo: number;
  p2DonoAmmo: number;
  p1DonoReloadTenths: number;
  p2DonoReloadTenths: number;
  p1DonoCamoTenths: number;
  p2DonoCamoTenths: number;
  p1DonoSpeedTenths: number;
  p2DonoSpeedTenths: number;
  p1DonoEnergyFlash: boolean;
  p2DonoEnergyFlash: boolean;
  p1AdaoChargePct: number;
  p2AdaoChargePct: number;
  p1AdaoCopiedName: string;
  p2AdaoCopiedName: string;
  p1JackKnives: number;
  p2JackKnives: number;
  p1BleedSec: number;
  p2BleedSec: number;
  p1VulnerableSec: number;
  p2VulnerableSec: number;
  winnerSlot: 1 | 2 | null;
  p1Damage: number;
  p2Damage: number;
  p1MaxCombo: number;
  p2MaxCombo: number;
  elapsedTime: number;
}

interface CombatHudProps {
  mode: GameMode;
  p1Char: CharacterId;
  p2Char: CharacterId;
  p1Def: CharacterDef;
  p2Def: CharacterDef;
  winnerDef: CharacterDef | null;
  arcadeStage: number;
  arcadeTotalStages: number;
  muted: boolean;
  showTouch: boolean;
  hud: CombatHudSnapshot;
  p1HpBarRef: RefObject<HTMLDivElement | null>;
  p1GhostBarRef: RefObject<HTMLDivElement | null>;
  p2HpBarRef: RefObject<HTMLDivElement | null>;
  p2GhostBarRef: RefObject<HTMLDivElement | null>;
  p1EnergyBarRef: RefObject<HTMLDivElement | null>;
  p2EnergyBarRef: RefObject<HTMLDivElement | null>;
  timerTextRef: RefObject<HTMLDivElement | null>;
  onToggleMute: () => void;
  onToggleTouch: () => void;
  onTogglePause: () => void;
}

function getFighterLabel(def: CharacterDef, mode: GameMode, slot: 1 | 2): string {
  const baseName = def.name.toUpperCase();
  if (slot === 2 && mode === 'arcade') return baseName;
  if (!def.playerName || def.name.toLowerCase() === def.playerName.toLowerCase()) {
    return baseName;
  }
  return `${baseName} · ${def.playerName.toUpperCase()}`;
}

export function CombatHud({
  mode,
  p1Char,
  p2Char,
  p1Def,
  p2Def,
  winnerDef,
  arcadeStage,
  arcadeTotalStages,
  muted,
  showTouch,
  hud,
  p1HpBarRef,
  p1GhostBarRef,
  p2HpBarRef,
  p2GhostBarRef,
  p1EnergyBarRef,
  p2EnergyBarRef,
  timerTextRef,
  onToggleMute,
  onToggleTouch,
  onTogglePause,
}: CombatHudProps) {
  const p1Name = getFighterLabel(p1Def, mode, 1);
  const p2Name = getFighterLabel(p2Def, mode, 2);

  return (
    <div className="absolute inset-0 pointer-events-none flex flex-col justify-between px-2 sm:px-5 md:px-7 pt-2 sm:pt-3.5 pb-1.5 sm:pb-2.5">
      {/* TOP BAR: Symmetrical Slanted Health Bars, Cyan Energy Bars Beneath, Centered 01:39 Winged Trapezoid */}
      <div className="w-full">
        <div className="relative flex items-start justify-center w-full">
          {/* JOGADOR 1 (LEFT WING) */}
          <div className="flex-1 min-w-0 -mr-3 sm:-mr-5">
            {/* P1 Health Bar (Left-to-Right fill, outer slant pointing toward center) */}
            <div className="hud-slant-p1-outer bg-[#f1f5f9] p-[2px] h-[20px] sm:h-[28px] md:h-[32px] shadow-[0_3px_10px_rgba(0,0,0,0.7)]">
              <div className="hud-slant-p1-inner relative w-full h-full bg-[#090c14] overflow-hidden">
                <div className="absolute inset-0 bg-gradient-to-b from-white/[0.04] via-transparent to-black/35 pointer-events-none" />
                <div
                  ref={p1GhostBarRef}
                  style={{ width: '100%' }}
                  className="hud-slant-p1-fill absolute inset-y-0 left-0 bg-rose-500/75 transition-none"
                />
                <div
                  ref={p1HpBarRef}
                  data-testid="p1-hp-bar"
                  data-hp-tier="green"
                  data-hp-critical="false"
                  style={{ width: '100%' }}
                  className="hud-slant-p1-fill hud-hp-fill absolute inset-y-0 left-0 overflow-hidden"
                >
                  <div className="absolute inset-x-0 top-0 h-[44%] bg-gradient-to-b from-white/30 to-transparent pointer-events-none" />
                  <div className="absolute inset-x-0 bottom-0 h-[35%] bg-gradient-to-t from-black/25 to-transparent pointer-events-none" />
                  <div className="absolute inset-y-0 right-0 w-2.5 sm:w-4 bg-white/25 -skew-x-[22deg] translate-x-1 pointer-events-none" />
                </div>
              </div>
            </div>

            {/* P1 Energy Bar (Directly below P1 Health Bar, aligned slant, cyan-blue) */}
            <div className="mt-[3px] sm:mt-1 pl-[12px] sm:pl-[17px] md:pl-[19px] pr-[14px] sm:pr-[24px]">
              <div className="hud-energy-p1-outer bg-[#cbd5e1] p-[1.5px] h-[8px] sm:h-[11px] md:h-[12px] shadow-[0_2px_6px_rgba(0,0,0,0.65)]">
                <div className="hud-energy-p1-inner relative w-full h-full bg-[#090c14] overflow-hidden">
                  <div
                    ref={p1EnergyBarRef}
                    data-testid="p1-energy-bar"
                    data-energy-full="false"
                    data-energy-pulse="none"
                    style={{ width: '50%' }}
                    className="hud-energy-p1-fill hud-energy-fill absolute inset-y-0 left-0 overflow-hidden"
                  >
                    <div className="absolute inset-x-0 top-0 h-[48%] bg-gradient-to-b from-white/40 to-transparent pointer-events-none" />
                  </div>
                  <div className="absolute inset-0 grid grid-cols-4 pointer-events-none">
                    <span className="border-r border-[#090c14]/75" />
                    <span className="border-r border-[#090c14]/75" />
                    <span className="border-r border-[#090c14]/75" />
                    <span />
                  </div>
                </div>
              </div>
            </div>

            {/* P1 Character Name + Round Win Pips Below Bars */}
            <div className="mt-1 sm:mt-1.5 pl-[16px] sm:pl-[23px] md:pl-[26px] pr-[16px] sm:pr-[26px] flex items-center justify-between gap-2">
              <span
                data-testid="p1-fighter-name"
                className="font-bold italic uppercase tracking-wide text-white text-[10px] sm:text-sm md:text-base leading-none truncate drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)]"
              >
                {p1Name}
              </span>
              <div
                className="flex items-center gap-1 shrink-0"
                aria-label={`Rounds vencidos P1: ${hud.p1Rounds}`}
              >
                {[0, 1].map((idx) => (
                  <span
                    key={idx}
                    className={`w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 -skew-x-[20deg] border transition-colors ${
                      idx < hud.p1Rounds
                        ? 'bg-amber-400 border-white shadow-[0_0_6px_rgba(251,191,36,0.85)]'
                        : 'bg-[#090c14]/85 border-slate-400/70'
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* P1 Compact Active Combat Status Cues (only when active/character-specific) */}
            {(p1Char === 'tesla' ||
              p1Char === 'dono' ||
              p1Char === 'jack' ||
              (p1Char === 'troll' && (hud.p1FurySec > 0 || hud.p1FuryCooldownSec > 0)) ||
              (p1Char === 'adao' && (hud.p1AdaoChargePct > 0 || Boolean(hud.p1AdaoCopiedName))) ||
              hud.p1SpecialLockSec > 0 ||
              hud.p1PoisonSec > 0 ||
              hud.p1BleedSec > 0 ||
              hud.p1VulnerableSec > 0) && (
              <div className="hidden sm:flex flex-wrap items-center gap-2 mt-1 pl-[23px] md:pl-[26px] text-[10px] font-bold uppercase tracking-wide drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                {p1Char === 'tesla' && (
                  <span
                    data-testid="p1-cage-counter"
                    className={hud.p1CageUses >= 2 ? 'text-rose-300' : 'text-amber-300'}
                  >
                    GAIOLA {hud.p1CageUses}/2
                  </span>
                )}
                {p1Char === 'dono' && (
                  <span
                    data-testid="p1-dono-ammo"
                    className={hud.p1DonoReloadTenths > 0 ? 'text-amber-300' : 'text-amber-200'}
                  >
                    {hud.p1DonoReloadTenths > 0
                      ? `RECARGA ${(hud.p1DonoReloadTenths / 10).toFixed(1)}s`
                      : `PISTOLA ${hud.p1DonoAmmo}/5`}
                  </span>
                )}
                {p1Char === 'jack' && (
                  <span
                    data-testid="p1-jack-knives"
                    className={hud.p1JackKnives >= 8 ? 'text-red-300' : 'text-purple-200'}
                  >
                    FACAS {hud.p1JackKnives}/8
                  </span>
                )}
                {p1Char === 'troll' && hud.p1FurySec > 0 && (
                  <span data-testid="p1-fury-status" className="text-red-400">
                    FÚRIA {hud.p1FurySec}s
                  </span>
                )}
                {p1Char === 'troll' && hud.p1FurySec <= 0 && hud.p1FuryCooldownSec > 0 && (
                  <span data-testid="p1-fury-status" className="text-amber-300">
                    RECARGA {hud.p1FuryCooldownSec}s
                  </span>
                )}
                {p1Char === 'adao' && hud.p1AdaoChargePct > 0 && (
                  <span data-testid="p1-adao-charge" className="text-purple-200">
                    CARREGANDO {hud.p1AdaoChargePct}%
                  </span>
                )}
                {p1Char === 'adao' && hud.p1AdaoCopiedName && (
                  <span data-testid="p1-adao-copy" className="text-red-300">
                    CÓPIA: {hud.p1AdaoCopiedName}
                  </span>
                )}
                {p1Char === 'dono' && hud.p1DonoCamoTenths > 0 && (
                  <span data-testid="p1-dono-camo" className="text-slate-200">
                    CAMUFLAGEM {(hud.p1DonoCamoTenths / 10).toFixed(1)}s
                  </span>
                )}
                {p1Char === 'dono' && hud.p1DonoSpeedTenths > 0 && (
                  <span data-testid="p1-dono-speed" className="text-emerald-300">
                    1.5x VEL {(hud.p1DonoSpeedTenths / 10).toFixed(1)}s
                  </span>
                )}
                {p1Char === 'dono' && hud.p1DonoEnergyFlash && (
                  <span data-testid="p1-dono-atividade" className="text-fuchsia-300">
                    ATIVIDADE +25%
                  </span>
                )}
                {hud.p1SpecialLockSec > 0 && (
                  <span data-testid="p1-special-lock" className="text-cyan-300">
                    BLOQUEADO {hud.p1SpecialLockSec}s
                  </span>
                )}
                {hud.p1PoisonSec > 0 && (
                  <span data-testid="p1-poison-status" className="text-fuchsia-300">
                    ENVENENADO {hud.p1PoisonSec}s
                  </span>
                )}
                {hud.p1BleedSec > 0 && (
                  <span data-testid="p1-bleed-status" className="text-red-300">
                    SANGRAMENTO {hud.p1BleedSec}s
                  </span>
                )}
                {hud.p1VulnerableSec > 0 && (
                  <span data-testid="p1-vulnerable-status" className="text-rose-300">
                    VULNERÁVEL +30%
                  </span>
                )}
              </div>
            )}
          </div>

          {/* CENTER TRAPEZOID TIMER (01:39) + ROUND INDICATOR BELOW */}
          <div className="relative z-10 shrink-0 flex flex-col items-center">
            <div className="relative w-[96px] sm:w-[150px] md:w-[174px] h-[27px] sm:h-[38px] md:h-[44px] flex items-center justify-center">
              <svg
                viewBox="0 0 180 46"
                preserveAspectRatio="none"
                aria-hidden="true"
                className="absolute inset-0 w-full h-full drop-shadow-[0_3px_10px_rgba(0,0,0,0.85)]"
              >
                <path
                  d="M 2,1.5 L 178,1.5 L 166,11.5 L 152,44.5 L 28,44.5 L 14,11.5 Z"
                  fill="#090c14"
                  stroke="#f1f5f9"
                  strokeWidth="2.6"
                  strokeLinejoin="miter"
                />
              </svg>
              <div
                ref={timerTextRef}
                data-testid="round-timer"
                className="relative z-10 font-mono-num italic font-extrabold text-white text-sm sm:text-2xl md:text-[26px] leading-none tracking-wider drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)]"
              >
                01:39
              </div>
            </div>
            <div
              data-testid="round-indicator"
              className="mt-0.5 sm:mt-1 font-bold italic text-[9px] sm:text-xs md:text-sm text-white tracking-wide whitespace-nowrap drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)]"
            >
              Round {hud.roundNumber}
              {mode === 'arcade' ? ` · ${arcadeStage}/${arcadeTotalStages}` : ''}
            </div>
          </div>

          {/* JOGADOR 2 (RIGHT WING — SYMMETRIC MIRROR) */}
          <div className="flex-1 min-w-0 -ml-3 sm:-ml-5">
            {/* P2 Health Bar (Right-to-Left fill, mirrored outer slant pointing toward center) */}
            <div className="hud-slant-p2-outer bg-[#f1f5f9] p-[2px] h-[20px] sm:h-[28px] md:h-[32px] shadow-[0_3px_10px_rgba(0,0,0,0.7)]">
              <div className="hud-slant-p2-inner relative w-full h-full bg-[#090c14] overflow-hidden">
                <div className="absolute inset-0 bg-gradient-to-b from-white/[0.04] via-transparent to-black/35 pointer-events-none" />
                <div
                  ref={p2GhostBarRef}
                  style={{ width: '100%' }}
                  className="hud-slant-p2-fill absolute inset-y-0 right-0 bg-rose-500/75 transition-none"
                />
                <div
                  ref={p2HpBarRef}
                  data-testid="p2-hp-bar"
                  data-hp-tier="green"
                  data-hp-critical="false"
                  style={{ width: '100%' }}
                  className="hud-slant-p2-fill hud-hp-fill absolute inset-y-0 right-0 overflow-hidden"
                >
                  <div className="absolute inset-x-0 top-0 h-[44%] bg-gradient-to-b from-white/30 to-transparent pointer-events-none" />
                  <div className="absolute inset-x-0 bottom-0 h-[35%] bg-gradient-to-t from-black/25 to-transparent pointer-events-none" />
                  <div className="absolute inset-y-0 left-0 w-2.5 sm:w-4 bg-white/25 skew-x-[22deg] -translate-x-1 pointer-events-none" />
                </div>
              </div>
            </div>

            {/* P2 Energy Bar (Directly below P2 Health Bar, mirrored slant, cyan-blue) */}
            <div className="mt-[3px] sm:mt-1 pr-[12px] sm:pr-[17px] md:pr-[19px] pl-[14px] sm:pl-[24px]">
              <div className="hud-energy-p2-outer bg-[#cbd5e1] p-[1.5px] h-[8px] sm:h-[11px] md:h-[12px] shadow-[0_2px_6px_rgba(0,0,0,0.65)]">
                <div className="hud-energy-p2-inner relative w-full h-full bg-[#090c14] overflow-hidden">
                  <div
                    ref={p2EnergyBarRef}
                    data-testid="p2-energy-bar"
                    data-energy-full="false"
                    data-energy-pulse="none"
                    style={{ width: '50%' }}
                    className="hud-energy-p2-fill hud-energy-fill absolute inset-y-0 right-0 overflow-hidden"
                  >
                    <div className="absolute inset-x-0 top-0 h-[48%] bg-gradient-to-b from-white/40 to-transparent pointer-events-none" />
                  </div>
                  <div className="absolute inset-0 grid grid-cols-4 pointer-events-none">
                    <span className="border-r border-[#090c14]/75" />
                    <span className="border-r border-[#090c14]/75" />
                    <span className="border-r border-[#090c14]/75" />
                    <span />
                  </div>
                </div>
              </div>
            </div>

            {/* P2 Character Name + Round Win Pips Below Bars */}
            <div className="mt-1 sm:mt-1.5 pr-[16px] sm:pr-[23px] md:pr-[26px] pl-[16px] sm:pl-[26px] flex items-center justify-between flex-row-reverse gap-2">
              <span
                data-testid="p2-fighter-name"
                className="font-bold italic uppercase tracking-wide text-white text-[10px] sm:text-sm md:text-base leading-none truncate drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)]"
              >
                {p2Name}
              </span>
              <div
                className="flex items-center gap-1 flex-row-reverse shrink-0"
                aria-label={`Rounds vencidos P2: ${hud.p2Rounds}`}
              >
                {[0, 1].map((idx) => (
                  <span
                    key={idx}
                    className={`w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 skew-x-[20deg] border transition-colors ${
                      idx < hud.p2Rounds
                        ? 'bg-amber-400 border-white shadow-[0_0_6px_rgba(251,191,36,0.85)]'
                        : 'bg-[#090c14]/85 border-slate-400/70'
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* P2 Compact Active Combat Status Cues */}
            {(p2Char === 'tesla' ||
              p2Char === 'dono' ||
              p2Char === 'jack' ||
              (p2Char === 'troll' && (hud.p2FurySec > 0 || hud.p2FuryCooldownSec > 0)) ||
              (p2Char === 'adao' && (hud.p2AdaoChargePct > 0 || Boolean(hud.p2AdaoCopiedName))) ||
              hud.p2SpecialLockSec > 0 ||
              hud.p2PoisonSec > 0 ||
              hud.p2BleedSec > 0 ||
              hud.p2VulnerableSec > 0) && (
              <div className="hidden sm:flex flex-wrap justify-end items-center gap-2 mt-1 pr-[23px] md:pr-[26px] text-[10px] font-bold uppercase tracking-wide drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                {hud.p2VulnerableSec > 0 && (
                  <span data-testid="p2-vulnerable-status" className="text-rose-300">
                    VULNERÁVEL +30%
                  </span>
                )}
                {hud.p2BleedSec > 0 && (
                  <span data-testid="p2-bleed-status" className="text-red-300">
                    SANGRAMENTO {hud.p2BleedSec}s
                  </span>
                )}
                {hud.p2PoisonSec > 0 && (
                  <span data-testid="p2-poison-status" className="text-fuchsia-300">
                    ENVENENADO {hud.p2PoisonSec}s
                  </span>
                )}
                {hud.p2SpecialLockSec > 0 && (
                  <span data-testid="p2-special-lock" className="text-cyan-300">
                    BLOQUEADO {hud.p2SpecialLockSec}s
                  </span>
                )}
                {p2Char === 'adao' && hud.p2AdaoChargePct > 0 && (
                  <span data-testid="p2-adao-charge" className="text-purple-200">
                    CARREGANDO {hud.p2AdaoChargePct}%
                  </span>
                )}
                {p2Char === 'adao' && hud.p2AdaoCopiedName && (
                  <span data-testid="p2-adao-copy" className="text-red-300">
                    CÓPIA: {hud.p2AdaoCopiedName}
                  </span>
                )}
                {p2Char === 'dono' && hud.p2DonoEnergyFlash && (
                  <span data-testid="p2-dono-atividade" className="text-fuchsia-300">
                    ATIVIDADE +25%
                  </span>
                )}
                {p2Char === 'dono' && hud.p2DonoSpeedTenths > 0 && (
                  <span data-testid="p2-dono-speed" className="text-emerald-300">
                    1.5x VEL {(hud.p2DonoSpeedTenths / 10).toFixed(1)}s
                  </span>
                )}
                {p2Char === 'dono' && hud.p2DonoCamoTenths > 0 && (
                  <span data-testid="p2-dono-camo" className="text-slate-200">
                    CAMUFLAGEM {(hud.p2DonoCamoTenths / 10).toFixed(1)}s
                  </span>
                )}
                {p2Char === 'troll' && hud.p2FurySec > 0 && (
                  <span data-testid="p2-fury-status" className="text-red-400">
                    FÚRIA {hud.p2FurySec}s
                  </span>
                )}
                {p2Char === 'troll' && hud.p2FurySec <= 0 && hud.p2FuryCooldownSec > 0 && (
                  <span data-testid="p2-fury-status" className="text-amber-300">
                    RECARGA {hud.p2FuryCooldownSec}s
                  </span>
                )}
                {p2Char === 'jack' && (
                  <span
                    data-testid="p2-jack-knives"
                    className={hud.p2JackKnives >= 8 ? 'text-red-300' : 'text-purple-200'}
                  >
                    FACAS {hud.p2JackKnives}/8
                  </span>
                )}
                {p2Char === 'dono' && (
                  <span
                    data-testid="p2-dono-ammo"
                    className={hud.p2DonoReloadTenths > 0 ? 'text-amber-300' : 'text-amber-200'}
                  >
                    {hud.p2DonoReloadTenths > 0
                      ? `RECARGA ${(hud.p2DonoReloadTenths / 10).toFixed(1)}s`
                      : `PISTOLA ${hud.p2DonoAmmo}/5`}
                  </span>
                )}
                {p2Char === 'tesla' && (
                  <span
                    data-testid="p2-cage-counter"
                    className={hud.p2CageUses >= 2 ? 'text-rose-300' : 'text-amber-300'}
                  >
                    GAIOLA {hud.p2CageUses}/2
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* CENTER CALLOUTS: Combo Counters & Round Banner */}
      <div className="relative flex-1 flex items-center justify-center">
        {hud.p1Combo >= 2 && (
          <div className="absolute left-3 top-4 font-arcade text-amber-300 text-sm sm:text-xl arcade-stroke">
            {hud.p1Combo} HITS COMBO!
          </div>
        )}
        {hud.p2Combo >= 2 && (
          <div className="absolute right-3 top-4 font-arcade text-red-400 text-sm sm:text-xl arcade-stroke">
            {hud.p2Combo} HITS COMBO!
          </div>
        )}

        {hud.roundBannerText && (
          <div
            className={`flex flex-col items-center gap-2 text-center px-4 ${
              hud.roundPhase === 'finisher' ? '-translate-y-8 sm:-translate-y-14' : ''
            }`}
          >
            <div
              data-testid="round-banner"
              className="font-arcade text-xl sm:text-4xl md:text-5xl text-amber-400 arcade-stroke tracking-wider"
            >
              {hud.roundBannerText}
            </div>
            {hud.roundPhase === 'finisher' && winnerDef && (
              <p
                data-testid="finisher-victory-quote"
                className="animate-victory-quote max-w-xl bg-[#09070d]/85 border border-amber-400/70 px-3 py-1.5 text-xs sm:text-sm md:text-base text-amber-200 italic arcade-stroke-sm shadow-lg"
              >
                “{winnerDef.victoryQuote.replace(/^[“"]|[”"]$/g, '')}”
              </p>
            )}
          </div>
        )}
      </div>

      {/* BOTTOM UTILITY BAR: Discreet centered icon buttons keeping top HUD and arena clear */}
      <div className="flex items-end justify-center w-full">
        <div className="pointer-events-auto flex items-center gap-1.5 opacity-80 hover:opacity-100 transition-opacity">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? 'Ativar áudio' : 'Silenciar áudio'}
            className="w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center bg-[#090c14]/85 border border-slate-300/60 text-slate-200 hover:text-amber-300 hover:border-amber-300 cursor-pointer"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleTouch();
            }}
            aria-label="Alternar controles na tela"
            title="Controles na tela"
            className={`w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center border cursor-pointer ${
              showTouch
                ? 'bg-amber-500 border-white text-[#090c14]'
                : 'bg-[#090c14]/85 border-slate-300/60 text-slate-200 hover:text-amber-300 hover:border-amber-300'
            }`}
          >
            <Gamepad2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onTogglePause();
            }}
            aria-label="Pausar combate"
            className="w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center bg-[#090c14]/85 border border-slate-300/60 text-slate-200 hover:text-amber-300 hover:border-amber-300 cursor-pointer"
          >
            <Pause className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
