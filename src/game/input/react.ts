import { useEffect, useRef } from 'react';
import { InputRuntime, type InputRuntimeWindowHooks } from './runtime';
import { installInputRuntime, clearInstalledInputRuntime } from './runtime';

function createWindowHooks(): InputRuntimeWindowHooks | undefined {
  if (typeof window === 'undefined') return undefined;
  return {
    addEventListener: (type: string, listener: EventListener, options?: boolean | AddEventListenerOptions) =>
      window.addEventListener(type, listener, options),
    removeEventListener: (type: string, listener: EventListener, options?: boolean | EventListenerOptions) =>
      window.removeEventListener(type, listener, options),
    document: typeof document !== 'undefined' ? document : undefined,
  };
}

/**
 * Mounts the global input discovery runtime for the app lifetime.
 * Does not update React state on poll — no per-frame renders.
 */
export function useInputRuntimeLifecycle(): void {
  const runtimeRef = useRef<InputRuntime | null>(null);

  useEffect(() => {
    const runtime = new InputRuntime();
    runtimeRef.current = runtime;
    installInputRuntime(runtime);
    runtime.start(createWindowHooks());

    if (import.meta.env.DEV && typeof window !== 'undefined') {
      const w = window as Window & { __loaInputInspect?: () => ReturnType<InputRuntime['getView']> };
      w.__loaInputInspect = () => runtime.getView();
    }

    return () => {
      if (import.meta.env.DEV && typeof window !== 'undefined') {
        const w = window as Window & { __loaInputInspect?: () => unknown };
        delete w.__loaInputInspect;
      }
      runtime.stop();
      if (runtimeRef.current === runtime) {
        runtimeRef.current = null;
      }
      clearInstalledInputRuntime();
    };
  }, []);
}