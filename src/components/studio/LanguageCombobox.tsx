"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Clock,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import {
  LANGUAGE_CATALOG,
  findLanguageByCode,
  findLanguageByCodeOrName,
  isCustomLanguageValue,
  isLanguageSupportedByMtProvider,
  searchLanguages,
  type LanguageOption,
} from "@/lib/ai/languages";
import { MT_PROVIDER_META, type MtProviderId } from "@/lib/ai/mt/types";
import { cn } from "@/lib/cn";
import { getRecentLanguages, recordRecentLanguage } from "@/lib/storage";

export interface LanguageComboboxProps {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  allowAuto?: boolean;
  autoDisabledReason?: string;
  allowCustom?: boolean;
  mtProvider?: MtProviderId;
  roleType?: "source" | "target";
  disabled?: boolean;
  id?: string;
  className?: string;
}

interface FlatOptionItem {
  key: string;
  value: string;
  section: "auto" | "recent" | "catalog" | "custom";
  option?: LanguageOption;
  label: string;
  supportedByMt: boolean;
}

export function LanguageCombobox({
  value,
  onChange,
  label,
  placeholder = "Select language...",
  allowAuto = false,
  autoDisabledReason,
  allowCustom = false,
  mtProvider,
  roleType = "target",
  disabled = false,
  id,
  className,
}: LanguageComboboxProps) {
  const autoId = useId();
  const controlId = id ?? `lang-combobox-${autoId}`;
  const listboxId = `${controlId}-listbox`;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [showAllInMt, setShowAllInMt] = useState(false);
  const [recentValues, setRecentValues] = useState<string[]>([]);

  // Refresh recent list & auto-focus search input whenever dropdown opens
  useEffect(() => {
    if (!open) return;
    queueMicrotask(() => {
      setRecentValues(getRecentLanguages());
      setActiveIndex(0);
    });
    const timer = setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);
    return () => clearTimeout(timer);
  }, [open]);

  // Click-outside (mouse + touch) and global Escape close
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleGlobalKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleGlobalKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleGlobalKeyDown);
    };
  }, [open]);

  const mtProviderLabel = mtProvider
    ? MT_PROVIDER_META[mtProvider].label
    : null;

  const selectedCatalogOption = useMemo(() => {
    if (!value || value.toLowerCase() === "auto") return undefined;
    return findLanguageByCodeOrName(value);
  }, [value]);

  const isSelectedAuto = value.toLowerCase() === "auto";
  const isSelectedCustom = Boolean(
    value.trim() && !isSelectedAuto && !selectedCatalogOption
  );

  const supportedCount = useMemo(() => {
    if (!mtProvider) return LANGUAGE_CATALOG.length;
    return LANGUAGE_CATALOG.filter((lang) =>
      isLanguageSupportedByMtProvider(lang.code, mtProvider, roleType)
    ).length;
  }, [mtProvider, roleType]);

  const filteredCatalog = useMemo(() => {
    const baseList =
      mtProvider && !showAllInMt
        ? LANGUAGE_CATALOG.filter((lang) =>
            isLanguageSupportedByMtProvider(lang.code, mtProvider, roleType)
          )
        : LANGUAGE_CATALOG;
    return searchLanguages(query, baseList);
  }, [query, mtProvider, showAllInMt, roleType]);

  const trimmedQuery = query.trim();

  const hasExactCatalogMatch = useMemo(() => {
    if (!trimmedQuery) return false;
    const qLower = trimmedQuery.toLowerCase();
    return Boolean(
      findLanguageByCode(trimmedQuery) ||
        LANGUAGE_CATALOG.some(
          (l) =>
            l.name.toLowerCase() === qLower ||
            l.nativeName.toLowerCase() === qLower
        )
    );
  }, [trimmedQuery]);

  const showCustomAction = Boolean(
    allowCustom &&
      trimmedQuery.length > 0 &&
      trimmedQuery.toLowerCase() !== "auto" &&
      !hasExactCatalogMatch
  );

  const recentItems = useMemo(() => {
    if (trimmedQuery.length > 0) return [];
    const items: FlatOptionItem[] = [];
    for (const raw of recentValues) {
      const cat = findLanguageByCodeOrName(raw);
      if (cat) {
        const supported = mtProvider
          ? isLanguageSupportedByMtProvider(cat.code, mtProvider, roleType)
          : true;
        if (mtProvider && !showAllInMt && !supported) continue;
        items.push({
          key: `recent-${cat.code}`,
          value: cat.code,
          section: "recent",
          option: cat,
          label: cat.name,
          supportedByMt: supported,
        });
      } else if (allowCustom && isCustomLanguageValue(raw)) {
        items.push({
          key: `recent-custom-${raw}`,
          value: raw,
          section: "recent",
          label: raw,
          supportedByMt: false,
        });
      }
    }
    return items;
  }, [recentValues, trimmedQuery, mtProvider, showAllInMt, roleType, allowCustom]);

  // Flat list for unified keyboard navigation (ArrowUp / ArrowDown / Enter)
  const flatOptions = useMemo<FlatOptionItem[]>(() => {
    const items: FlatOptionItem[] = [];

    if (allowAuto && !trimmedQuery) {
      items.push({
        key: "auto",
        value: "auto",
        section: "auto",
        label: "Auto-Detect",
        supportedByMt: true,
      });
    }

    if (showCustomAction) {
      items.push({
        key: `custom-${trimmedQuery}`,
        value: trimmedQuery,
        section: "custom",
        label: trimmedQuery,
        supportedByMt: false,
      });
    }

    items.push(...recentItems);

    for (const lang of filteredCatalog) {
      const supported = mtProvider
        ? isLanguageSupportedByMtProvider(lang.code, mtProvider, roleType)
        : true;
      items.push({
        key: `cat-${lang.code}`,
        value: lang.code,
        section: "catalog",
        option: lang,
        label: lang.name,
        supportedByMt: supported,
      });
    }

    return items;
  }, [
    allowAuto,
    trimmedQuery,
    showCustomAction,
    recentItems,
    filteredCatalog,
    mtProvider,
    roleType,
  ]);

  const selectValue = (nextValue: string) => {
    if (nextValue.toLowerCase() !== "auto") {
      setRecentValues(recordRecentLanguage(nextValue));
    }
    onChange(nextValue);
    setQuery("");
    setOpen(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!open) {
      if (
        event.key === "ArrowDown" ||
        event.key === "Enter" ||
        event.key === " "
      ) {
        event.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) =>
        flatOptions.length > 0 ? (prev + 1) % flatOptions.length : 0
      );
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) =>
        flatOptions.length > 0
          ? (prev - 1 + flatOptions.length) % flatOptions.length
          : 0
      );
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      const target = flatOptions[activeIndex] ?? flatOptions[0];
      if (target) {
        selectValue(target.value);
      } else if (allowCustom && trimmedQuery) {
        selectValue(trimmedQuery);
      }
    }
  };

  const clampedActiveIndex =
    flatOptions.length > 0
      ? Math.min(activeIndex, flatOptions.length - 1)
      : -1;

  const isSelectedItem = (item: FlatOptionItem): boolean => {
    if (item.value === "auto") return isSelectedAuto;
    if (selectedCatalogOption && item.option) {
      return selectedCatalogOption.code === item.option.code;
    }
    return value.trim().toLowerCase() === item.value.trim().toLowerCase();
  };

  // Precompute option index map for clean section rendering
  const indexByKey = new Map<string, number>();
  flatOptions.forEach((item, idx) => indexByKey.set(item.key, idx));

  const catalogItems = flatOptions.filter((i) => i.section === "catalog");
  const autoItem = flatOptions.find((i) => i.section === "auto");
  const customItem = flatOptions.find((i) => i.section === "custom");

  return (
    <div ref={containerRef} className={cn("relative flex flex-col gap-1", className)}>
      <span className="text-[11px] font-medium text-slate-600 dark:text-zinc-400">{label}</span>

      <button
        id={controlId}
        type="button"
        disabled={disabled}
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listboxId}
        aria-haspopup="listbox"
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-left text-xs text-slate-900 dark:text-zinc-100 transition-colors hover:border-slate-400 dark:hover:border-zinc-600 focus:border-emerald-500 focus:outline-none disabled:opacity-50",
          open && "border-emerald-500"
        )}
      >
        <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate">
          {isSelectedAuto ? (
            <>
              <span className="truncate font-medium text-slate-900 dark:text-zinc-100">
                Auto-Detect
              </span>
              <span className="shrink-0 rounded bg-slate-100 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:text-zinc-400">
                auto
              </span>
            </>
          ) : selectedCatalogOption ? (
            <>
              <span className="truncate font-medium text-slate-900 dark:text-zinc-100">
                {selectedCatalogOption.name}
              </span>
              {selectedCatalogOption.nativeName !==
                selectedCatalogOption.name && (
                <span className="hidden truncate text-[11px] text-slate-600 dark:text-zinc-400 sm:inline">
                  {selectedCatalogOption.nativeName}
                </span>
              )}
              <span className="shrink-0 rounded bg-slate-100 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:text-zinc-300">
                {selectedCatalogOption.code}
              </span>
              {selectedCatalogOption.rtl && (
                <span className="shrink-0 rounded border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-1 py-0.5 font-mono text-[9px] font-semibold text-amber-800 dark:text-amber-300">
                  RTL
                </span>
              )}
            </>
          ) : isSelectedCustom ? (
            <>
              <span className="truncate font-medium text-emerald-800 dark:text-emerald-200">
                {value}
              </span>
              <span className="shrink-0 rounded border border-emerald-300 dark:border-emerald-500/40 bg-emerald-100/75 dark:bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-700 dark:text-emerald-300">
                Custom
              </span>
            </>
          ) : (
            <span className="truncate text-slate-500 dark:text-zinc-500">{placeholder}</span>
          )}
        </span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-slate-600 dark:text-zinc-400 transition-transform",
            open && "rotate-180"
          )}
        />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 flex max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 shadow-2xl">
          {/* Sticky Search Input */}
          <div className="border-b border-slate-200 dark:border-zinc-800 bg-slate-100/90 dark:bg-zinc-900/80 p-2">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500 dark:text-zinc-500" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder={
                  allowCustom
                    ? "Search 100+ languages or type custom dialect..."
                    : "Search 100+ languages (name, native, ISO)..."
                }
                aria-label={`Search ${label}`}
                className="w-full rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 py-1.5 pl-8 pr-7 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setActiveIndex(0);
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Clear language search"
                  className="absolute right-2 rounded p-0.5 text-slate-600 dark:text-zinc-400 hover:text-slate-950 dark:hover:text-zinc-100"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {mtProvider && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px]">
                <span className="truncate text-slate-600 dark:text-zinc-400">
                  {mtProviderLabel}
                </span>
                <div className="inline-flex shrink-0 overflow-hidden rounded-md border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAllInMt(false);
                      setActiveIndex(0);
                    }}
                    className={cn(
                      "px-2 py-0.5 font-medium transition-colors",
                      !showAllInMt
                        ? "bg-sky-100 dark:bg-sky-500/20 text-sky-800 dark:text-sky-200"
                        : "text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
                    )}
                  >
                    Supported ({supportedCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAllInMt(true);
                      setActiveIndex(0);
                    }}
                    className={cn(
                      "px-2 py-0.5 font-medium transition-colors",
                      showAllInMt
                        ? "bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100"
                        : "text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
                    )}
                  >
                    Show all {LANGUAGE_CATALOG.length}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Scrollable Listbox */}
          <div
            id={listboxId}
            role="listbox"
            aria-label={label}
            className="max-h-[min(16rem,45vh)] overflow-y-auto overscroll-contain p-1"
          >
            {/* Auto-Detect option or disabled hint */}
            {autoItem && (
              <button
                type="button"
                role="option"
                aria-selected={isSelectedItem(autoItem)}
                onMouseEnter={() =>
                  setActiveIndex(indexByKey.get(autoItem.key) ?? 0)
                }
                onClick={() => selectValue("auto")}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors",
                  clampedActiveIndex === indexByKey.get(autoItem.key)
                    ? "bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-white"
                    : "text-slate-800 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-900"
                )}
              >
                <span className="flex items-center gap-2">
                  <span className="font-medium">Auto-Detect</span>
                  <span className="rounded bg-slate-100 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:text-zinc-400">
                    auto
                  </span>
                </span>
                {isSelectedItem(autoItem) && (
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                )}
              </button>
            )}

            {!allowAuto && autoDisabledReason && !trimmedQuery && (
              <div className="mb-1 rounded-md border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 px-2.5 py-1 text-[10px] text-slate-500 dark:text-zinc-500">
                Auto-Detect unavailable: {autoDisabledReason}
              </div>
            )}

            {/* Custom Dialect Action Row */}
            {customItem && (
              <button
                type="button"
                role="option"
                aria-selected={isSelectedItem(customItem)}
                onMouseEnter={() =>
                  setActiveIndex(indexByKey.get(customItem.key) ?? 0)
                }
                onClick={() => selectValue(customItem.value)}
                className={cn(
                  "mb-1 flex w-full items-center justify-between gap-2 rounded-lg border border-emerald-300/80 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-2.5 py-2 text-left text-xs text-emerald-800 dark:text-emerald-200 transition-colors",
                  clampedActiveIndex === indexByKey.get(customItem.key)
                    ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-900 dark:text-emerald-100"
                    : "hover:bg-emerald-100/80 dark:hover:bg-emerald-500/15"
                )}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span className="truncate">
                    Use custom language / dialect:{" "}
                    <strong className="font-semibold text-slate-900 dark:text-white">
                      &ldquo;{customItem.value}&rdquo;
                    </strong>
                  </span>
                </span>
                <span className="shrink-0 rounded bg-emerald-100 dark:bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                  Custom
                </span>
              </button>
            )}

            {/* Pinned Recent Section */}
            {recentItems.length > 0 && (
              <div className="mb-1.5 border-b border-slate-200/80 dark:border-zinc-800/80 pb-1.5">
                <div className="flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-500">
                  <Clock className="h-2.5 w-2.5" />
                  <span>Recent</span>
                </div>
                {recentItems.map((item) => {
                  const idx = indexByKey.get(item.key) ?? -1;
                  const selected = isSelectedItem(item);
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => selectValue(item.value)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors",
                        clampedActiveIndex === idx
                          ? "bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-white"
                          : "text-slate-800 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-900"
                      )}
                    >
                      <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate">
                        <span className="truncate font-medium">
                          {item.option ? item.option.name : item.value}
                        </span>
                        {item.option &&
                          item.option.nativeName !== item.option.name && (
                            <span className="truncate text-[11px] text-slate-600 dark:text-zinc-400">
                              {item.option.nativeName}
                            </span>
                          )}
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        {item.option ? (
                          <span className="rounded bg-slate-100 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:text-zinc-300">
                            {item.option.code}
                          </span>
                        ) : (
                          <span className="rounded border border-emerald-300/80 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[9px] text-emerald-700 dark:text-emerald-300">
                            Custom
                          </span>
                        )}
                        {item.option?.rtl && (
                          <span className="rounded border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-1 py-0.5 font-mono text-[9px] text-amber-800 dark:text-amber-300">
                            RTL
                          </span>
                        )}
                        {selected && (
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* All Languages Section */}
            {catalogItems.length > 0 ? (
              <div>
                {!trimmedQuery && (
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-500">
                    All Languages ({catalogItems.length})
                  </div>
                )}
                {catalogItems.map((item) => {
                  const lang = item.option!;
                  const idx = indexByKey.get(item.key) ?? -1;
                  const selected = isSelectedItem(item);
                  const unsupportedWarning = Boolean(
                    mtProvider && !item.supportedByMt
                  );

                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => selectValue(lang.code)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors",
                        clampedActiveIndex === idx
                          ? "bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-white"
                          : "text-slate-800 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-900"
                      )}
                    >
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="flex items-center gap-1.5 truncate">
                          <span className="truncate font-medium">
                            {lang.name}
                          </span>
                          {lang.nativeName !== lang.name && (
                            <span className="truncate text-[11px] text-slate-600 dark:text-zinc-400">
                              {lang.nativeName}
                            </span>
                          )}
                        </span>
                        {unsupportedWarning && mtProviderLabel && (
                          <span className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-amber-800 dark:text-amber-300">
                            <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                            <span>
                              May not be supported by {mtProviderLabel}
                            </span>
                          </span>
                        )}
                      </span>

                      <span className="flex shrink-0 items-center gap-1">
                        {lang.rtl && (
                          <span className="rounded border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-1 py-0.5 font-mono text-[9px] font-semibold text-amber-800 dark:text-amber-300">
                            RTL
                          </span>
                        )}
                        <span className="rounded bg-slate-100 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:text-zinc-300">
                          {lang.code}
                        </span>
                        {selected && (
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              !customItem && (
                <div className="px-3 py-4 text-center text-xs text-slate-500 dark:text-zinc-500">
                  No matching languages found.
                  {mtProvider && !showAllInMt && (
                    <button
                      type="button"
                      onClick={() => setShowAllInMt(true)}
                      className="ml-1.5 text-sky-600 dark:text-sky-400 underline hover:text-sky-700 dark:hover:text-sky-300"
                    >
                      Show all {LANGUAGE_CATALOG.length}
                    </button>
                  )}
                </div>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}
