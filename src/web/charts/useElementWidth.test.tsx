import { act, cleanup, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FALLBACK_WIDTH, useElementWidth } from "./useElementWidth.js";

/**
 * A ResizeObserver stand-in: jsdom has no ResizeObserver, so tests install it as the
 * global and deliver observations by hand with report().
 */
class StubResizeObserver {
  static instances: StubResizeObserver[] = [];

  observed: Element[] = [];
  disconnected = false;

  constructor(readonly callback: ResizeObserverCallback) {
    StubResizeObserver.instances.push(this);
  }

  observe(element: Element): void {
    this.observed.push(element);
  }

  unobserve(): void {}

  disconnect(): void {
    this.disconnected = true;
  }

  /** Delivers one observation with the given content width. */
  report(width: number): void {
    const entry = { contentRect: { width } } as unknown as ResizeObserverEntry;
    this.callback([entry], this);
  }
}

/** A component that renders the observed width of the div it holds a ref for. */
function WidthProbe() {
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref);
  return (
    <div>
      <div ref={ref} data-testid="box" />
      <span data-testid="width">{width}</span>
    </div>
  );
}

describe("useElementWidth", () => {
  beforeEach(() => {
    StubResizeObserver.instances = [];
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("returns the fallback width when ResizeObserver is unavailable, as in jsdom", () => {
    expect(FALLBACK_WIDTH).toBe(640);
    render(<WidthProbe />);
    expect(screen.getByTestId("width").textContent).toBe("640");
  });

  it("observes the referenced element and returns its content width", () => {
    vi.stubGlobal("ResizeObserver", StubResizeObserver);
    render(<WidthProbe />);
    const observer = StubResizeObserver.instances[0];
    expect(observer).toBeDefined();
    expect(observer?.observed).toEqual([screen.getByTestId("box")]);
    act(() => {
      observer?.report(321);
    });
    expect(screen.getByTestId("width").textContent).toBe("321");
  });

  it("follows later observations", () => {
    vi.stubGlobal("ResizeObserver", StubResizeObserver);
    render(<WidthProbe />);
    const observer = StubResizeObserver.instances[0];
    act(() => {
      observer?.report(321);
    });
    act(() => {
      observer?.report(100);
    });
    expect(screen.getByTestId("width").textContent).toBe("100");
  });

  it("disconnects the observer when the component unmounts", () => {
    vi.stubGlobal("ResizeObserver", StubResizeObserver);
    render(<WidthProbe />);
    cleanup();
    expect(StubResizeObserver.instances[0]?.disconnected).toBe(true);
  });
});
