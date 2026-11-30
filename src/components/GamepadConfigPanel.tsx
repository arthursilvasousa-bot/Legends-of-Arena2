import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PhysicalInputCapture,
  type CaptureResult,
} from '../game/input/physicalCapture';
import {
  loadInputStorage,
  saveInputStorage,
  savedProfileToController,
  logicalOptionsFromDraft,
  validateSavedForDevice,
  createNewCustomProfileId,
  getSavedProfileIdForDevice,
  setSavedProfileForDevice,
  PRESET_CLASSIC4_ID,
  type SavedInputProfileV1,
  type InputStorageV1,
} from '../game/input/inputPersistence';
import { bindingFieldsForKind, createEmptyDraft, fieldLabel, type BindingField } from '../game/input/profileDraft';
import { MODERN_PROFILE } from '../game/input/profiles/presets';
import { recommendCompatibleFallbackProfile, recommendModernProfile } from '../game/input/profiles/validation';
import type { DeviceRegistryView, DeviceSessionRecord, DeviceSnapshot } from '../game/input/types';
import type { CombatInputRouter, PlayerSlot } from '../game/input/combatInputRouter';
import type { InputRuntime } from '../game/input/runtime';
import type { ProfileKind } from '../game/input/profiles/types';
import { applyDirectionCapture, isDirectionCaptureField } from '../game/input/directionCaptureApply';
import { sanitizeNormalizationOptions, DEFAULT_NORMALIZATION } from '../game/input/profiles/types';
import { setGamepadNavigationSuspended } from '../game/navigation';

export interface GamepadConfigPanelProps {
  session: DeviceSessionRecord;
  registry: DeviceRegistryView;
  runtime: InputRuntime | null;
  router: CombatInputRouter;
  mode: 'arcade' | 'versus';
  onClose: () => void;
  onApplied: () => void;
}

type CaptureMode = { field: BindingField; target: import('../game/input/physicalCapture').CaptureTarget };

function isDpadField(field: BindingField): boolean {
  return field === 'dpadUp' || field === 'dpadDown' || field === 'dpadLeft' || field === 'dpadRight';
}


