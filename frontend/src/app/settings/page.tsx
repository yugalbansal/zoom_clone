"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { RotateCcw, Search } from "lucide-react";
import Navbar from "@/components/Navbar";
import Sidebar from "@/components/Sidebar";
import { api, ApiError } from "@/lib/api";
import { DEFAULT_SETTINGS, type UserSettings } from "@/lib/settings";
import { TABS, type SectionDef, type SettingDef, type SettingKey, type TabDef } from "./settings-meta";
import DevicesSection from "./DevicesSection";
import DataSection from "./DataSection";

function Toggle({ checked, label, onChange }: { checked: boolean; label: string; onChange: (value: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition ${checked ? "bg-zoom-blue" : "bg-gray-300"}`}
    >
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`} />
    </button>
  );
}

function SettingRow({
  def,
  settings,
  onChange,
  highlighted,
}: {
  def: SettingDef;
  settings: UserSettings;
  onChange: (key: SettingKey, value: UserSettings[SettingKey]) => void;
  highlighted: boolean;
}) {
  const value = settings[def.key];
  const modified = JSON.stringify(value) !== JSON.stringify(DEFAULT_SETTINGS[def.key]);
  return (
    <div
      id={`setting-${def.key}`}
      className={`scroll-mt-40 rounded-xl px-2 py-1 transition ${highlighted ? "bg-blue-50 ring-1 ring-zoom-blue" : ""}`}
    >
      <div className="flex items-start justify-between gap-6 py-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            {def.title}
            {modified && (
              <>
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Modified</span>
                <button
                  type="button"
                  onClick={() => onChange(def.key, DEFAULT_SETTINGS[def.key])}
                  className="inline-flex items-center gap-1 text-xs font-medium text-zoom-blue hover:underline"
                >
                  <RotateCcw size={12} aria-hidden /> Reset
                </button>
              </>
            )}
          </p>
          <p className="mt-1 text-sm text-zoom-grey">{def.description}</p>
        </div>
        {def.control.kind === "toggle" && (
          <Toggle checked={Boolean(value)} label={def.title} onChange={next => onChange(def.key, next)} />
        )}
        {def.control.kind === "select" && (
          <select
            aria-label={def.title}
            value={String(value)}
            onChange={event => onChange(def.key, event.target.value as UserSettings[SettingKey])}
            className="shrink-0 rounded-lg border border-zoom-border px-3 py-2 text-sm"
          >
            {def.control.options.map(option => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        )}
        {def.control.kind === "duration" && (
          <select
            aria-label={def.title}
            value={Number(value)}
            onChange={event => onChange(def.key, Number(event.target.value))}
            className="shrink-0 rounded-lg border border-zoom-border px-3 py-2 text-sm"
          >
            {[15, 30, 45, 60, 90, 120].map(minutes => (
              <option key={minutes} value={minutes}>{minutes} minutes</option>
            ))}
          </select>
        )}
      </div>
      {def.control.kind === "radio" && (
        <div className="space-y-2 pb-3 pl-2">
          {def.control.options.map(option => (
            <label key={option.value} className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="radio"
                name={def.key}
                value={option.value}
                checked={value === option.value}
                onChange={() => onChange(def.key, option.value as UserSettings[SettingKey])}
                className="h-4 w-4 accent-[#0B5CFF]"
              />
              {option.label}
            </label>
          ))}
        </div>
      )}
      {def.control.kind === "emoji-set" && (
        <div className="space-y-2 pb-3 pl-2">
          {(["all", "selected"] as const).map(mode => (
            <label key={mode} className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="radio"
                name={def.key}
                value={mode}
                checked={value === mode}
                onChange={() => onChange(def.key, mode)}
                className="h-4 w-4 accent-[#0B5CFF]"
              />
              {mode === "all" ? "All emojis" : "Selected emojis"}
            </label>
          ))}
          {value === "selected" && (
            <div className="flex flex-wrap gap-2 pl-6 pt-1">
              {DEFAULT_SETTINGS.reactions_selected.map(emoji => {
                const selected = settings.reactions_selected.includes(emoji);
                return (
                  <button
                    key={emoji}
                    type="button"
                    aria-pressed={selected}
                    aria-label={`Reaction ${emoji}`}
                    onClick={() => {
                      const next = selected
                        ? settings.reactions_selected.filter(item => item !== emoji)
                        : [...settings.reactions_selected, emoji];
                      if (next.length > 0) onChange("reactions_selected", next);
                    }}
                    className={`rounded-full border px-3 py-1.5 text-lg ${selected ? "border-zoom-blue bg-blue-50" : "border-zoom-border opacity-50"}`}
                  >
                    {emoji}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SectionCard({
  section,
  settings,
  onChange,
  highlightKey,
}: {
  section: SectionDef;
  settings: UserSettings;
  onChange: (key: SettingKey, value: UserSettings[SettingKey]) => void;
  highlightKey: string | null;
}) {
  return (
    <section id={`section-${section.id}`} className="scroll-mt-40">
      <h2 className="text-xl font-bold">{section.title}</h2>
      <div className="mt-3 divide-y divide-zoom-border rounded-2xl border border-zoom-border bg-white px-4 py-1">
        {section.id === "devices" ? (
          <DevicesSection settings={settings} onChange={onChange} />
        ) : section.id === "data" ? (
          <DataSection />
        ) : section.id === "shortcuts" ? (
          <div className="py-3 text-sm">
            <p className="text-zoom-grey">These shortcuts work in the meeting room.</p>
            <dl className="mt-3 space-y-2">
              {[
                ["Alt + A", "Mute / unmute"],
                ["Alt + V", "Start / stop video"],
                ["Alt + Y", "Raise / lower hand"],
                ["Alt + H", "Show / hide chat"],
                ["Alt + S", "Share screen"],
              ].map(([keys, action]) => (
                <div key={keys} className="flex items-center justify-between gap-4">
                  <dt className="font-medium">{action}</dt>
                  <dd><kbd className="rounded-md border border-zoom-border bg-zoom-work-bg px-2 py-1 font-mono text-xs">{keys}</kbd></dd>
                </div>
              ))}
            </dl>
          </div>
        ) : (
          section.settings.map(def => (
            <SettingRow key={def.key} def={def} settings={settings} onChange={onChange} highlighted={highlightKey === def.key} />
          ))
        )}
      </div>
    </section>
  );
}

function SettingsContent() {
  const searchParams = useSearchParams();
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [error, setError] = useState("");
  const [savedNote, setSavedNote] = useState("");
  const [tabId, setTabId] = useState(() => {
    const requested = searchParams.get("tab");
    return TABS.some(tab => tab.id === requested) ? (requested as string) : "meeting";
  });
  const [query, setQuery] = useState("");
  const [highlightKey, setHighlightKey] = useState<string | null>(null);
  const saveTimer = useRef<number | null>(null);

  useEffect(() => {
    api
      .getSettings()
      .then(result => setSettings(result.settings))
      .catch(err => setError(err instanceof ApiError ? err.message : "Could not load your settings."));
  }, []);

  useEffect(() => {
    const section = searchParams.get("section");
    if (!section || !settings) return;
    const timer = window.setTimeout(() => {
      document.getElementById(`section-${section}`)?.scrollIntoView({ behavior: "smooth" });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [searchParams, settings]);

  const onChange = useCallback((key: SettingKey, value: UserSettings[SettingKey]) => {
    setSettings(previous => {
      if (!previous) return previous;
      const next = { ...previous, [key]: value };
      api
        .updateSettings({ [key]: value })
        .then(result => {
          setSettings(result.settings);
          setSavedNote("Saved");
          if (saveTimer.current) window.clearTimeout(saveTimer.current);
          saveTimer.current = window.setTimeout(() => setSavedNote(""), 2000);
        })
        .catch(err => {
          setSettings(previous);
          setError(err instanceof ApiError ? err.message : "Could not save that setting.");
        });
      return next;
    });
  }, []);

  const activeTab: TabDef = TABS.find(tab => tab.id === tabId) ?? TABS[2];

  const searchResults = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return null;
    const results: { tab: TabDef; section: SectionDef; def: SettingDef }[] = [];
    for (const tab of TABS) {
      for (const section of tab.sections) {
        for (const def of section.settings) {
          if (`${def.title} ${def.description} ${section.title} ${tab.label}`.toLowerCase().includes(needle)) {
            results.push({ tab, section, def });
          }
        }
      }
    }
    return results;
  }, [query]);

  const jumpTo = (tab: TabDef, def: SettingDef) => {
    setQuery("");
    setTabId(tab.id);
    setHighlightKey(def.key);
    window.setTimeout(() => {
      document.getElementById(`setting-${def.key}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 120);
    window.setTimeout(() => setHighlightKey(null), 3000);
  };

  return (
    <div className="min-h-screen bg-white text-zoom-dark">
      <Navbar />
      <div className="lg:grid lg:grid-cols-[clamp(215px,22vw,300px)_minmax(0,1fr)]">
        <Sidebar activeItem="Settings" />
        <main className="min-w-0 px-5 py-6 sm:px-8">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full max-w-md">
              <Search size={16} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-zoom-grey" />
              <input
                type="search"
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder="Search settings"
                aria-label="Search settings"
                className="w-full rounded-full border border-zoom-border py-2.5 pl-11 pr-4 text-sm outline-none focus:border-zoom-blue"
              />
              {searchResults && (
                <div className="absolute left-0 right-0 top-full z-20 mt-2 max-h-80 overflow-y-auto rounded-2xl border border-zoom-border bg-white shadow-lg">
                  {searchResults.length === 0 ? (
                    <p className="p-4 text-sm text-zoom-grey">No settings match “{query}”.</p>
                  ) : (
                    searchResults.map(({ tab, section, def }) => (
                      <button
                        key={def.key}
                        type="button"
                        onClick={() => jumpTo(tab, def)}
                        className="block w-full px-4 py-3 text-left hover:bg-blue-50"
                      >
                        <span className="block text-sm font-semibold">{def.title}</span>
                        <span className="block text-xs text-zoom-grey">{tab.label} · {section.title}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
            {savedNote && <span role="status" className="text-sm font-medium text-green-700">{savedNote}</span>}
          </div>

          <div role="tablist" aria-label="Settings categories" className="mt-6 flex gap-5 overflow-x-auto border-b border-zoom-border">
            {TABS.map(tab => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={tab.id === tabId}
                onClick={() => setTabId(tab.id)}
                className={`-mb-px whitespace-nowrap border-b-2 pb-2.5 text-[15px] ${tab.id === tabId ? "border-zoom-blue font-semibold text-zoom-dark" : "border-transparent text-zoom-grey hover:text-zoom-dark"}`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          {!settings ? (
            <p role="status" className="mt-8 text-sm text-zoom-grey">Loading settings…</p>
          ) : (
            <div className="mt-6 grid gap-8 xl:grid-cols-[220px_minmax(0,1fr)]">
              <div className="min-w-0">
                <nav aria-label={`${activeTab.label} sections`} className="flex gap-1 overflow-x-auto xl:flex-col xl:overflow-visible">
                  {activeTab.sections.map(section => (
                    <button
                      key={section.id}
                      type="button"
                      onClick={() => document.getElementById(`section-${section.id}`)?.scrollIntoView({ behavior: "smooth" })}
                      className="whitespace-nowrap border-l-2 border-transparent px-3 py-2 text-left text-sm text-zoom-grey hover:border-zoom-blue hover:text-zoom-dark xl:whitespace-normal"
                    >
                      {section.title}
                    </button>
                  ))}
                </nav>
                <div className="mt-6 hidden rounded-2xl bg-zoom-work-bg p-4 xl:block">
                  <p className="text-sm font-semibold">Resources</p>
                  <div className="mt-2 space-y-1.5 text-sm">
                    <Link href="/support#learning-center" className="block text-zoom-blue hover:underline">Learning Center</Link>
                    <Link href="/support#tutorials" className="block text-zoom-blue hover:underline">Getting started guide</Link>
                    <Link href="/support#knowledge-base" className="block text-zoom-blue hover:underline">Knowledge Base</Link>
                  </div>
                </div>
              </div>
              <div className="min-w-0 space-y-8">
                {activeTab.intro && <p className="text-sm text-zoom-grey">{activeTab.intro}</p>}
                {activeTab.sections.map(section => (
                  <SectionCard key={section.id} section={section} settings={settings} onChange={onChange} highlightKey={highlightKey} />
                ))}
                {activeTab.id === "scheduler" && (
                  <p className="rounded-xl bg-blue-50 p-4 text-sm text-zoom-dark">
                    Booking pages use your meeting defaults. Change them in the{" "}
                    <button type="button" onClick={() => setTabId("meeting")} className="font-semibold text-zoom-blue hover:underline">Meeting tab</button>.
                  </p>
                )}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-zoom-grey">Loading settings…</p>}>
      <SettingsContent />
    </Suspense>
  );
}
