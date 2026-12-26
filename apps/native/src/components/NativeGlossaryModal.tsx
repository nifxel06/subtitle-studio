import { useState } from "react";
import {
  exportGlossaryCsv,
  exportGlossaryJson,
  generateGlossaryId,
  mergeGlossaryTerms,
  parseGlossaryCsv,
  parseGlossaryJson,
  type GlossaryProfile,
  type GlossaryTerm,
} from "@subtitle-studio/core/glossary";
import {
  BookMarked,
  Download,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { saveSubtitleFile } from "../lib/native";

export interface NativeGlossaryModalProps {
  open: boolean;
  glossaries: GlossaryProfile[];
  activeGlossaryId: string;
  termLockEnabled: boolean;
  onClose: () => void;
  onSelectGlossary: (id: string) => void;
  onToggleTermLock: (enabled: boolean) => void;
  onCreateGlossary: (name: string) => void;
  onDeleteGlossary: (id: string) => void;
  onSaveGlossary: (updated: GlossaryProfile) => void;
}

function bumpGlossaryRevision(
  glossary: GlossaryProfile,
  terms: GlossaryTerm[]
): GlossaryProfile {
  return {
    ...glossary,
    terms,
    updatedAt: Date.now(),
    revision: (glossary.revision ?? 1) + 1,
  };
}

export function NativeGlossaryModal({
  open,
  glossaries,
  activeGlossaryId,
  termLockEnabled,
  onClose,
  onSelectGlossary,
  onToggleTermLock,
  onCreateGlossary,
  onDeleteGlossary,
  onSaveGlossary,
}: NativeGlossaryModalProps) {
  const [newGlossaryName, setNewGlossaryName] = useState("");
  const [sourceInput, setSourceInput] = useState("");
  const [targetInput, setTargetInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [wholeWord, setWholeWord] = useState(true);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [importText, setImportText] = useState("");
  const [showImport, setShowImport] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  if (!open) return null;

  const activeGlossary =
    glossaries.find((g) => g.id === activeGlossaryId) ?? glossaries[0];

  const handleAddTerm = () => {
    if (!activeGlossary) return;
    const source = sourceInput.trim();
    const target = targetInput.trim();
    if (!source || !target) return;

    const nextTerm: GlossaryTerm = {
      id: generateGlossaryId("term"),
      source,
      target,
      caseSensitive,
      wholeWord,
      enabled: true,
      ...(noteInput.trim() ? { note: noteInput.trim() } : {}),
    };

    onSaveGlossary(
      bumpGlossaryRevision(activeGlossary, [...activeGlossary.terms, nextTerm])
    );
    setSourceInput("");
    setTargetInput("");
    setNoteInput("");
    setStatusMessage(`Added "${source}" → "${target}"`);
  };

  const handleToggleTerm = (termId: string) => {
    if (!activeGlossary) return;
    onSaveGlossary(
      bumpGlossaryRevision(
        activeGlossary,
        activeGlossary.terms.map((t) =>
          t.id === termId ? { ...t, enabled: !t.enabled } : t
        )
      )
    );
  };

  const handleDeleteTerm = (termId: string) => {
    if (!activeGlossary) return;
    onSaveGlossary(
      bumpGlossaryRevision(
        activeGlossary,
        activeGlossary.terms.filter((t) => t.id !== termId)
      )
    );
  };

  const handleExport = async (format: "csv" | "json") => {
    if (!activeGlossary) return;
    const content =
      format === "csv"
        ? exportGlossaryCsv(activeGlossary.terms)
        : exportGlossaryJson(activeGlossary);
    const slug = activeGlossary.name
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-|-$/g, "");
    const res = await saveSubtitleFile({
      defaultName: `${slug || "glossary"}.${format}`,
      content,
      forceSaveAs: true,
    });
    if (res.saved) {
      setStatusMessage(`Exported ${format.toUpperCase()} (${res.fileName ?? ""})`);
    } else if (res.error) {
      setStatusMessage(res.error);
    }
  };

  const handleImport = () => {
    if (!activeGlossary || !importText.trim()) return;
    const trimmed = importText.trim();
    const incoming = trimmed.startsWith("{")
      ? parseGlossaryJson(trimmed).terms
      : parseGlossaryCsv(trimmed);

    if (incoming.length === 0) {
      setStatusMessage("No valid glossary terms found in pasted JSON/CSV.");
      return;
    }

    const merged = mergeGlossaryTerms(activeGlossary.terms, incoming, "merge");
    onSaveGlossary(bumpGlossaryRevision(activeGlossary, merged.terms));
    setImportText("");
    setShowImport(false);
    setStatusMessage(
      `Imported ${merged.added} new and ${merged.updated} updated terms.`
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Glossary and Term Lock Manager"
      data-air-video-controls=""
      data-gesture-ignore="true"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 p-0 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:max-h-[88dvh] sm:rounded-2xl dark:border-slate-700 dark:bg-[#131C31]">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <BookMarked className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Glossary &amp; Term Lock
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close glossary modal"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="safe-area-modal-body flex-1 space-y-4 overflow-y-auto overscroll-contain p-5">
          {/* Active Glossary + Term Lock Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#090D16]">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Active glossary"
                value={activeGlossary?.id ?? ""}
                onChange={(e) => onSelectGlossary(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-[#131C31] dark:text-white"
              >
                {glossaries.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.terms.length})
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={newGlossaryName}
                onChange={(e) => setNewGlossaryName(e.target.value)}
                placeholder="New glossary name…"
                className="w-40 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#131C31] dark:text-white"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newGlossaryName.trim()) return;
                  onCreateGlossary(newGlossaryName.trim());
                  setNewGlossaryName("");
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-sky-500"
              >
                <Plus className="h-3.5 w-3.5" />
                New
              </button>
              {glossaries.length > 1 && activeGlossary && (
                <button
                  type="button"
                  onClick={() => onDeleteGlossary(activeGlossary.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-500/20 dark:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              )}
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={termLockEnabled}
                onChange={(e) => onToggleTermLock(e.target.checked)}
                className="h-4 w-4 rounded accent-sky-600"
              />
              Enforce Term Lock in AI &amp; QC
            </label>
          </div>

          {/* Add Term Form */}
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-12 dark:border-slate-800">
            <input
              type="text"
              value={sourceInput}
              onChange={(e) => setSourceInput(e.target.value)}
              placeholder="Source term (e.g. Aether Gate)"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 sm:col-span-4 dark:border-slate-700 dark:bg-[#090D16] dark:text-white"
            />
            <input
              type="text"
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
              placeholder="Locked translation (e.g. Gerbang Aether)"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 sm:col-span-4 dark:border-slate-700 dark:bg-[#090D16] dark:text-white"
            />
            <input
              type="text"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="Optional note"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 sm:col-span-2 dark:border-slate-700 dark:bg-[#090D16] dark:text-white"
            />
            <button
              type="button"
              onClick={handleAddTerm}
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500 sm:col-span-2"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Term
            </button>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 sm:col-span-12 dark:text-slate-400">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={wholeWord}
                  onChange={(e) => setWholeWord(e.target.checked)}
                />
                Whole word
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={caseSensitive}
                  onChange={(e) => setCaseSensitive(e.target.checked)}
                />
                Case sensitive
              </label>
            </div>
          </div>

          {/* Import / Export Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleExport("csv")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-200"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
              <button
                type="button"
                onClick={() => void handleExport("json")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-200"
              >
                <Download className="h-3.5 w-3.5" />
                Export JSON
              </button>
              <button
                type="button"
                onClick={() => setShowImport((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-200"
              >
                <Upload className="h-3.5 w-3.5" />
                Import CSV/JSON
              </button>
            </div>
            {statusMessage && (
              <span className="text-xs text-sky-700 dark:text-sky-300">
                {statusMessage}
              </span>
            )}
          </div>

          {showImport && (
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#090D16]">
              <textarea
                rows={4}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder="Paste CSV (source,target,caseSensitive,wholeWord,note) or JSON export…"
                className="w-full rounded-lg border border-slate-300 bg-white p-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-[#131C31] dark:text-slate-100"
              />
              <button
                type="button"
                onClick={handleImport}
                className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500"
              >
                Merge Terms
              </button>
            </div>
          )}

          {/* Term List */}
          <div className="space-y-1.5">
            {activeGlossary && activeGlossary.terms.length > 0 ? (
              activeGlossary.terms.map((term) => (
                <div
                  key={term.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-[#090D16]/70"
                >
                  <div className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={term.enabled}
                      onChange={() => handleToggleTerm(term.id)}
                      aria-label={`Enable term ${term.source}`}
                    />
                    <span
                      className={
                        term.enabled
                          ? "font-medium text-slate-900 dark:text-white"
                          : "line-through text-slate-400"
                      }
                    >
                      {term.source}
                    </span>
                    <span className="text-slate-400">→</span>
                    <span className="font-semibold text-sky-700 dark:text-sky-300">
                      {term.target}
                    </span>
                    {term.note && (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        ({term.note})
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteTerm(term.id)}
                    aria-label={`Delete term ${term.source}`}
                    className="rounded-md p-1 text-slate-400 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            ) : (
              <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                No terms in this glossary yet. Add character names or domain terms above to lock translations across batches.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
