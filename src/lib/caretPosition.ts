/**
 * Obliczanie współrzędnych kursora (karetki) wewnątrz elementu HTMLTextAreaElement
 * na potrzeby pozycjonowania pływającego okna podpowiedzi (IntelliSense).
 */

const PROPERTIES = [
  'boxSizing',
  'width',
  'height',
  'overflowX',
  'overflowY',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'borderStyle',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'fontStyle',
  'fontVariant',
  'fontWeight',
  'fontStretch',
  'fontSize',
  'lineHeight',
  'fontFamily',
  'textAlign',
  'textTransform',
  'textIndent',
  'letterSpacing',
  'wordSpacing',
  'tabSize',
] as const;

export function getCaretCoordinates(
  element: HTMLTextAreaElement,
  position: number
): { top: number; left: number; height: number } {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { top: 0, left: 0, height: 20 };
  }

  const div = document.createElement('div');
  div.id = 'input-textarea-caret-position-mirror-div';
  document.body.appendChild(div);

  const style = div.style;
  const computed = window.getComputedStyle(element);

  style.whiteSpace = 'pre-wrap';
  style.wordBreak = 'break-word';
  style.position = 'absolute';
  style.visibility = 'hidden';
  style.top = '0';
  style.left = '-9999px';

  for (const prop of PROPERTIES) {
    (style as any)[prop] = (computed as any)[prop];
  }

  style.overflow = 'hidden';

  const safePos = Math.max(0, Math.min(position, element.value.length));
  div.textContent = element.value.substring(0, safePos);

  const span = document.createElement('span');
  span.textContent = element.value.substring(safePos) || '.';
  div.appendChild(span);

  const coordinates = {
    top: span.offsetTop + parseInt(computed.borderTopWidth || '0', 10),
    left: span.offsetLeft + parseInt(computed.borderLeftWidth || '0', 10),
    height: parseInt(computed.lineHeight || '20', 10) || parseInt(computed.fontSize || '14', 10) || 20,
  };

  document.body.removeChild(div);
  return coordinates;
}
