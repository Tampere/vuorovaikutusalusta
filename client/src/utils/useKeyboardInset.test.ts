import { act, renderHook } from '@testing-library/react';
import {
  getKeyboardInset,
  getScrollDelta,
  useKeyboardInset,
} from './useKeyboardInset';

describe('getKeyboardInset', () => {
  it('returns the height covered by the keyboard', () => {
    expect(getKeyboardInset(800, { height: 500, scale: 1 })).toBe(300);
  });

  it('ignores browser toolbars and pinch zoom', () => {
    expect(getKeyboardInset(800, { height: 740, scale: 1 })).toBe(0);
    expect(getKeyboardInset(800, { height: 860, scale: 1 })).toBe(0);
    expect(getKeyboardInset(800, { height: 400, scale: 2 })).toBe(0);
  });

  it('detects the keyboard when zoomed in', () => {
    expect(getKeyboardInset(800, { height: 250, scale: 2 })).toBe(300);
  });
});

describe('getScrollDelta', () => {
  const visible = { top: 50, bottom: 450 };

  it('does not scroll when the field is visible', () => {
    expect(getScrollDelta({ top: 100, bottom: 150 }, visible)).toBe(0);
  });

  it('scrolls down to a field below and up to a field above', () => {
    expect(getScrollDelta({ top: 600, bottom: 650 }, visible)).toBe(200);
    expect(getScrollDelta({ top: 10, bottom: 60 }, visible)).toBe(-40);
  });

  it('follows only the caret in a field that does not fit', () => {
    const field = { top: 0, bottom: 600 };
    expect(getScrollDelta(field, visible)).toBe(0);
    expect(getScrollDelta(field, visible, true)).toBe(150);
  });
});

describe('useKeyboardInset', () => {
  const root = document.documentElement;
  let viewport: EventTarget & {
    height: number;
    scale: number;
    offsetTop: number;
  };

  beforeEach(() => {
    viewport = Object.assign(new EventTarget(), {
      height: 800,
      scale: 1,
      offsetTop: 0,
    });
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: viewport,
    });
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: true }),
    });
    Object.defineProperty(root, 'clientHeight', {
      configurable: true,
      value: 800,
    });
  });

  function resize(height: number, offsetTop = 0) {
    act(() => {
      Object.assign(viewport, { height, offsetTop });
      viewport.dispatchEvent(new Event('resize'));
    });
  }

  it('exposes the visible area while the keyboard is open', () => {
    const { unmount } = renderHook(() => useKeyboardInset());
    expect(root.hasAttribute('data-keyboard-open')).toBe(false);

    resize(500, 40);
    expect(root.hasAttribute('data-keyboard-open')).toBe(true);
    expect(root.style.getPropertyValue('--keyboard-inset')).toBe('300px');
    expect(root.style.getPropertyValue('--visible-height')).toBe('500px');
    expect(root.style.getPropertyValue('--visible-offset-top')).toBe('40px');

    resize(800);
    expect(root.hasAttribute('data-keyboard-open')).toBe(false);
    expect(root.style.getPropertyValue('--keyboard-inset')).toBe('');

    resize(500);
    unmount();
    expect(root.hasAttribute('data-keyboard-open')).toBe(false);
  });
});
