"use client";

import { type ReactNode } from "react";

type Tab = {
  id: string;
  label: string;
  content: ReactNode;
};

export function Tabs({
  tabs,
  activeTab,
  onTabChange,
  hideTabButtonsForIds
}: {
  tabs: Tab[];
  activeTab: string;
  onTabChange: (tabId: string) => void;
  hideTabButtonsForIds?: readonly string[];
}) {
  const headerTabs = hideTabButtonsForIds?.length
    ? tabs.filter((t) => !hideTabButtonsForIds.includes(t.id))
    : tabs;

  return (
    <div className="space-y-4">
      {/* Tab buttons */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200">
        {headerTabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={[
                "px-4 py-2 text-sm font-semibold border-b-2 transition-colors",
                isActive
                  ? "border-slate-900 text-slate-900"
                  : "border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300"
              ].join(" ")}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab content */}
      <div>
        {tabs.find((tab) => tab.id === activeTab)?.content}
      </div>
    </div>
  );
}
