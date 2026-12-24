"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  AlertCircle,
  BookMarked,
  Check,
  CheckCircle2,
  Download,
  Edit3,
  FileJson,
  FileSpreadsheet,
  FolderPlus,
  Lock,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { triggerTextDownload } from "@/lib/download";
import {
  exportGlossaryCsv,
  exportGlossaryJson,
  generateGlossaryId,
  mergeGlossaryTerms,
  parseGlossaryCsv,
  parseGlossaryJson,
  sanitizeGlossaryTerm,
  type GlossaryImportMode,
  type GlossaryProfile,
  type GlossaryTerm,
} from "@/lib/glossary";
import {
  createTermLockGlossary,
  deleteTermLockGlossary,
  ensureDefaultGlossary,
  renameTermLockGlossary,
  saveTermLockGlossary,
  setActiveGlossaryId,
  setTermLockEnabled,
} from "@/lib/storage";

export interface GlossaryModalProps {
  open: boolean;
  glossaries: GlossaryProfile[];
  activeGlossaryId: string;
  termLockEnabled: boolean;
  onClose: () => void;
  onStateChanged: (next: {
    glossaries: GlossaryProfile[];
    activeGlossaryId: string;
    termLockEnabled: boolean;
  }) => void;
}

function slugifyFileName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "glossary";
}

