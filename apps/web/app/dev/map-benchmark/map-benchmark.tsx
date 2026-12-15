'use client';

import { useEffect, useRef, useState } from 'react';

import {
  buildBenchmarkScene,
  stepBenchmarkTokens,
  summarizeFrameTimes,
} from '../../../lib/map-renderer/benchmark-scene';
import { createCanvas2dMapRenderer } from '../../../lib/map-renderer/canvas2d-renderer';
import {
  resolveRequestedRendererKind,
  type MapRenderer,
} from '../../../lib/map-renderer/frame';
import {
  clampCamera,
  createFitCamera,
  type MapCamera,
} from '../../../lib/tactical-map-render';

type Phase = {
  name: string;
  camera: (elapsedMs: number) => MapCamera;
};

type Result = Record<string, unknown>;

declare global {
  interface Window {
    __mapBenchmark?: Result;
  }
}

function readGpu(): string {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');

  if (!gl) {
    return 'no-webgl';
  }

  const info = gl.getExtension('WEBGL_debug_renderer_info');

  return info
    ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
    : String(gl.getParameter(gl.RENDERER));
}

/**
 * Drives a renderer directly - no React state per frame - so the numbers
 * describe the renderer, not the component tree around it.
 */
export function MapBenchmark() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    const host = hostRef.current;

    if (!host) {
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const requested = resolveRequestedRendererKind(window.location.search);
    const measureMs = Number(params.get('seconds') ?? '6') * 1000;
    const warmupMs = 1000;
    const fogRadius = params.has('fog') ? Number(params.get('fog')) : undefined;
    const scene = buildBenchmarkScene({
      fogRadius,
      height: 100,
      tokenCount: 50,
      width: 100,
    });
    const viewport = { height: host.clientHeight, width: host.clientWidth };
    const grid = scene.grid;
    // `?center=7,69` pins the touring camera to one cell, to look at it.
    const center = params.get('center')?.split(',').map(Number) ?? null;
    const tour = (scale: number) => (elapsed: number) =>
      clampCamera(
        {
          centerX:
            center?.[0] ??
            grid.width / 2 + Math.sin(elapsed / 1900) * grid.width * 0.35,
          centerY:
            center?.[1] ??
            grid.height / 2 + Math.cos(elapsed / 2300) * grid.height * 0.35,
          scale,
        },
        grid,
        viewport,
      );
    // Whole-map last, so the final frame - and any screenshot - shows it all.
    const allPhases: Phase[] = [
      { camera: tour(48), name: 'pan-48px' },
      { camera: tour(120), name: 'close-120px' },
      { camera: () => createFitCamera(grid, viewport), name: 'whole-map' },
    ];
    // `?phases=close-120px` runs a subset - handy for capturing one view.
    const only = params.get('phases')?.split(',') ?? null;
    const phases = only
      ? allPhases.filter((phase) => only.includes(phase.name))
      : allPhases;

    let cancelled = false;
    let renderer: MapRenderer | null = null;
    let handle = 0;

    const run = async () => {
      if (requested === 'pixi') {
        const { createPixiMapRenderer } =
          await import('../../../lib/map-renderer/pixi-renderer');

        renderer = await createPixiMapRenderer(host);
      }

      renderer ??= createCanvas2dMapRenderer(host);

      if (!renderer || cancelled) {
        renderer?.destroy();
        return;
      }

      const active = renderer;
      const summaries: Result[] = [];
      let tokens = scene.tokens;
      let step = 0;

      for (const phase of phases) {
        const frameTimes: number[] = [];
        const started = performance.now();
        let last = started;

        await new Promise<void>((resolve) => {
          const tick = (now: number) => {
            if (cancelled) {
              resolve();
              return;
            }

            const elapsed = now - started;
            const nextStep = Math.floor(elapsed / 450);

            if (nextStep !== step) {
              step = nextStep;
              tokens = stepBenchmarkTokens(scene, tokens, step);
            }

            active.setFrame({
              camera: phase.camera(elapsed),
              decor: scene.decor,
              grid,
              hoveredCell: null,
              reachableCellKeys: new Set(),
              selectedCell: { x: 50, y: 50 },
              selectedSceneEntityId: '',
              terrain: scene.terrain,
              tokens,
              viewport,
            });

            if (elapsed > warmupMs) {
              frameTimes.push(now - last);
            }

            last = now;

            if (elapsed >= warmupMs + measureMs) {
              resolve();
              return;
            }

            handle = window.requestAnimationFrame(tick);
          };

          handle = window.requestAnimationFrame(tick);
        });

        summaries.push({
          phase: phase.name,
          ...summarizeFrameTimes(frameTimes),
        });
      }

      const finished: Result = {
        devicePixelRatio: window.devicePixelRatio,
        fogRadius: fogRadius ?? null,
        gpu: readGpu(),
        map: `${grid.width}x${grid.height}`,
        phases: summaries,
        renderer: active.kind,
        tokens: scene.tokens.length,
        userAgent: navigator.userAgent,
        viewport: `${viewport.width}x${viewport.height}`,
      };

      window.__mapBenchmark = finished;
      setResult(finished);
    };

    void run();

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(handle);
      renderer?.destroy();
    };
  }, []);

  return (
    <main className="fixed inset-0 bg-black">
      <div className="absolute inset-0" data-map-benchmark ref={hostRef} />
      {result ? (
        <pre
          className="absolute left-2 top-2 max-h-[90vh] overflow-auto rounded bg-black/80 p-3 text-xs text-amber-100"
          data-map-benchmark-result
          dir="ltr"
        >
          {JSON.stringify(result, null, 2)}
        </pre>
      ) : null}
    </main>
  );
}