export function GamepadConfigPanel({
  session,
  registry,
  runtime,
  router,
  mode,
  onClose,
  onApplied,
}: GamepadConfigPanelProps) {
  const captureRef = useRef(new PhysicalInputCapture(DEFAULT_NORMALIZATION.deadzone));
  const [storage, setStorage] = useState<InputStorageV1>(() => loadInputStorage());
  const [liveSnap, setLiveSnap] = useState<DeviceSnapshot | null>(() => session.latestSnapshot);
  const [selectedProfileId, setSelectedProfileId] = useState<string>(() => {
    const savedId = getSavedProfileIdForDevice(session.browserId);
    if (savedId) return savedId;
    const initialSnap = session.latestSnapshot;
    if (initialSnap && recommendModernProfile(initialSnap)) return MODERN_PROFILE.id;
    return PRESET_CLASSIC4_ID;
  });
  const [draft, setDraft] = useState<SavedInputProfileV1 | null>(null);
  const [captureMode, setCaptureMode] = useState<CaptureMode | null>(null);
  const [capturePreview, setCapturePreview] = useState<string | null>(null);
  const [validationMsg, setValidationMsg] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [comboMs, setComboMs] = useState(80);
  const [deadzonePct, setDeadzonePct] = useState(20);

  const snap = liveSnap ?? session.latestSnapshot;

  useEffect(() => {
    setLiveSnap(session.latestSnapshot);
  }, [session.sessionId, session.latestSnapshot]);

  const selectedSaved = useMemo(
    () => storage.profiles.find((p) => p.id === selectedProfileId) ?? storage.profiles[0],
    [storage, selectedProfileId]
  );

  useEffect(() => {
    router.setInputSuspended(true);
    setGamepadNavigationSuspended('gamepad-config', true);
    return () => {
      captureRef.current.cancel();
      router.setInputSuspended(false);
      setGamepadNavigationSuspended('gamepad-config', false);
    };
  }, [router]);

  useEffect(() => {
    if (!selectedSaved) return;
    setDraft(structuredClone(selectedSaved));
    setComboMs(selectedSaved.combo.comboWindowMs);
    setDeadzonePct(Math.round(selectedSaved.normalization.deadzone * 100));
    captureRef.current = new PhysicalInputCapture(selectedSaved.normalization.deadzone);
  }, [selectedSaved]);

  const kind: ProfileKind = draft?.kind ?? 'classic4';

  const validation = useMemo(() => {
    if (!draft || !snap) return null;
    if (draft.kind === 'modern') {
      const rec = recommendModernProfile(snap);
      return rec
        ? {
            valid: true,
            issues: [] as const,
            coverage: 'full' as const,
            unavailable: [] as const,
          }
        : {
            valid: false,
            issues: [{ code: 'modern_incompatible', message: 'Dispositivo não compatível com Modern.' }] as const,
            coverage: 'limited' as const,
            unavailable: [] as const,
          };
    }
    return validateSavedForDevice(draft, snap.capabilities.buttonCount, snap.capabilities.axisCount);
  }, [draft, snap]);

  useEffect(() => {
    if (!runtime || !captureMode) return;
    const unsub = runtime.subscribe((pub) => {
      if (pub.kind === 'sessionDisconnected' && pub.sessionId === session.sessionId) {
        setStatus('Dispositivo desconectado.');
        setCaptureMode(null);
        captureRef.current.cancel();
        return;
      }
      if (pub.kind !== 'snapshot' || pub.sessionId !== session.sessionId) return;
      setLiveSnap(pub.snapshot);
      const result = captureRef.current.onSnapshot(pub.snapshot);
      if (!result) return;
      if (result === 'disconnected') {
        setStatus('Dispositivo desconectado.');
        setCaptureMode(null);
        captureRef.current.cancel();
        return;
      }
      applyCaptureResult(captureMode.field, result);
    });
    return unsub;
  }, [runtime, captureMode, session.sessionId]);

  const applyCaptureResult = useCallback(
    (field: BindingField, result: CaptureResult) => {
      setDraft((prev) => {
        if (!prev || !prev.bindings) return prev;
        const bindings = { ...prev.bindings } as Record<string, number | boolean | readonly number[] | undefined>;
        if (isDirectionCaptureField(field)) {
          const merged = applyDirectionCapture(bindings as import('../game/input/profiles/types').DirectionBindings, field, result);
          Object.assign(bindings, merged);
        } else if (result.kind === 'button' || result.kind === 'dpad') {
          bindings[field] = result.index;
        }
        setCapturePreview(`${field} → ${JSON.stringify(result)}`);
        setCaptureMode(null);
        return { ...prev, bindings: bindings as SavedInputProfileV1['bindings'] };
      });
    },
    []
  );

  const startCapture = (field: BindingField) => {
    const freshSnap =
      runtime?.getView().registry.sessions.find((s) => s.sessionId === session.sessionId)?.latestSnapshot ??
      snap;
    if (!freshSnap) return;
    setLiveSnap(freshSnap);
    let target: import('../game/input/physicalCapture').CaptureTarget;
    if (isDirectionCaptureField(field)) {
      target = { kind: 'axis_direction', field };
    } else if (isDpadField(field)) {
      target = {
        kind: 'dpad',
        field: field as 'dpadUp' | 'dpadDown' | 'dpadLeft' | 'dpadRight',
      };
    } else {
      target = { kind: 'button', field };
    }
    captureRef.current.start(session.sessionId, freshSnap, target);
    setCaptureMode({ field, target });
    setCapturePreview(null);
    setStatus(`Pressione o botão para: ${fieldLabel(field)}`);
  };

  const handleSave = () => {
    if (!draft) return;
    const nextCombo = Math.min(150, Math.max(40, comboMs));
    const dz = sanitizeNormalizationOptions({
      ...draft.normalization,
      deadzone: deadzonePct / 100,
    }).deadzone;
    const toSave: SavedInputProfileV1 = {
      ...draft,
      combo: { comboWindowMs: nextCombo },
      normalization: { ...draft.normalization, deadzone: dz },
    };
    const v =
      draft.kind === 'modern' && snap
        ? recommendModernProfile(snap)
          ? { valid: true }
          : { valid: false }
        : snap
          ? validateSavedForDevice(toSave, snap.capabilities.buttonCount, snap.capabilities.axisCount)
          : { valid: false };
    if (!v.valid) {
      setValidationMsg('Perfil inválido — ajuste os mapeamentos antes de salvar.');
      return;
    }
    const others = storage.profiles.filter((p) => p.id !== toSave.id);
    const next = { schemaVersion: 1 as const, profiles: [...others, toSave] };
    if (!saveInputStorage(next)) {
      setStatus('Falha ao gravar configuração.');
      return;
    }
    setStorage(next);
    setSavedProfileForDevice(session.browserId, toSave.id);
    setStatus('Configuração salva.');
    setValidationMsg(null);
  };

  const handleRestorePreset = () => {
    if (!selectedSaved) return;
    setDraft(structuredClone(selectedSaved));
    setStatus('Preset restaurado.');
  };

  const handleNewCustom = () => {
    const id = createNewCustomProfileId();
    const d = createEmptyDraft('custom', id, 'Perfil personalizado');
    setStorage((s) => ({ ...s, profiles: [...s.profiles, d] }));
    setSelectedProfileId(id);
    setDraft(d);
  };

  const assignSlot = (slot: PlayerSlot) => {
    const activeRegistry = runtime?.getView().registry ?? registry;
    const currentSnap =
      activeRegistry.sessions.find((s) => s.sessionId === session.sessionId)?.latestSnapshot ?? snap;
    if (!draft || !currentSnap) return;
    const controller =
      draft.kind === 'modern'
        ? recommendModernProfile(currentSnap) ?? recommendCompatibleFallbackProfile(currentSnap)
        : savedProfileToController({ ...draft, combo: { comboWindowMs: comboMs } });
    if (!controller) {
      setValidationMsg('Perfil inválido.');
      return;
    }
    if (draft.kind !== 'modern') {
      const v = validateSavedForDevice(
        { ...draft, combo: { comboWindowMs: comboMs } },
        currentSnap.capabilities.buttonCount,
        currentSnap.capabilities.axisCount
      );
      if (!v.valid) {
        setValidationMsg(v.issues.map((i) => i.message).join(' · '));
        return;
      }
    }
    const logicalOptions = logicalOptionsFromDraft(
      { ...draft, combo: { comboWindowMs: comboMs }, normalization: { ...draft.normalization, deadzone: deadzonePct / 100 } },
      controller
    );
    if (!router.queueGamepadWithProfile(slot, session.sessionId, controller, activeRegistry, logicalOptions)) {
      setValidationMsg('Não foi possível atribuir (verifique conflitos P1/P2).');
      return;
    }
    if (!router.confirmPendingAssignment(activeRegistry)) {
      setValidationMsg('Confirmação de atribuição falhou.');
      return;
    }
    setSavedProfileForDevice(session.browserId, draft.id);
    router.setInputSuspended(false);
    onApplied();
    onClose();
  };

  const fields = bindingFieldsForKind(kind);

  return (
    <div className="mt-2 border border-amber-600/40 bg-[#0f0a18] p-2 text-[11px] text-slate-200 max-h-64 overflow-y-auto">
      <div className="flex justify-between items-center mb-2">
        <span className="font-bold text-amber-300 uppercase">Configurar gamepad</span>
        <button type="button" onClick={onClose} className="text-slate-400 hover:text-white cursor-pointer">
          Fechar
        </button>
      </div>

      <label className="block mb-1 text-slate-400">
        Perfil
        <select
          className="ml-1 bg-[#221836] border border-[#493769] px-1 py-0.5 text-white"
          value={selectedProfileId}
          onChange={(e) => setSelectedProfileId(e.target.value)}
        >
          {storage.profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.kind})
            </option>
          ))}
        </select>
      </label>

      <div className="flex flex-wrap gap-1 mb-2">
        <button type="button" className="px-1 border border-[#493769] cursor-pointer" onClick={handleNewCustom}>
          Novo custom
        </button>
        <button type="button" className="px-1 border border-[#493769] cursor-pointer" onClick={handleRestorePreset}>
          Restaurar preset
        </button>
        <button type="button" className="px-1 border border-amber-600 cursor-pointer" onClick={handleSave}>
          Salvar
        </button>
      </div>

      <label className="block mb-1">
        Deadzone (%):{' '}
        <input
          type="number"
          min={0}
          max={95}
          value={deadzonePct}
          onChange={(e) => {
            const v = Number(e.target.value);
            setDeadzonePct(v);
            setDraft((d) =>
              d
                ? {
                    ...d,
                    normalization: sanitizeNormalizationOptions({
                      ...d.normalization,
                      deadzone: v / 100,
                    }),
                  }
                : d
            );
            captureRef.current = new PhysicalInputCapture(v / 100);
          }}
          className="w-14 bg-[#221836] border border-[#493769] px-1"
        />
      </label>

      <label className="block mb-1">
        Janela combo (ms):{' '}
        <input
          type="number"
          min={40}
          max={150}
          value={comboMs}
          onChange={(e) => setComboMs(Number(e.target.value))}
          className="w-14 bg-[#221836] border border-[#493769] px-1"
        />
      </label>

      {validation && (
        <p className={validation.valid ? 'text-emerald-300 mb-1' : 'text-rose-300 mb-1'}>
          {validation.valid
            ? validation.coverage === 'limited'
              ? 'Perfil limitado — alguns comandos indisponíveis.'
              : 'Perfil válido para este dispositivo.'
            : validation.issues.map((i) => i.message).join(' · ')}
        </p>
      )}
      {validationMsg && <p className="text-rose-300 mb-1">{validationMsg}</p>}
      {status && <p className="text-amber-200 mb-1">{status}</p>}
      {capturePreview && <p className="text-slate-300 mb-1">{capturePreview}</p>}

      {kind !== 'modern' && draft?.bindings && (
        <ul className="space-y-0.5 mb-2">
          {fields.map((field) => {
            const bindings = draft.bindings as Record<string, number | undefined>;
            const val = bindings[field];
            return (
              <li key={field} className="flex items-center gap-1">
                <span className="flex-1 truncate">{fieldLabel(field)}</span>
                <span className="text-slate-500 w-8 text-right">{val ?? '—'}</span>
                <button
                  type="button"
                  className="px-1 border border-[#493769] cursor-pointer disabled:opacity-40"
                  disabled={!!captureMode && captureMode.field !== field}
                  onClick={() => startCapture(field)}
                >
                  Capturar
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {kind === 'modern' && (
        <p className="text-slate-400 mb-2">Usa mapeamento standard do navegador (sem captura manual).</p>
      )}

      <div className="flex flex-wrap gap-1">
        <button type="button" className="px-2 py-0.5 border border-amber-500 cursor-pointer" onClick={() => assignSlot(1)}>
          Atribuir P1
        </button>
        {mode !== 'arcade' && (
          <button type="button" className="px-2 py-0.5 border border-amber-500 cursor-pointer" onClick={() => assignSlot(2)}>
            Atribuir P2
          </button>
        )}
        {captureMode && (
          <button
            type="button"
            className="px-2 py-0.5 border border-rose-500 cursor-pointer"
            onClick={() => {
              captureRef.current.cancel();
              setCaptureMode(null);
              setStatus('Captura cancelada.');
            }}
          >
            Cancelar captura
          </button>
        )}
      </div>
    </div>
  );
}