export function GlossaryModal({
  open,
  glossaries,
  activeGlossaryId,
  termLockEnabled,
  onClose,
  onStateChanged,
}: GlossaryModalProps) {
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const activeGlossary = useMemo(
    () =>
      glossaries.find((g) => g.id === activeGlossaryId) ?? glossaries[0] ?? null,
    [glossaries, activeGlossaryId]
  );

  // Add-term form state
  const [newSource, setNewSource] = useState("");
  const [newTarget, setNewTarget] = useState("");
  const [newCaseSensitive, setNewCaseSensitive] = useState(false);
  const [newWholeWord, setNewWholeWord] = useState(true);
  const [newNote, setNewNote] = useState("");

  // Search & inline edit state
  const [searchQuery, setSearchQuery] = useState("");
  const [editingTermId, setEditingTermId] = useState<string | null>(null);
  const [editSource, setEditSource] = useState("");
  const [editTarget, setEditTarget] = useState("");
  const [editNote, setEditNote] = useState("");

  // Named glossary create/rename state
  const [creatingGlossary, setCreatingGlossary] = useState(false);
  const [newGlossaryName, setNewGlossaryName] = useState("");
  const [renamingGlossary, setRenamingGlossary] = useState(false);
  const [renameValue, setRenameValue] = useState("");

  // Import/export & feedback state
  const [importMode, setImportMode] = useState<GlossaryImportMode>("merge");
  const [notice, setNotice] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const terms = useMemo(
    () => activeGlossary?.terms ?? [],
    [activeGlossary?.terms]
  );
  const enabledCount = useMemo(
    () => terms.filter((t) => t.enabled).length,
    [terms]
  );

  const filteredTerms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return terms;
    return terms.filter(
      (t) =>
        t.source.toLowerCase().includes(q) ||
        t.target.toLowerCase().includes(q) ||
        (t.note ?? "").toLowerCase().includes(q)
    );
  }, [terms, searchQuery]);

  if (!open) return null;

  const commitGlossaryTerms = async (
    nextTerms: GlossaryTerm[],
    successMessage?: string
  ) => {
    if (!activeGlossary) return;
    setIsBusy(true);
    try {
      const saved = await saveTermLockGlossary({
        ...activeGlossary,
        terms: nextTerms,
      });
      const nextList = glossaries.map((g) => (g.id === saved.id ? saved : g));
      onStateChanged({
        glossaries: nextList,
        activeGlossaryId: saved.id,
        termLockEnabled,
      });
      if (successMessage) {
        setNotice({ kind: "success", text: successMessage });
      }
    } catch (err) {
      setNotice({
        kind: "error",
        text:
          err instanceof Error
            ? err.message
            : "Failed to save glossary changes.",
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleToggleTermLock = async (nextEnabled: boolean) => {
    setIsBusy(true);
    try {
      await setTermLockEnabled(nextEnabled);
      onStateChanged({
        glossaries,
        activeGlossaryId: activeGlossary?.id ?? activeGlossaryId,
        termLockEnabled: nextEnabled,
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleSelectGlossary = async (id: string) => {
    setEditingTermId(null);
    setRenamingGlossary(false);
    setNotice(null);
    await setActiveGlossaryId(id);
    onStateChanged({
      glossaries,
      activeGlossaryId: id,
      termLockEnabled,
    });
  };

  const handleCreateGlossary = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = newGlossaryName.trim();
    if (!cleanName) return;
    setIsBusy(true);
    try {
      const created = await createTermLockGlossary(cleanName);
      await setActiveGlossaryId(created.id);
      const nextList = [created, ...glossaries];
      onStateChanged({
        glossaries: nextList,
        activeGlossaryId: created.id,
        termLockEnabled,
      });
      setNewGlossaryName("");
      setCreatingGlossary(false);
      setNotice({ kind: "success", text: `Created glossary "${created.name}".` });
    } catch (err) {
      setNotice({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not create glossary.",
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleRenameGlossary = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeGlossary) return;
    const trimmed = renameValue.trim();
    if (!trimmed) return;
    setIsBusy(true);
    try {
      const updated = await renameTermLockGlossary(activeGlossary.id, trimmed);
      if (updated) {
        const nextList = glossaries.map((g) =>
          g.id === updated.id ? updated : g
        );
        onStateChanged({
          glossaries: nextList,
          activeGlossaryId: updated.id,
          termLockEnabled,
        });
        setNotice({ kind: "success", text: `Renamed glossary to "${updated.name}".` });
      }
      setRenamingGlossary(false);
    } catch (err) {
      setNotice({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not rename glossary.",
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeleteGlossary = async () => {
    if (!activeGlossary) return;
    setIsBusy(true);
    try {
      await deleteTermLockGlossary(activeGlossary.id);
      const hydrated = await ensureDefaultGlossary();
      onStateChanged(hydrated);
      setRenamingGlossary(false);
      setEditingTermId(null);
      setNotice({
        kind: "success",
        text: `Deleted glossary "${activeGlossary.name}".`,
      });
    } catch (err) {
      setNotice({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not delete glossary.",
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleAddTerm = async (e: FormEvent) => {
    e.preventDefault();
    const created = sanitizeGlossaryTerm({
      id: generateGlossaryId("term"),
      source: newSource,
      target: newTarget,
      caseSensitive: newCaseSensitive,
      wholeWord: newWholeWord,
      enabled: true,
      note: newNote,
    });
    if (!created) {
      setNotice({
        kind: "error",
        text: "Both Source term and Locked target are required.",
      });
      return;
    }

    const merged = mergeGlossaryTerms(terms, [created], "merge");
    await commitGlossaryTerms(
      merged.terms,
      merged.updated > 0
        ? `Updated locked term "${created.source}" → "${created.target}".`
        : `Added locked term "${created.source}" → "${created.target}".`
    );
    setNewSource("");
    setNewTarget("");
    setNewNote("");
  };

  const handleStartEditTerm = (term: GlossaryTerm) => {
    setEditingTermId(term.id);
    setEditSource(term.source);
    setEditTarget(term.target);
    setEditNote(term.note ?? "");
  };

  const handleSaveEditTerm = async (term: GlossaryTerm) => {
    const clean = sanitizeGlossaryTerm({
      ...term,
      source: editSource,
      target: editTarget,
      note: editNote,
    });
    if (!clean) {
      setNotice({
        kind: "error",
        text: "Source term and Locked target cannot be empty.",
      });
      return;
    }
    const nextTerms = terms.map((t) => (t.id === term.id ? clean : t));
    setEditingTermId(null);
    await commitGlossaryTerms(nextTerms, `Updated "${clean.source}".`);
  };

  const handleToggleTermField = async (
    termId: string,
    field: "enabled" | "caseSensitive" | "wholeWord"
  ) => {
    const nextTerms = terms.map((t) =>
      t.id === termId ? { ...t, [field]: !t[field] } : t
    );
    await commitGlossaryTerms(nextTerms);
  };

  const handleDeleteTerm = async (termId: string) => {
    const nextTerms = terms.filter((t) => t.id !== termId);
    if (editingTermId === termId) setEditingTermId(null);
    await commitGlossaryTerms(nextTerms);
  };

  const handleExportJson = () => {
    if (!activeGlossary) return;
    const json = exportGlossaryJson(activeGlossary);
    triggerTextDownload(
      json,
      `${slugifyFileName(activeGlossary.name)}.glossary.json`,
      "application/json;charset=utf-8"
    );
    setNotice({
      kind: "success",
      text: `Exported ${activeGlossary.terms.length} term(s) to JSON.`,
    });
  };

  const handleExportCsv = () => {
    if (!activeGlossary) return;
    const csv = exportGlossaryCsv(activeGlossary.terms);
    triggerTextDownload(
      csv,
      `${slugifyFileName(activeGlossary.name)}.glossary.csv`,
      "text/csv;charset=utf-8"
    );
    setNotice({
      kind: "success",
      text: `Exported ${activeGlossary.terms.length} term(s) to CSV.`,
    });
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !activeGlossary) return;

    try {
      const rawText = await file.text();
      const lowerName = file.name.toLowerCase();
      const trimmedStart = rawText.replace(/^\uFEFF/, "").trimStart();
      const isJson =
        lowerName.endsWith(".json") ||
        trimmedStart.startsWith("{") ||
        trimmedStart.startsWith("[");

      const incoming = isJson
        ? parseGlossaryJson(rawText).terms
        : parseGlossaryCsv(rawText);

      const merged = mergeGlossaryTerms(terms, incoming, importMode);
      const summaryText =
        importMode === "replace"
          ? `Replaced glossary with ${merged.total} term${merged.total === 1 ? "" : "s"} from ${file.name}.`
          : `Imported ${merged.added + merged.updated} term${merged.added + merged.updated === 1 ? "" : "s"} (${merged.added} added, ${merged.updated} updated).`;
      await commitGlossaryTerms(merged.terms, summaryText);
    } catch (err) {
      setNotice({
        kind: "error",
        text:
          err instanceof Error
            ? err.message
            : "Failed to import glossary file.",
      });
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="glossary-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-black/75 p-3 sm:p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-zinc-800 px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <BookMarked className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <h2
                id="glossary-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-zinc-100"
              >
                Glossary &amp; Term Lock
              </h2>
              <span className="rounded-full border border-emerald-300/80 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                {enabledCount} active / {terms.length} total
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-zinc-400">
              Lock proper nouns, brand names, and terminology across AI/Hybrid prompts and live QC verification. Stored locally in your browser.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close glossary modal"
            className="rounded-md p-1.5 text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-900 hover:text-slate-950 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Master Toggle + Named Glossary Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 px-4 py-3 sm:px-5">
          {/* Enable Term Lock Toggle */}
          <label className="inline-flex cursor-pointer items-center gap-2.5 text-xs font-medium text-slate-800 dark:text-zinc-200">
            <input
              type="checkbox"
              aria-label="Enable Term Lock"
              checked={termLockEnabled}
              disabled={isBusy}
              onChange={(e) => void handleToggleTermLock(e.target.checked)}
              className="h-4 w-4 rounded accent-emerald-600 dark:accent-emerald-400"
            />
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Enable Term Lock (AI/Hybrid prompts + QC)</span>
            </span>
          </label>

          {/* Named Glossary Selector & Actions */}
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              aria-label="Active glossary profile"
              value={activeGlossary?.id ?? ""}
              disabled={isBusy}
              onChange={(e) => void handleSelectGlossary(e.target.value)}
              className="max-w-[190px] rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1 text-xs font-medium text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
            >
              {glossaries.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.terms.length})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                setCreatingGlossary((v) => !v);
                setRenamingGlossary(false);
              }}
              title="Create new named glossary"
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 py-1 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:border-emerald-500 dark:hover:border-emerald-500/50 hover:text-slate-950 dark:hover:text-white"
            >
              <FolderPlus className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>New</span>
            </button>

            <button
              type="button"
              disabled={!activeGlossary}
              onClick={() => {
                setRenameValue(activeGlossary?.name ?? "");
                setRenamingGlossary((v) => !v);
                setCreatingGlossary(false);
              }}
              title="Rename active glossary"
              aria-label="Rename active glossary"
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 py-1 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:border-slate-400 dark:hover:border-zinc-600 disabled:opacity-40"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Rename</span>
            </button>

            <button
              type="button"
              disabled={!activeGlossary || isBusy}
              onClick={() => void handleDeleteGlossary()}
              title="Delete active glossary"
              aria-label="Delete active glossary"
              className="inline-flex items-center rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 p-1.5 text-slate-600 dark:text-zinc-400 hover:border-rose-400 dark:hover:border-rose-500/50 hover:text-rose-700 dark:hover:text-rose-300 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Inline Create / Rename Glossary Bar */}
        {creatingGlossary && (
          <form
            onSubmit={(e) => void handleCreateGlossary(e)}
            className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-zinc-800 bg-emerald-50/70 dark:bg-emerald-500/10 px-4 py-2.5 sm:px-5"
          >
            <input
              type="text"
              value={newGlossaryName}
              onChange={(e) => setNewGlossaryName(e.target.value)}
              placeholder="New glossary name (e.g., Anime Ep 1–12)"
              aria-label="New glossary name"
              className="min-w-[200px] flex-1 rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newGlossaryName.trim() || isBusy}
              className="rounded-md bg-emerald-600 dark:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400 disabled:opacity-40"
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => setCreatingGlossary(false)}
              className="rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-slate-700 dark:text-zinc-300"
            >
              Cancel
            </button>
          </form>
        )}

        {renamingGlossary && (
          <form
            onSubmit={(e) => void handleRenameGlossary(e)}
            className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-zinc-800 bg-sky-50/70 dark:bg-sky-500/10 px-4 py-2.5 sm:px-5"
          >
            <input
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              placeholder="Rename glossary..."
              aria-label="Rename glossary input"
              className="min-w-[200px] flex-1 rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!renameValue.trim() || isBusy}
              className="rounded-md bg-sky-600 dark:bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-sky-500 dark:hover:bg-sky-400 disabled:opacity-40"
            >
              Save Name
            </button>
            <button
              type="button"
              onClick={() => setRenamingGlossary(false)}
              className="rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-slate-700 dark:text-zinc-300"
            >
              Cancel
            </button>
          </form>
        )}

        {/* Body */}
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-3.5 sm:px-5 sm:py-4">
          {/* Feedback Banner */}
          {notice && (
            <div
              role="status"
              data-glossary-notice="true"
              className={cn(
                "flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs",
                notice.kind === "success"
                  ? "border-emerald-300/80 dark:border-emerald-500/35 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                  : "border-rose-300 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/10 text-rose-800 dark:text-rose-200"
              )}
            >
              <div className="flex items-center gap-2">
                {notice.kind === "success" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                )}
                <span>{notice.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notice"
                className="rounded p-0.5 opacity-75 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Quick Add Term Form */}
          <form
            onSubmit={(e) => void handleAddTerm(e)}
            className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/80 dark:bg-zinc-900/40 p-3"
          >
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto]">
              <input
                type="text"
                value={newSource}
                onChange={(e) => setNewSource(e.target.value)}
                placeholder="Source term (e.g., Subtitle Studio)"
                aria-label="Source term"
                className="rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
              />
              <input
                type="text"
                value={newTarget}
                onChange={(e) => setNewTarget(e.target.value)}
                placeholder="Locked target (e.g., Studio Sarikata)"
                aria-label="Locked target"
                className="rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
              />
              <input
                type="text"
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                placeholder="Optional note / context"
                aria-label="Term note"
                className="rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isBusy || !newSource.trim() || !newTarget.trim()}
                className="inline-flex items-center justify-center gap-1.5 rounded-md bg-emerald-600 dark:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Term</span>
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-slate-700 dark:text-zinc-300">
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  aria-label="New term case-sensitive"
                  checked={newCaseSensitive}
                  onChange={(e) => setNewCaseSensitive(e.target.checked)}
                  className="h-3.5 w-3.5 accent-emerald-600 dark:accent-emerald-400"
                />
                <span>Case-sensitive</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  aria-label="New term whole word"
                  checked={newWholeWord}
                  onChange={(e) => setNewWholeWord(e.target.checked)}
                  className="h-3.5 w-3.5 accent-emerald-600 dark:accent-emerald-400"
                />
                <span>Whole word (Unicode-aware)</span>
              </label>
            </div>
          </form>

          {/* Search + Import / Export Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500 dark:text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter terms by source, target, or note..."
                aria-label="Search glossary terms"
                className="w-full rounded-md border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 py-1.5 pl-8 pr-3 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <input
                ref={importInputRef}
                type="file"
                accept=".json,.csv,application/json,text/csv"
                onChange={(e) => void handleImportFile(e)}
                className="hidden"
                aria-label="Import glossary JSON or CSV file"
              />

              <select
                aria-label="Glossary import mode"
                value={importMode}
                onChange={(e) =>
                  setImportMode(e.target.value as GlossaryImportMode)
                }
                className="rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 py-1.5 text-[11px] font-medium text-slate-700 dark:text-zinc-300 focus:border-emerald-500 focus:outline-none"
              >
                <option value="merge">Import: Merge</option>
                <option value="replace">Import: Replace</option>
              </select>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-800 dark:text-zinc-200 hover:border-emerald-500 dark:hover:border-emerald-500/50"
              >
                <Upload className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Import JSON/CSV</span>
              </button>

              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-zinc-300 hover:border-slate-300 dark:hover:border-zinc-700"
              >
                <FileJson className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>Export JSON</span>
              </button>

              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-zinc-300 hover:border-slate-300 dark:hover:border-zinc-700"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          {/* Terms Table / List */}
          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-zinc-800">
            {filteredTerms.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-10 text-center text-xs text-slate-500 dark:text-zinc-500">
                <Download className="h-5 w-5 opacity-40" />
                {terms.length === 0 ? (
                  <>
                    <p className="font-medium text-slate-700 dark:text-zinc-300">
                      No locked terms in &ldquo;{activeGlossary?.name}&rdquo; yet.
                    </p>
                    <p>
                      Add a term above or import a JSON / CSV glossary to lock terminology across AI/Hybrid translation and QC.
                    </p>
                  </>
                ) : (
                  <p>No terms match &ldquo;{searchQuery}&rdquo;.</p>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-200/80 dark:divide-zinc-800/80">
                {filteredTerms.map((term) => {
                  const isEditing = editingTermId === term.id;
                  return (
                    <div
                      key={term.id}
                      data-glossary-term-row={term.id}
                      className={cn(
                        "flex flex-col gap-2 bg-white dark:bg-zinc-950 px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between",
                        !term.enabled && "opacity-55"
                      )}
                    >
                      {isEditing ? (
                        <div className="flex flex-1 flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={editSource}
                            onChange={(e) => setEditSource(e.target.value)}
                            aria-label="Edit source term"
                            className="min-w-[120px] flex-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 px-2 py-1 text-xs text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                          />
                          <input
                            type="text"
                            value={editTarget}
                            onChange={(e) => setEditTarget(e.target.value)}
                            aria-label="Edit locked target"
                            className="min-w-[120px] flex-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 px-2 py-1 text-xs text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                          />
                          <input
                            type="text"
                            value={editNote}
                            onChange={(e) => setEditNote(e.target.value)}
                            placeholder="Note..."
                            aria-label="Edit term note"
                            className="min-w-[120px] flex-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 px-2 py-1 text-xs text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => void handleSaveEditTerm(term)}
                            aria-label="Save edited term"
                            className="inline-flex items-center gap-1 rounded bg-emerald-600 dark:bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-white dark:text-zinc-950"
                          >
                            <Check className="h-3 w-3" />
                            <span>Save</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingTermId(null)}
                            className="rounded border border-slate-300 dark:border-zinc-700 px-2 py-1 text-[11px] text-slate-600 dark:text-zinc-400"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="flex min-w-0 flex-1 items-start gap-2.5">
                            <input
                              type="checkbox"
                              checked={term.enabled}
                              onChange={() =>
                                void handleToggleTermField(term.id, "enabled")
                              }
                              aria-label={`Enable term ${term.source}`}
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-emerald-600 dark:accent-emerald-400"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  dir="auto"
                                  className="font-semibold text-slate-900 dark:text-zinc-100 [unicode-bidi:isolate]"
                                >
                                  {term.source}
                                </span>
                                <span className="text-slate-400 dark:text-zinc-600">
                                  →
                                </span>
                                <span
                                  dir="auto"
                                  className="font-semibold text-emerald-700 dark:text-emerald-300 [unicode-bidi:isolate]"
                                >
                                  {term.target}
                                </span>
                              </div>
                              {term.note && (
                                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400">
                                  {term.note}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                void handleToggleTermField(
                                  term.id,
                                  "caseSensitive"
                                )
                              }
                              title="Toggle case-sensitive matching"
                              aria-label={`Case-sensitive for ${term.source}`}
                              className={cn(
                                "rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                                term.caseSensitive
                                  ? "border-sky-400 dark:border-sky-500/50 bg-sky-50 dark:bg-sky-500/15 text-sky-800 dark:text-sky-200"
                                  : "border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 text-slate-500 dark:text-zinc-500"
                              )}
                            >
                              Aa
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleToggleTermField(term.id, "wholeWord")
                              }
                              title="Toggle whole-word matching"
                              aria-label={`Whole word for ${term.source}`}
                              className={cn(
                                "rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                                term.wholeWord
                                  ? "border-indigo-400 dark:border-violet-500/50 bg-indigo-50 dark:bg-violet-500/15 text-indigo-800 dark:text-violet-200"
                                  : "border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 text-slate-500 dark:text-zinc-500"
                              )}
                            >
                              Word
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartEditTerm(term)}
                              title="Edit term"
                              aria-label={`Edit term ${term.source}`}
                              className="rounded border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 p-1 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700 hover:text-slate-950 dark:hover:text-zinc-100"
                            >
                              <Edit3 className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteTerm(term.id)}
                              title="Delete term"
                              aria-label={`Delete term ${term.source}`}
                              className="rounded border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 p-1 text-slate-600 dark:text-zinc-400 hover:border-rose-400 dark:hover:border-rose-500/50 hover:text-rose-700 dark:hover:text-rose-300"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 px-4 py-3 sm:px-5">
          <span className="text-[11px] text-slate-500 dark:text-zinc-400">
            Active terms automatically inject into matching AI/Hybrid batches (max 40/batch) and verify target cues in QC.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-4 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-700"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
