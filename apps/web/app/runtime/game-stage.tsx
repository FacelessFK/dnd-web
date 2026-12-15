'use client';

import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

// Full-screen "game view" shell: the board fills the window and everything
// else becomes an overlay. It owns layout only; the cockpit still owns every
// piece of state and every server command, and passes the pieces in as slots.

export type GameStageProps = {
  /** Compact turn/movement readouts shown over the top of the board. */
  hud: ReactNode;
  /** The tactical map element. */
  map: ReactNode;
  /** Acting-token and movement controls pinned to the bottom edge. */
  dock: ReactNode;
  drawerOpen: boolean;
  labels: {
    drawer: string;
    exit: string;
  };
  onExit: () => void;
  onToggleDrawer: () => void;
};

export function GameStage(props: GameStageProps) {
  const { drawerOpen, onExit, onToggleDrawer } = props;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }

      if (drawerOpen) {
        onToggleDrawer();
      } else {
        onExit();
      }
    };

    window.addEventListener('keydown', onKeyDown);

    // The page behind a full-screen board should not scroll under the wheel.
    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = 'hidden';

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [drawerOpen, onExit, onToggleDrawer]);

  if (typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      className="fixed inset-0 z-40 overflow-hidden bg-[#050405]"
      data-game-stage
    >
      <div className="absolute inset-0">{props.map}</div>

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-3">
        <button
          className="pointer-events-auto rounded-xl border border-amber-300/30 bg-black/65 px-3 py-2 text-xs font-black text-amber-100 backdrop-blur transition hover:border-amber-200 hover:bg-amber-300/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
          onClick={onExit}
          type="button"
        >
          {props.labels.exit}
        </button>
        <div className="pointer-events-auto max-h-[38vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-amber-400/20 bg-black/60 p-2 backdrop-blur [&_*]:text-xs">
          {props.hud}
        </div>
        <button
          aria-expanded={drawerOpen}
          className="pointer-events-auto rounded-xl border border-amber-300/30 bg-black/65 px-3 py-2 text-xs font-black text-amber-100 backdrop-blur transition hover:border-amber-200 hover:bg-amber-300/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
          onClick={onToggleDrawer}
          type="button"
        >
          {props.labels.drawer}
        </button>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center p-3">
        <div className="pointer-events-auto w-full max-w-4xl rounded-2xl border border-amber-400/20 bg-black/70 p-2 backdrop-blur">
          {props.dock}
        </div>
      </div>

      {drawerOpen ? (
        <button
          aria-label={props.labels.drawer}
          className="absolute inset-0 z-[45] cursor-default bg-black/55"
          onClick={onToggleDrawer}
          tabIndex={-1}
          type="button"
        />
      ) : null}
    </div>,
    document.body,
  );
}
