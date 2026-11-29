import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { NavTab } from '../types';

export interface BackLayerEntry {
  id: string;
  onBack: () => void;
}

interface LayoutContextValue {
  composerFocused: boolean;
  setComposerFocused: (v: boolean) => void;
  mobileNavExpanded: boolean;
  setMobileNavExpanded: (v: boolean) => void;
  bottomDockHidden: boolean;
  setBottomDockHidden: (v: boolean) => void;
  chatInThread: boolean;
  setChatInThread: (v: boolean) => void;
  activeTab: NavTab;
  onSelectTab: (t: NavTab) => void;
  registerBackLayer: (id: string, onBack: () => void) => () => void;
  popTopBackLayer: () => boolean;
  hasBackLayers: () => boolean;
}

const LayoutContext = createContext<LayoutContextValue>({
  composerFocused: false,
  setComposerFocused: () => {},
  mobileNavExpanded: false,
  setMobileNavExpanded: () => {},
  bottomDockHidden: false,
  setBottomDockHidden: () => {},
  chatInThread: false,
  setChatInThread: () => {},
  activeTab: 'social',
  onSelectTab: () => {},
  registerBackLayer: () => () => {},
  popTopBackLayer: () => false,
  hasBackLayers: () => false,
});

export function LayoutProvider({
  activeTab,
  onSelectTab,
  onLayerCountChange,
  children,
}: {
  activeTab: NavTab;
  onSelectTab: (t: NavTab) => void;
  onLayerCountChange?: (count: number) => void;
  children: React.ReactNode;
}) {
  const [composerFocused, setComposerFocused] = useState(false);
  const [mobileNavExpanded, setMobileNavExpanded] = useState(false);
  const [bottomDockHidden, setBottomDockHidden] = useState(false);
  const [chatInThread, setChatInThread] = useState(false);
  const backLayersRef = useRef<BackLayerEntry[]>([]);

  const registerBackLayer = useCallback(
    (id: string, onBack: () => void) => {
      backLayersRef.current = [...backLayersRef.current.filter(l => l.id !== id), { id, onBack }];
      onLayerCountChange?.(backLayersRef.current.length);
      return () => {
        const next = backLayersRef.current.filter(l => l.id !== id);
        if (next.length !== backLayersRef.current.length) {
          backLayersRef.current = next;
          onLayerCountChange?.(next.length);
        }
      };
    },
    [onLayerCountChange]
  );

  const popTopBackLayer = useCallback(() => {
    const top = backLayersRef.current[backLayersRef.current.length - 1];
    if (!top) return false;
    backLayersRef.current = backLayersRef.current.slice(0, -1);
    onLayerCountChange?.(backLayersRef.current.length);
    top.onBack();
    return true;
  }, [onLayerCountChange]);

  const hasBackLayers = useCallback(() => backLayersRef.current.length > 0, []);

  return (
    <LayoutContext.Provider
      value={{
        composerFocused,
        setComposerFocused,
        mobileNavExpanded,
        setMobileNavExpanded,
        bottomDockHidden,
        setBottomDockHidden,
        chatInThread,
        setChatInThread,
        activeTab,
        onSelectTab,
        registerBackLayer,
        popTopBackLayer,
        hasBackLayers,
      }}
    >
      {children}
    </LayoutContext.Provider>
  );
}

export function useLayout() {
  return useContext(LayoutContext);
}

/**
 * Registers any open modal, sheet, fullscreen viewer, or mobile sub-screen onto the global SPA Back stack
 * so pressing the phone/browser system Back button walks backward seamlessly instead of exiting the site.
 */
export function useBackLayer(active: boolean, id: string, onBack: () => void) {
  const { registerBackLayer } = useLayout();
  const fnRef = useRef(onBack);
  fnRef.current = onBack;

  useEffect(() => {
    if (!active) return;
    return registerBackLayer(id, () => fnRef.current());
  }, [active, id, registerBackLayer]);
}
