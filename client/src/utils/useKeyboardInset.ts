import { useEffect } from 'react';

/** Smaller differences are caused by browser toolbars, not by a keyboard */
const minKeyboardHeight = 100;
/** Space left between the focused field and the edge of the visible area */
const fieldMargin = 24;
/** How long after focusing a field the keyboard is expected to open */
const keyboardOpenTimeout = 1000;

const textInputTypes = [
  'text',
  'email',
  'number',
  'tel',
  'search',
  'url',
  'password',
];

interface VerticalRange {
  top: number;
  bottom: number;
}

/**
 * Styles for keeping a MUI dialog in the area above the on-screen keyboard.
 * Requires useKeyboardInset to be in use on the page.
 */
export const keyboardAwareDialogSx = {
  'html[data-keyboard-open] & .MuiDialog-container': {
    position: 'relative',
    top: 'var(--visible-offset-top)',
    height: 'var(--visible-height)',
  },
  'html[data-keyboard-open] & .MuiDialog-paper': {
    marginTop: '8px',
    marginBottom: '8px',
    maxHeight: 'calc(100% - 16px)',
  },
  // In very low spaces (landscape) scroll the entire dialog instead of squeezing the content out
  'html[data-keyboard-open] & .MuiDialogContent-root': {
    minHeight: '6rem',
  },
};

/**
 * Height of the layout viewport covered by the on-screen keyboard.
 * Multiplying by scale cancels out the effect of pinch zoom.
 */
export function getKeyboardInset(
  layoutHeight: number,
  viewport: Pick<VisualViewport, 'height' | 'scale'>,
) {
  const inset = Math.round(layoutHeight - viewport.height * viewport.scale);
  return inset >= minKeyboardHeight ? inset : 0;
}

/**
 * How much should be scrolled to make the field visible? Zero if it already is.
 */
export function getScrollDelta(
  field: VerticalRange,
  visible: VerticalRange,
  caretAtEnd = false,
) {
  if (field.bottom - field.top > visible.bottom - visible.top) {
    // The field doesn't fit: only follow the caret when its position is known
    return caretAtEnd ? Math.max(0, field.bottom - visible.bottom) : 0;
  }
  if (field.bottom > visible.bottom) {
    return field.bottom - visible.bottom;
  }
  return Math.min(0, field.top - visible.top);
}

function isTextField(element: EventTarget | null): element is HTMLElement {
  return (
    element instanceof HTMLTextAreaElement ||
    (element instanceof HTMLInputElement &&
      textInputTypes.includes(element.type))
  );
}

function isCaretAtEnd(element: HTMLElement) {
  return (
    element instanceof HTMLTextAreaElement &&
    element.selectionEnd === element.value.length
  );
}

function getScrollableAncestors(element: HTMLElement) {
  const ancestors: HTMLElement[] = [];
  for (
    let parent = element.parentElement;
    parent && parent !== document.body;
    parent = parent.parentElement
  ) {
    if (
      parent.scrollHeight > parent.clientHeight &&
      ['auto', 'scroll'].includes(getComputedStyle(parent).overflowY)
    ) {
      ancestors.push(parent);
    }
  }
  return ancestors;
}

function scrollFieldIntoVisibleArea(
  field: HTMLElement,
  viewport: VisualViewport,
) {
  const caretAtEnd = isCaretAtEnd(field);
  // Scroll margin tells the space reserved for fixed elements on top of the page
  const scrollMarginTop =
    parseFloat(getComputedStyle(field).scrollMarginTop) || 0;
  const visible = {
    top: Math.max(viewport.offsetTop + fieldMargin, scrollMarginTop),
    bottom: viewport.offsetTop + viewport.height - fieldMargin,
  };

  for (const container of getScrollableAncestors(field)) {
    const containerRect = container.getBoundingClientRect();
    container.scrollTop += getScrollDelta(
      field.getBoundingClientRect(),
      {
        top: Math.max(visible.top, containerRect.top),
        bottom: Math.min(visible.bottom, containerRect.bottom),
      },
      caretAtEnd,
    );
  }

  // The page behind a dialog must stay still
  if (!field.closest('[role="dialog"]')) {
    const delta = getScrollDelta(
      field.getBoundingClientRect(),
      visible,
      caretAtEnd,
    );
    if (delta) {
      window.scrollBy(0, delta);
    }
  }
}

/**
 * Keeps text fields visible when the on-screen keyboard of a mobile device is open.
 *
 * Exposes the state of the keyboard on the root element for styling:
 * - data-keyboard-open: attribute present when the keyboard covers part of the page
 * - --keyboard-inset: height of the covered area
 * - --visible-height, --visible-offset-top: the area that is left visible
 *
 * Browsers that resize the page for the keyboard (interactive-widget=resizes-content)
 * always have an inset of 0.
 */
export function useKeyboardInset() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport || !window.matchMedia?.('(any-pointer: coarse)').matches) {
      return;
    }

    const root = document.documentElement;
    let focusedAt = -Infinity;
    let scrollTimeout: ReturnType<typeof setTimeout>;

    function clearStyles() {
      root.removeAttribute('data-keyboard-open');
      root.style.removeProperty('--keyboard-inset');
      root.style.removeProperty('--visible-height');
      root.style.removeProperty('--visible-offset-top');
    }

    function updateStyles() {
      const inset = getKeyboardInset(root.clientHeight, viewport);
      if (!inset) {
        clearStyles();
        return;
      }
      root.setAttribute('data-keyboard-open', '');
      root.style.setProperty('--keyboard-inset', `${inset}px`);
      root.style.setProperty(
        '--visible-height',
        `${root.clientHeight - inset}px`,
      );
      // When zoomed in, the offset follows panning - don't move dialogs along with it
      root.style.setProperty(
        '--visible-offset-top',
        `${viewport.scale > 1.01 ? 0 : viewport.offsetTop}px`,
      );
    }

    function scheduleScroll(delay: number) {
      clearTimeout(scrollTimeout);
      scrollTimeout = setTimeout(() => {
        if (isTextField(document.activeElement)) {
          scrollFieldIntoVisibleArea(document.activeElement, viewport);
        }
      }, delay);
    }

    function handleResize() {
      updateStyles();
      // Only react to the keyboard opening, so that the user can scroll freely afterwards
      if (performance.now() - focusedAt < keyboardOpenTimeout) {
        scheduleScroll(100);
      }
    }

    function handleFocus(event: FocusEvent) {
      if (isTextField(event.target)) {
        focusedAt = performance.now();
        // The keyboard might already be open, in which case there will be no resize
        scheduleScroll(300);
      }
    }

    function handleInput(event: Event) {
      // Multiline fields grow while typing
      if (isTextField(event.target) && isCaretAtEnd(event.target)) {
        scheduleScroll(0);
      }
    }

    updateStyles();
    viewport.addEventListener('resize', handleResize);
    viewport.addEventListener('scroll', updateStyles);
    document.addEventListener('focusin', handleFocus);
    document.addEventListener('input', handleInput);
    return () => {
      clearTimeout(scrollTimeout);
      clearStyles();
      viewport.removeEventListener('resize', handleResize);
      viewport.removeEventListener('scroll', updateStyles);
      document.removeEventListener('focusin', handleFocus);
      document.removeEventListener('input', handleInput);
    };
  }, []);
}
