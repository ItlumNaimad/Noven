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

    // Natychmiastowe podniesienie wizualne na szczyt DOM bez niszczenia komponentu w Solid Store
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

    setIsDragging(true);

    const handlePointerMove = (moveEvt: PointerEvent) => {
      const moveX = moveEvt.clientX - startMouseX;
      const moveY = moveEvt.clientY - startMouseY;

      let targetX = startX + moveX;
      let targetY = startY + moveY;

      // Ograniczenie dolne, by okno nie wyjechało poza obszar roboczy
      targetX = Math.max(16, targetX);
      targetY = Math.max(16, targetY);

      // Przyciąganie do siatki (20px) w czasie rzeczywistym
      if (props.snapToGrid) {
        targetX = Math.round(targetX / 20) * 20;
        targetY = Math.round(targetY / 20) * 20;
      }

      latestX = targetX;
      latestY = targetY;

      // Prawdziwa aktualizacja pozycji w czasie rzeczywistym!
      if (containerRef) {
        containerRef.style.left = `${targetX}px`;
        containerRef.style.top = `${targetY}px`;
      }

      if (hudRef) {
        hudRef.textContent = `X: ${targetX}px • Y: ${targetY}px`;
      }
    };

    const handlePointerUp = () => {
      if (containerRef) {
        try {
          if (containerRef.hasPointerCapture(pointerId)) {
            containerRef.releasePointerCapture(pointerId);
          }
        } catch (_) {}
        containerRef.style.zIndex = '';
      }

      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);

      setCurrentX(latestX);
      setCurrentY(latestY);
      setIsDragging(false);

      // Atomowy zapis do bentoStore po puszczeniu myszki
      updateWidgetGeometry(props.widget.id, { x: latestX, y: latestY, bringToFront: true });
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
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

    setIsResizing(true);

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

      // Prawdziwa aktualizacja rozmiaru w czasie rzeczywistym!
      if (containerRef) {
        if (type === 'both' || type === 'width') {
          containerRef.style.width = `${targetW}px`;
        }
        if (type === 'both' || type === 'height') {
          containerRef.style.height = `${targetH}px`;
        }
      }

      if (hudRef) {
        const dispW = type === 'height' ? startW : targetW;
        const dispH = type === 'width' ? startH : targetH;
        hudRef.textContent = `${dispW} × ${dispH} px`;
      }
    };

    const handlePointerUp = () => {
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

      setCurrentW(latestW);
      setCurrentH(latestH);
      setIsResizing(false);

      // Atomowy zapis do bentoStore po puszczeniu myszki
      updateWidgetGeometry(props.widget.id, {
        width: latestW,
        height: latestH,
        bringToFront: true,
      });
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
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
