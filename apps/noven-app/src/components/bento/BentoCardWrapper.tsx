import { type Component, createSignal, createEffect, Show, type JSX } from 'solid-js';
import {
  type BentoWidgetConfig,
  updateWidgetGeometry,
} from '../../stores/bentoStore';

interface BentoCardWrapperProps {
  widget: BentoWidgetConfig;
  isCanvasMode: boolean;
  snapToGrid: boolean;
  children: JSX.Element;
}

export const BentoCardWrapper: Component<BentoCardWrapperProps> = (props) => {
  let containerRef: HTMLDivElement | undefined;
  let hudRef: HTMLDivElement | undefined;

  const [currentX, setCurrentX] = createSignal(props.widget.x ?? 32);
  const [currentY, setCurrentY] = createSignal(props.widget.y ?? 24);
  const [currentW, setCurrentW] = createSignal(props.widget.width ?? 490);
  const [currentH, setCurrentH] = createSignal(props.widget.height ?? 360);

  const [isDragging, setIsDragging] = createSignal(false);
  const [isResizing, setIsResizing] = createSignal(false);

  // Synchronizacja z zewnętrznymi zmianami stanu (np. zmiana presetu, reset, auto-arrange)
  createEffect(() => {
    if (!isDragging()) {
      const newX = props.widget.x ?? 32;
      const newY = props.widget.y ?? 24;
      setCurrentX(newX);
      setCurrentY(newY);
      if (containerRef) {
        containerRef.style.left = `${newX}px`;
        containerRef.style.top = `${newY}px`;
      }
    }
    if (!isResizing()) {
      const newW = props.widget.width ?? 490;
      const newH = props.widget.height ?? 360;
      setCurrentW(newW);
      setCurrentH(newH);
      if (containerRef) {
        containerRef.style.width = `${newW}px`;
        containerRef.style.height = props.widget.collapsed ? 'auto' : `${newH}px`;
      }
    }
  });

  // ==================== 1. PŁYNNA OBSŁUGA PRZECIĄGANIA W CZASIE RZECZYWISTYM ====================
  const handlePointerDown = (e: PointerEvent) => {
    if (!props.isCanvasMode) return;

    const target = e.target as HTMLElement;
    // Nie inicjujemy przeciągania jeśli kliknięto w interaktywną kontrolkę
    if (
      target.closest(
        'button, input, select, textarea, a, .bento-control-btn, .bento-action-btn, .bento-task-checkbox, .bento-resize-corner, .bento-resize-edge-r, .bento-resize-edge-b'
      )
    ) {
      return;
    }

    // Sprawdzamy czy kliknięto w nagłówek karty
    if (!target.closest('.bento-card-header')) {
      return;
    }

    e.preventDefault();

    // Natychmiastowe podniesienie wizualne na szczyt DOM
    if (containerRef) {
      containerRef.style.zIndex = '9999';
      try {
        containerRef.setPointerCapture(e.pointerId);
      } catch (_) {}
    }

    const startMouseX = e.clientX;
    const startMouseY = e.clientY;
    const startX = currentX();
    const startY = currentY();
    const pointerId = e.pointerId;

    let latestX = startX;
    let latestY = startY;
    let rafId: number | null = null;

    setIsDragging(true);

    const updatePosition = () => {
      rafId = null;
      if (containerRef) {
        containerRef.style.left = `${latestX}px`;
        containerRef.style.top = `${latestY}px`;
      }
      setCurrentX(latestX);
      setCurrentY(latestY);

      if (hudRef) {
        hudRef.textContent = `X: ${latestX}px • Y: ${latestY}px`;
      }
    };

    const handlePointerMove = (moveEvt: PointerEvent) => {
      const moveX = moveEvt.clientX - startMouseX;
      const moveY = moveEvt.clientY - startMouseY;

      let targetX = startX + moveX;
      let targetY = startY + moveY;

      // Ograniczenie dolne, by okno nie wyjechało poza obszar roboczy
      targetX = Math.max(16, targetX);
      targetY = Math.max(16, targetY);

      // Przyciąganie do siatki (20px)
      if (props.snapToGrid) {
        targetX = Math.round(targetX / 20) * 20;
        targetY = Math.round(targetY / 20) * 20;
      }

      latestX = targetX;
      latestY = targetY;

      if (!rafId) {
        rafId = requestAnimationFrame(updatePosition);
      }
    };

    const handlePointerUp = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }

      if (containerRef) {
        try {
          if (containerRef.hasPointerCapture(pointerId)) {
            containerRef.releasePointerCapture(pointerId);
          }
        } catch (_) {}
        containerRef.style.zIndex = '';
        containerRef.removeEventListener('pointermove', handlePointerMove);
        containerRef.removeEventListener('pointerup', handlePointerUp);
        containerRef.removeEventListener('pointercancel', handlePointerUp);
      }

      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);

      if (containerRef) {
        containerRef.style.left = `${latestX}px`;
        containerRef.style.top = `${latestY}px`;
      }
      setCurrentX(latestX);
      setCurrentY(latestY);
      setIsDragging(false);

      // Atomowy zapis do bentoStore po puszczeniu myszki
      updateWidgetGeometry(props.widget.id, { x: latestX, y: latestY, bringToFront: true });
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    if (containerRef) {
      containerRef.addEventListener('pointermove', handlePointerMove, { passive: true });
      containerRef.addEventListener('pointerup', handlePointerUp);
      containerRef.addEventListener('pointercancel', handlePointerUp);
    }
  };

  // ==================== 2. PŁYNNA OBSŁUGA SKALOWANIA W CZASIE RZECZYWISTYM ====================
  const startResize = (e: PointerEvent, type: 'both' | 'width' | 'height') => {
    e.stopPropagation();
    e.preventDefault();

    if (containerRef) {
      containerRef.style.zIndex = '9999';
    }

    const handleElem = e.currentTarget as HTMLElement;
    try {
      handleElem.setPointerCapture(e.pointerId);
    } catch (_) {}

    const startMouseX = e.clientX;
    const startMouseY = e.clientY;
    const startW = currentW();
    const startH = currentH();
    const pointerId = e.pointerId;

    let latestW = startW;
    let latestH = startH;
    let rafId: number | null = null;

    setIsResizing(true);

    const updateSize = () => {
      rafId = null;
      if (containerRef) {
        if (type === 'both' || type === 'width') {
          containerRef.style.width = `${latestW}px`;
        }
        if (type === 'both' || type === 'height') {
          containerRef.style.height = `${latestH}px`;
        }
      }
      if (type === 'both' || type === 'width') {
        setCurrentW(latestW);
      }
      if (type === 'both' || type === 'height') {
        setCurrentH(latestH);
      }

      if (hudRef) {
        const dispW = type === 'height' ? startW : latestW;
        const dispH = type === 'width' ? startH : latestH;
        hudRef.textContent = `${dispW} × ${dispH} px`;
      }
    };

    const handlePointerMove = (moveEvt: PointerEvent) => {
      const dw = moveEvt.clientX - startMouseX;
      const dh = moveEvt.clientY - startMouseY;

      let targetW = startW + dw;
      let targetH = startH + dh;

      if (props.snapToGrid) {
        targetW = Math.round(targetW / 20) * 20;
        targetH = Math.round(targetH / 20) * 20;
      }

      targetW = Math.max(280, Math.min(2200, targetW));
      targetH = Math.max(160, Math.min(1800, targetH));

      latestW = targetW;
      latestH = targetH;

      if (!rafId) {
        rafId = requestAnimationFrame(updateSize);
      }
    };

    const handlePointerUp = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }

      try {
        if (handleElem.hasPointerCapture(pointerId)) {
          handleElem.releasePointerCapture(pointerId);
        }
      } catch (_) {}

      if (containerRef) {
        containerRef.style.zIndex = '';
      }

      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);

      if (containerRef) {
        if (type === 'both' || type === 'width') {
          containerRef.style.width = `${latestW}px`;
        }
        if (type === 'both' || type === 'height') {
          containerRef.style.height = `${latestH}px`;
        }
      }
      if (type === 'both' || type === 'width') {
        setCurrentW(latestW);
      }
      if (type === 'both' || type === 'height') {
        setCurrentH(latestH);
      }
      setIsResizing(false);

      // Atomowy zapis do bentoStore po puszczeniu myszki
      updateWidgetGeometry(props.widget.id, {
        width: latestW,
        height: latestH,
        bringToFront: true,
      });
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
  };

  return (
    <Show
      when={props.isCanvasMode}
      fallback={
        /* Tryb Siatki Bento (CSS Grid) */
        <div class={`bento-card-wrapper col-span-${props.widget.colSpan} row-span-${props.widget.rowSpan}`}>
          {props.children}
        </div>
      }
    >
      {/* Tryb Swobodnej Kanwy (Canvas Absolute Layout) */}
      <div
        ref={containerRef}
        class={`bento-card-wrapper canvas-mode ${isDragging() ? 'is-dragging' : ''} ${
          isResizing() ? 'is-resizing' : ''
        }`}
        style={{
          left: `${currentX()}px`,
          top: `${currentY()}px`,
          width: `${currentW()}px`,
          height: props.widget.collapsed ? 'auto' : `${currentH()}px`,
          'z-index': isDragging() || isResizing() ? 9999 : props.widget.zIndex || 2,
        }}
        onPointerDown={handlePointerDown}
      >
        {/* Pływający wskaźnik pozycji i rozmiaru (HUD) */}
        <Show when={isDragging() || isResizing()}>
          <div ref={hudRef} class="bento-geometry-hud">
            {isDragging()
              ? `X: ${currentX()}px • Y: ${currentY()}px`
              : `${currentW()} × ${currentH()} px`}
          </div>
        </Show>

        {/* Zawartość Widgetu */}
        {props.children}

        {/* Krawędź skalowania w prawo (Width) */}
        <div
          class="bento-resize-edge-r"
          title="Przeciągnij, aby zmienić szerokość w czasie rzeczywistym"
          onPointerDown={(e) => startResize(e, 'width')}
        />

        {/* Krawędź skalowania w dół (Height) */}
        <Show when={!props.widget.collapsed}>
          <div
            class="bento-resize-edge-b"
            title="Przeciągnij, aby zmienić wysokość w czasie rzeczywistym"
            onPointerDown={(e) => startResize(e, 'height')}
          />
        </Show>

        {/* Narożnik skalowania (Width + Height) */}
        <Show when={!props.widget.collapsed}>
          <div
            class="bento-resize-corner"
            title="Przeciągnij, aby zmienić szerokość i wysokość w czasie rzeczywistym"
            onPointerDown={(e) => startResize(e, 'both')}
          >
            <svg
              width="10"
              height="10"
              viewBox="0 0 10 10"
              fill="none"
              style={{ display: 'block', opacity: '0.6' }}
            >
              <line x1="9" y1="1" x2="1" y2="9" stroke="currentColor" stroke-width="1.5" />
              <line x1="9" y1="5" x2="5" y2="9" stroke="currentColor" stroke-width="1.5" />
            </svg>
          </div>
        </Show>
      </div>
    </Show>
  );
};
