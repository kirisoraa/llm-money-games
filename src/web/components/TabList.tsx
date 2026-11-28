/**
 * The tab list of the app, after the WAI-ARIA tab pattern. Only the selected tab is in the tab order. The
 * arrow keys move to the next or previous tab (wrapping at the ends), Home goes to the first tab and End to
 * the last. Moving with the keys also selects the tab and moves the focus to it.
 */

import { type KeyboardEvent, useRef } from "react";
import type { TabId } from "../tabs.js";

export interface TabItem {
  id: TabId;
  label: string;
}

/** The DOM id of a tab button. */
export function tabElementId(prefix: string, id: TabId): string {
  return `${prefix}-tab-${id}`;
}

/** The DOM id of a tab panel. */
export function panelElementId(prefix: string, id: TabId): string {
  return `${prefix}-panel-${id}`;
}

interface TabListProps {
  label: string;
  idPrefix: string;
  tabs: readonly TabItem[];
  selected: TabId;
  onSelect: (id: TabId) => void;
}

export function TabList({ label, idPrefix, tabs, selected, onSelect }: TabListProps) {
  const buttons = useRef(new Map<TabId, HTMLButtonElement>());

  const selectAt = (index: number): void => {
    const tab = tabs[index];
    if (tab === undefined) {
      return;
    }
    onSelect(tab.id);
    buttons.current.get(tab.id)?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const last = tabs.length - 1;
    switch (event.key) {
      case "ArrowRight":
        selectAt(index === last ? 0 : index + 1);
        break;
      case "ArrowLeft":
        selectAt(index === 0 ? last : index - 1);
        break;
      case "Home":
        selectAt(0);
        break;
      case "End":
        selectAt(last);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  return (
    <div role="tablist" aria-label={label} className="tablist">
      {tabs.map((tab, index) => {
        const isSelected = tab.id === selected;
        return (
          <button
            key={tab.id}
            ref={(node) => {
              if (node === null) {
                buttons.current.delete(tab.id);
              } else {
                buttons.current.set(tab.id, node);
              }
            }}
            id={tabElementId(idPrefix, tab.id)}
            type="button"
            role="tab"
            className="tab"
            aria-selected={isSelected}
            aria-controls={panelElementId(idPrefix, tab.id)}
            tabIndex={isSelected ? 0 : -1}
            onClick={() => onSelect(tab.id)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
