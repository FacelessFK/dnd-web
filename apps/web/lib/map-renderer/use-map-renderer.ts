'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';

import { createCanvas2dMapRenderer } from './canvas2d-renderer';
import {
  resolveRequestedRendererKind,
  type MapRenderer,
  type MapRendererKind,
  type MapRenderFrame,
} from './frame';

/**
 * Mounts the requested map renderer into `hostRef` and hands it every frame.
 *
 * The WebGL renderer is loaded on demand so it never runs during server
 * rendering and never weighs down a bundle that does not show a map. If WebGL
 * cannot start, the Canvas 2D renderer takes over and the map still works.
 */
export function useMapRenderer(
  hostRef: RefObject<HTMLElement | null>,
  frame: MapRenderFrame | null,
): MapRendererKind | null {
  const rendererRef = useRef<MapRenderer | null>(null);
  const frameRef = useRef<MapRenderFrame | null>(frame);
  const [kind, setKind] = useState<MapRendererKind | null>(null);

  frameRef.current = frame;

  useEffect(() => {
    const host = hostRef.current;

    if (!host) {
      return;
    }

    let cancelled = false;
    const requested = resolveRequestedRendererKind(window.location.search);

    const adopt = (renderer: MapRenderer | null) => {
      if (!renderer) {
        return;
      }

      if (cancelled) {
        renderer.destroy();
        return;
      }

      rendererRef.current = renderer;
      setKind(renderer.kind);

      if (frameRef.current) {
        renderer.setFrame(frameRef.current);
      }
    };

    if (requested === 'pixi') {
      import('./pixi-renderer')
        .then(({ createPixiMapRenderer }) => createPixiMapRenderer(host))
        .catch(() => null)
        .then((renderer) =>
          adopt(
            renderer ?? (cancelled ? null : createCanvas2dMapRenderer(host)),
          ),
        );
    } else {
      adopt(createCanvas2dMapRenderer(host));
    }

    return () => {
      cancelled = true;
      rendererRef.current?.destroy();
      rendererRef.current = null;
    };
  }, [hostRef]);

  useEffect(() => {
    if (frame) {
      rendererRef.current?.setFrame(frame);
    }
  }, [frame]);

  return kind;
}
