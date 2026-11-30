/**
 * GAME-FEAT-01F — physical button/axis capture for profile configuration.
 */

import type { DeviceSnapshot } from './types';
import { DEFAULT_NORMALIZATION } from './profiles/types';

export type CaptureTarget =
  | { kind: 'button'; field: string }
  | { kind: 'axis'; field: string; direction: 'positive' | 'negative' }
  | { kind: 'axis_direction'; field: 'left' | 'right' | 'up' | 'down' }
  | { kind: 'dpad'; field: 'dpadUp' | 'dpadDown' | 'dpadLeft' | 'dpadRight' };

export type CaptureResult =
  | { kind: 'button'; index: number }
  | { kind: 'axis'; axis: number; direction: 'positive' | 'negative'; invert?: boolean }
  | { kind: 'dpad'; index: number };

export type CaptureState = 'idle' | 'wait_release' | 'listen';

const STEADY_TRIGGER_PROMOTE_SNAPSHOTS = 10;

export class PhysicalInputCapture {
  private state: CaptureState = 'idle';
  private sessionId: string | null = null;
  private target: CaptureTarget | null = null;
  private readonly armedPressed = new Set<number>();
  private readonly armedAxesAbove = new Set<number>();
  private readonly armedAxisStartValues = new Map<number, number>();
  private readonly steadyNegativeTicks = new Map<number, number>();
  private axisRestBaselines: number[] = [];
  private readonly listenPrevPressed = new Set<number>();
  private listenPrevAxes: number[] = [];
  private readonly deadzone: number;

  constructor(deadzone = DEFAULT_NORMALIZATION.deadzone) {
    this.deadzone = deadzone;
  }

  getState(): CaptureState {
    return this.state;
  }

  start(sessionId: string, snapshot: DeviceSnapshot, target: CaptureTarget): void {
    this.sessionId = sessionId;
    this.target = target;
    this.state = 'wait_release';
    this.armedPressed.clear();
    this.armedAxesAbove.clear();
    this.armedAxisStartValues.clear();
    this.steadyNegativeTicks.clear();
    this.axisRestBaselines = snapshot.axes.map(() => 0);
    this.listenPrevPressed.clear();
    this.listenPrevAxes = snapshot.axes.map((v) => v ?? 0);
    for (let i = 0; i < snapshot.buttons.length; i++) {
      if (snapshot.buttons[i]?.pressed) this.armedPressed.add(i);
    }
    const needsAxisNeutral = target.kind === 'axis' || target.kind === 'axis_direction';
    if (needsAxisNeutral) {
      for (let i = 0; i < snapshot.axes.length; i++) {
        const val = snapshot.axes[i] ?? 0;
        if (Math.abs(val) >= this.deadzone) {
          this.armedAxesAbove.add(i);
          this.armedAxisStartValues.set(i, val);
          this.steadyNegativeTicks.set(i, 0);
        }
      }
    }
  }

  cancel(): void {
    this.state = 'idle';
    this.sessionId = null;
    this.target = null;
    this.armedPressed.clear();
    this.armedAxesAbove.clear();
    this.armedAxisStartValues.clear();
    this.steadyNegativeTicks.clear();
    this.axisRestBaselines = [];
    this.listenPrevPressed.clear();
    this.listenPrevAxes = [];
  }

  private axesNeutral(snapshot: DeviceSnapshot): boolean {
    let allClear = true;
    for (const idx of [...this.armedAxesAbove]) {
      const v = snapshot.axes[idx] ?? 0;
      const baseline = this.axisRestBaselines[idx] ?? 0;
      if (Math.abs(v - baseline) < this.deadzone) {
        this.armedAxesAbove.delete(idx);
        continue;
      }
      const startVal = this.armedAxisStartValues.get(idx) ?? v;
      if (v <= -0.95 && Math.abs(v - startVal) <= 0.02) {
        const ticks = (this.steadyNegativeTicks.get(idx) ?? 0) + 1;
        this.steadyNegativeTicks.set(idx, ticks);
        if (ticks >= STEADY_TRIGGER_PROMOTE_SNAPSHOTS) {
          this.axisRestBaselines[idx] = v;
          this.armedAxesAbove.delete(idx);
          continue;
        }
      } else {
        this.steadyNegativeTicks.set(idx, 0);
      }
      allClear = false;
    }
    return allClear;
  }

  onSnapshot(snapshot: DeviceSnapshot): CaptureResult | 'disconnected' | null {
    if (this.state === 'idle' || !this.sessionId) {
      return null;
    }
    if (this.sessionId !== snapshot.sessionId) {
      return null;
    }

    const currentlyPressed = new Set<number>();
    for (let i = 0; i < snapshot.buttons.length; i++) {
      if (snapshot.buttons[i]?.pressed) currentlyPressed.add(i);
    }

    if (this.state === 'wait_release') {
      const stillButtons = [...this.armedPressed].some((idx) => currentlyPressed.has(idx));
      if (!stillButtons && this.axesNeutral(snapshot)) {
        this.state = 'listen';
        this.listenPrevAxes = snapshot.axes.map((v) => v ?? 0);
      }
      return null;
    }

    const target = this.target!;

    if (target.kind === 'button' || target.kind === 'dpad') {
      for (let i = 0; i < snapshot.buttons.length; i++) {
        if (!snapshot.buttons[i]?.pressed) continue;
        if (this.listenPrevPressed.has(i)) continue;
        this.cancel();
        return target.kind === 'dpad' ? { kind: 'dpad', index: i } : { kind: 'button', index: i };
      }
      this.listenPrevPressed.clear();
      for (const i of currentlyPressed) this.listenPrevPressed.add(i);
      return null;
    }

    for (let axis = 0; axis < snapshot.axes.length; axis++) {
      const baseline = this.axisRestBaselines[axis] ?? 0;
      const v = (snapshot.axes[axis] ?? 0) - baseline;
      const prev = (this.listenPrevAxes[axis] ?? baseline) - baseline;
      const wasNeutral = Math.abs(prev) < this.deadzone;
      const isActive = Math.abs(v) >= this.deadzone;
      if (!wasNeutral || !isActive) continue;

      const direction: 'positive' | 'negative' = v > 0 ? 'positive' : 'negative';

      if (target.kind === 'axis') {
        if (target.direction !== direction) continue;
        this.cancel();
        return { kind: 'axis', axis, direction, invert: false };
      }

      if (target.kind === 'axis_direction') {
        this.cancel();
        return { kind: 'axis', axis, direction, invert: false };
      }
    }

    this.listenPrevAxes = snapshot.axes.map((val) => val ?? 0);
    return null;
  }

  /** For tests — simulate release wait complete. */
  forceListen(): void {
    if (this.state === 'wait_release') this.state = 'listen';
  }
}