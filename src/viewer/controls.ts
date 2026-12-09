import type { Point, SkyMotion } from './motion';

/** How far an arrow key pushes the view, as a share of the viewport's short side. */
const NUDGE = 0.18;

/** True when an arrow key pressed on `target` scrolls it, or something it sits in, natively. */
function scrollsWithKey(target: EventTarget | null, key: string): boolean {
  const vertical = key === 'ArrowUp' || key === 'ArrowDown';
  if (!vertical && key !== 'ArrowLeft' && key !== 'ArrowRight') return false;
  for (let node = target instanceof Element ? target : null; node; node = node.parentElement) {
    // More than a pixel of room: fractional layout can leave a stray pixel of overflow.
    const room = vertical ? node.scrollHeight - node.clientHeight : node.scrollWidth - node.clientWidth;
    if (room <= 1) continue;
    const style = getComputedStyle(node);
    const overflow = vertical ? style.overflowY : style.overflowX;
    if (overflow === 'auto' || overflow === 'scroll') return true;
  }
  return false;
}

/**
 * Pointer, wheel, touch and keyboard input for the sky. It turns DOM events
 * into calls on a SkyMotion, which does the moving, and looks after what only
 * the page has: listeners, pointer capture, the cursor, element coordinates,
 * wheel units and which keys are free to take. Pointer and release times are
 * read from performance.now(), the clock the frame loop's timestamps share.
 *
 * App code that wants a flight or a zoom calls the SkyMotion directly.
 */
export class SkyControls {
  private readonly pointers = new Map<number, Point>();
  private readonly abort = new AbortController();
  /** How many holds are in force (see hold). */
  private holds = 0;

  constructor(
    private readonly motion: SkyMotion,
    private readonly element: HTMLElement,
  ) {
    const options = { signal: this.abort.signal };
    element.addEventListener('pointerdown', this.onPointerDown, options);
    element.addEventListener('pointermove', this.onPointerMove, options);
    element.addEventListener('pointerup', this.onPointerUp, options);
    element.addEventListener('pointercancel', this.onPointerUp, options);
    element.addEventListener('wheel', this.onWheel, { ...options, passive: false });
    element.addEventListener('dblclick', this.onDoubleClick, options);
    window.addEventListener('keydown', this.onKeyDown, options);
    element.style.touchAction = 'none';
    element.style.cursor = 'grab';
  }

  dispose(): void {
    this.abort.abort();
  }

  /**
   * Zoom with the wheel over another element too, such as an overlay that
   * sits on top of the sky. Returns a function that stops listening.
   */
  listenForWheel(element: HTMLElement): () => void {
    element.addEventListener('wheel', this.onWheel, { signal: this.abort.signal, passive: false });
    return () => element.removeEventListener('wheel', this.onWheel);
  }

  /**
   * Leave new pointers on the sky alone until the returned function is
   * called, as while the compare view's divider is dragged: a second finger
   * landing on the sky then neither pans nor, with the first, pinches. A
   * pointer already pressing on the sky carries on. Calling the returned
   * function again does nothing.
   */
  hold(): () => void {
    this.holds += 1;
    let held = true;
    return () => {
      if (held) this.holds -= 1;
      held = false;
    };
  }

  private local(event: MouseEvent): Point {
    const rect = this.element.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (this.holds > 0) return;
    this.element.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, this.local(event));
    this.element.style.cursor = 'grabbing';
    this.motion.press([...this.pointers.values()]);
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    const pointer = this.pointers.get(event.pointerId);
    if (!pointer) return;
    Object.assign(pointer, this.local(event));
    this.motion.drag([...this.pointers.values()], performance.now());
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (!this.pointers.delete(event.pointerId)) return;
    if (this.element.hasPointerCapture(event.pointerId)) this.element.releasePointerCapture(event.pointerId);
    if (this.pointers.size === 0) this.element.style.cursor = 'grab';
    this.motion.release([...this.pointers.values()], performance.now());
  };

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const { x, y } = this.local(event);
    const lines = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.motion.view.height : 1;
    // Trackpad pinches arrive as ctrl+wheel with small deltas.
    const rate = event.ctrlKey ? 0.012 : 0.0018;
    this.motion.wheel(Math.max(-240, Math.min(240, event.deltaY * lines)) * rate, x, y);
  };

  private readonly onDoubleClick = (event: MouseEvent): void => {
    const { x, y } = this.local(event);
    this.motion.zoomBy(event.shiftKey ? 2.5 : 0.4, x, y);
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    // A focused widget that has already used the key keeps it. The backdrop
    // picker, for one, moves between its options with the arrows.
    if (event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    // So does a list that scrolls. Taking its arrows would leave it out of reach of the keyboard.
    if (scrollsWithKey(event.target, event.key)) return;
    const { motion } = this;
    switch (event.key) {
      case 'ArrowLeft': motion.nudge(NUDGE, 0); break;
      case 'ArrowRight': motion.nudge(-NUDGE, 0); break;
      case 'ArrowUp': motion.nudge(0, NUDGE); break;
      case 'ArrowDown': motion.nudge(0, -NUDGE); break;
      case '+': case '=': motion.zoomBy(0.5); break;
      case '-': case '_': motion.zoomBy(2); break;
      default: return;
    }
    event.preventDefault();
  };
}
