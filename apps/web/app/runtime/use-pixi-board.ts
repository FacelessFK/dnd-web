'use client';

import { useEffect, useRef, useState } from 'react';

import type { PixiBoardState } from './pixi-board-renderer';

export type BoardRendererKind = 'pixi' | 'canvas';

/**
 * `?renderer=canvas` (alias `dom`) selects the Canvas 2D board with its
 * keyboard-operable DOM grid. Pixi is the default; WebGL being unavailable or
 * the map being very large also falls back to Canvas 2D.
 */
export function readRendererPreference(search: string): BoardRendererKind {
  const value = new URLSearchParams(search).get('renderer');

  return value === 'canvas' || value === 'dom' ? 'canvas' : 'pixi';
}

/**
 * Owns the Pixi renderer lifecycle. The renderer module is imported lazily on
 * the client so Pixi never reaches the server bundle or the initial JS of
 * pages that do not render a board.
 */
export function usePixiBoard(params: {
  enabled: boolean;
  state: PixiBoardState | null;
  cellCount: number;
}): {
  hostRef: React.RefObject<HTMLDivElement | null>;
  failed: boolean;
  ready: boolean;
} {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<
    import('./pixi-board-renderer').PixiBoardRenderer | null
  >(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const { enabled, state, cellCount } = params;
  const tooLarge = cellCount > 12_000;

  useEffect(() => {
    const host = hostRef.current;

    if (!enabled || tooLarge || !host) {
      return;
    }

    let cancelled = false;

    void (async () => {
      try {
        const { PixiBoardRenderer } = await import('./pixi-board-renderer');
        const renderer = await PixiBoardRenderer.create(host);

        if (!renderer) {
          if (!cancelled) {
            setFailed(true);
          }

          return;
        }

        if (cancelled) {
          renderer.destroy();
          return;
        }

        rendererRef.current = renderer;
        setReady(true);
      } catch {
        if (!cancelled) {
          setFailed(true);
        }
      }
    })();

    return () => {
      cancelled = true;
      rendererRef.current?.destroy();
      rendererRef.current = null;
      setReady(false);
    };
  }, [enabled, tooLarge]);

  useEffect(() => {
    if (ready && state) {
      rendererRef.current?.update(state);
    }
  }, [ready, state]);

  return { failed: failed || (enabled && tooLarge), hostRef, ready };
}
