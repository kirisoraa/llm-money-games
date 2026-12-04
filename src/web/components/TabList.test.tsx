import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TABS, type TabId } from "../tabs.js";
import { TabList } from "./TabList.js";

/** The tab list with the app's tabs, and the selection held in state, as in the app. */
function Harness({ onChange }: { onChange?: (id: TabId) => void }) {
  const [selected, setSelected] = useState<TabId>("setup");
  return (
    <TabList
      label="Sections"
      idPrefix="test"
      tabs={TABS}
      selected={selected}
      onSelect={(id) => {
        onChange?.(id);
        setSelected(id);
      }}
    />
  );
}

function tabs(): HTMLElement[] {
  return screen.getAllByRole("tab");
}

function selectedTab(): HTMLElement {
  return screen.getByRole("tab", { selected: true });
}

describe("TabList", () => {
  afterEach(() => {
    cleanup();
  });

  it("puts the tabs in a tablist, with only the selected tab in the tab order", () => {
    render(<Harness />);
    expect(screen.getByRole("tablist", { name: "Sections" })).toBeTruthy();
    expect(tabs()).toHaveLength(TABS.length);
    expect(selectedTab().textContent).toBe("Setup");
    expect(selectedTab().tabIndex).toBe(0);
    for (const tab of tabs().slice(1)) {
      expect(tab.tabIndex).toBe(-1);
      expect(tab.getAttribute("aria-selected")).toBe("false");
    }
  });

  it("links each tab to its panel", () => {
    render(<Harness />);
    for (const tab of tabs()) {
      expect(tab.getAttribute("aria-controls")).toBe(tab.id.replace("-tab-", "-panel-"));
    }
  });

  it("moves to the next tab with ArrowRight and focuses it", () => {
    const onChange = vi.fn<(id: TabId) => void>();
    render(<Harness onChange={onChange} />);
    fireEvent.keyDown(selectedTab(), { key: "ArrowRight" });
    expect(selectedTab().textContent).toBe("Game 1 Prize draw");
    expect(document.activeElement).toBe(selectedTab());
    expect(onChange).toHaveBeenLastCalledWith("game1");
  });

  it("wraps from the last tab to the first with ArrowRight, and back with ArrowLeft", () => {
    render(<Harness />);
    const last = TABS.at(-1)?.label;
    expect(last).toBe("Visualizations");
    fireEvent.keyDown(selectedTab(), { key: "End" });
    expect(selectedTab().textContent).toBe(last);
    fireEvent.keyDown(selectedTab(), { key: "ArrowRight" });
    expect(selectedTab().textContent).toBe("Setup");
    fireEvent.keyDown(selectedTab(), { key: "ArrowLeft" });
    expect(selectedTab().textContent).toBe(last);
  });

  it("reaches the visualizations tab with the arrow keys, after Game 5", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("tab", { name: "Game 5 The ultimatum" }));
    fireEvent.keyDown(selectedTab(), { key: "ArrowRight" });
    expect(selectedTab().textContent).toBe("Visualizations");
    fireEvent.keyDown(selectedTab(), { key: "ArrowRight" });
    expect(selectedTab().textContent).toBe("Setup");
  });

  it("goes to the first tab with Home and to the last with End", () => {
    render(<Harness />);
    fireEvent.keyDown(selectedTab(), { key: "End" });
    expect(document.activeElement).toBe(selectedTab());
    fireEvent.keyDown(selectedTab(), { key: "Home" });
    expect(selectedTab().textContent).toBe("Setup");
    expect(document.activeElement).toBe(selectedTab());
  });

  it("ignores other keys", () => {
    render(<Harness />);
    fireEvent.keyDown(selectedTab(), { key: "a" });
    fireEvent.keyDown(selectedTab(), { key: "Enter" });
    expect(selectedTab().textContent).toBe("Setup");
  });

  it("selects a tab on click", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("tab", { name: "Game 3 Magic Money Machine" }));
    expect(selectedTab().textContent).toBe("Game 3 Magic Money Machine");
  });
});
