import { useEffect, useRef, type DependencyList } from 'react';
import type { NavigationContextId, NavigationSurfaceHandlers } from './types';
import { registerNavigationSurface, setNavigationContext } from './navigationRuntime';

export function useNavigationSurface(
  context: NavigationContextId,
  handlers: NavigationSurfaceHandlers,
  deps: DependencyList
): void {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    setNavigationContext(context);
    const wrapped: NavigationSurfaceHandlers = {
      get enabled() {
        return handlersRef.current.enabled;
      },
      get authority() {
        return handlersRef.current.authority;
      },
      onNavigate: (dir, slot) => handlersRef.current.onNavigate?.(dir, slot),
      onConfirm: (slot) => handlersRef.current.onConfirm?.(slot),
      onBack: (slot) => handlersRef.current.onBack?.(slot),
      onSelect: (slot) => handlersRef.current.onSelect?.(slot),
      onStart: (slot) => handlersRef.current.onStart?.(slot),
      onOpenMenu: (slot) => handlersRef.current.onOpenMenu?.(slot),
    };
    registerNavigationSurface(wrapped);
    return () => {
      registerNavigationSurface(null);
      setNavigationContext('idle');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- caller supplies deps intentionally
  }, deps);
}