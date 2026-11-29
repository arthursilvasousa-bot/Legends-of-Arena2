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

export class PhysicalInputCapture {
  private state: CaptureState = 'idle';
  private sessionId: string | null = null;
  private target: CaptureTarget | null = null;
  private readonly armedPressed = new Set<number>();
  private readonly armedAxesAbove = new Set<number>();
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
    this.listenPrevPressed.clear();
    this.listenPrevAxes = snapshot.axes.map((v) => v ?? 0);
    for (let i = 0; i < snapshot.buttons.length; i++) {
      if (snapshot.buttons[i]?.pressed) this.armedPressed.add(i);
    }
    for (let i = 0; i < snapshot.axes.length; i++) {
      if (Math.abs(snapshot.axes[i] ?? 0) >= this.deadzone) this.armedAxesAbove.add(i);
    }
  }

  cancel(): void {
    this.state = 'idle';
    this.sessionId = null;
    this.target = null;
    this.armedPressed.clear();
    this.armedAxesAbove.clear();
    this.listenPrevPressed.clear();
    this.listenPrevAxes = [];
  }

  private axesNeutral(snapshot: DeviceSnapshot): boolean {
    for (const idx of this.armedAxesAbove) {
      if (Math.abs(snapshot.axes[idx] ?? 0) >= this.deadzone) return false;
    }
    return true;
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
      const v = snapshot.axes[axis] ?? 0;
      const prev = this.listenPrevAxes[axis] ?? 0;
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