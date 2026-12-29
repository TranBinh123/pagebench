'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { exportWorkspace } from '@/lib/export-actions';
import { useT, type MessageKey } from '@/lib/i18n';
import type { ExportQuality } from '@/lib/pdf/types';
import { exportBaseName } from '@/lib/pdf/utils';
import { useSettings } from '@/lib/store/settings';
import { useWorkspace } from '@/lib/store/workspace';

interface Props {
  mode: 'pdf' | 'zip';
  onClose: () => void;
}

const QUALITIES: { id: ExportQuality; label: MessageKey; hint: MessageKey }[] = [
  { id: 'original', label: 'export.q.original', hint: 'export.q.originalHint' },
  { id: 'balanced', label: 'export.q.balanced', hint: 'export.q.balancedHint' },
  { id: 'small', label: 'export.q.small', hint: 'export.q.smallHint' },
];

const inputClass =
  'h-9 w-full min-w-0 rounded-md border border-line bg-paper px-2.5 text-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/40';

export function ExportDialog({ mode, onClose }: Props) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const quality = useSettings((s) => s.exportQuality);
  const setQuality = useSettings((s) => s.setExportQuality);
  const zip = mode === 'zip';

  const documents = useWorkspace((s) => s.documents);
  const [fileName, setFileName] = useState(() => {
    const docs = useWorkspace.getState().documents;
    return !zip && docs.length === 1 ? exportBaseName(docs[0]) : 'pagebench';
  });
  const [names, setNames] = useState<Record<string, string>>(() =>
    Object.fromEntries(useWorkspace.getState().documents.map((d) => [d.id, exportBaseName(d)])),
  );
  // Start from the documents ticked in the sidebar; if none are ticked, start with all of them.
  const [chosen, setChosen] = useState<Set<string>>(() => {
    const { documents: docs, selectedDocIds } = useWorkspace.getState();
    const ticked = docs.filter((d) => selectedDocIds.includes(d.id)).map((d) => d.id);
    return new Set(ticked.length > 0 ? ticked : docs.map((d) => d.id));
  });

  const count = useMemo(() => documents.filter((d) => chosen.has(d.id)).length, [documents, chosen]);
  const allChosen = count === documents.length;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    nameRef.current?.focus();
    nameRef.current?.select();
  }, []);

  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = count > 0 && !allChosen;
  }, [count, allChosen]);

  const toggle = (id: string) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (zip && count === 0) return;
    ref.current?.close();
    void exportWorkspace({
      zip,
      fileName,
      docNames: names,
      docIds: zip ? documents.filter((d) => chosen.has(d.id)).map((d) => d.id) : undefined,
      quality,
    });
  };

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
      aria-labelledby="export-title"
      className="m-auto w-[min(32rem,calc(100vw-1.5rem))] rounded-lg border border-line bg-paper p-0 text-ink shadow-xl backdrop:bg-navy/60"
    >
      <form onSubmit={submit} className="flex max-h-[calc(100dvh-1.5rem)] flex-col text-left">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 id="export-title" className="text-base font-semibold">
            {t(zip ? 'export.titleZip' : 'export.titlePdf')}
          </h2>
          <button
            type="button"
            title={t('export.close')}
            aria-label={t('export.close')}
            onClick={() => ref.current?.close()}
            className="rounded p-1 text-subtle hover:bg-sun hover:text-navy"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">{t(zip ? 'export.zipName' : 'export.fileName')}</span>
            <span className="flex items-center gap-2">
              <input
                ref={nameRef}
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                maxLength={120}
                autoComplete="off"
                spellCheck={false}
                className={inputClass}
              />
              <span className="shrink-0 text-subtle">{zip ? '.zip' : '.pdf'}</span>
            </span>
          </label>

          {zip && (
            <fieldset className="space-y-2 text-sm">
              <legend className="sr-only">{t('export.files')}</legend>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex cursor-pointer items-center gap-2 font-medium">
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    checked={allChosen}
                    onChange={() => setChosen(allChosen ? new Set() : new Set(documents.map((d) => d.id)))}
                    className="h-4 w-4 accent-brand"
                  />
                  {t(allChosen ? 'export.selectNone' : 'export.selectAll')}
                </label>
                <span className="tabular-nums text-subtle" aria-live="polite">
                  {t('export.count', { n: count, total: documents.length })}
                </span>
              </div>
              <ul className="max-h-56 space-y-1 overflow-y-auto rounded-md border border-line p-1.5">
                {documents.map((doc) => {
                  const on = chosen.has(doc.id);
                  return (
                    <li key={doc.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => toggle(doc.id)}
                        aria-label={t('sidebar.select', { name: doc.name })}
                        className="h-4 w-4 shrink-0 accent-brand"
                      />
                      <input
                        value={names[doc.id] ?? ''}
                        onChange={(e) => setNames((prev) => ({ ...prev, [doc.id]: e.target.value }))}
                        aria-label={t('export.fileNameOf', { name: doc.name })}
                        maxLength={120}
                        autoComplete="off"
                        spellCheck={false}
                        disabled={!on}
                        className={cn(inputClass, 'h-8', !on && 'opacity-50')}
                      />
                      <span className="shrink-0 text-subtle">.pdf</span>
                    </li>
                  );
                })}
              </ul>
              {count === 0 && <p className="text-sm text-subtle">{t('export.pickOne')}</p>}
            </fieldset>
          )}

          <fieldset className="space-y-1.5 text-sm">
            <legend className="mb-1 font-medium">{t('export.quality')}</legend>
            {QUALITIES.map((q) => (
              <label
                key={q.id}
                className={cn(
                  'flex cursor-pointer items-start gap-2.5 rounded-md border p-2.5',
                  quality === q.id ? 'border-brand bg-brand/15' : 'border-line hover:border-brand/60',
                )}
              >
                <input
                  type="radio"
                  name="export-quality"
                  checked={quality === q.id}
                  onChange={() => setQuality(q.id)}
                  className="mt-0.5 h-4 w-4 accent-brand"
                />
                <span>
                  <span className="block font-medium">{t(q.label)}</span>
                  <span className="block text-subtle">{t(q.hint)}</span>
                </span>
              </label>
            ))}
            <p className="pt-1 text-subtle">{t('export.note')}</p>
          </fieldset>
        </div>

        <div className="flex justify-end gap-2 border-t border-line px-4 py-3">
          <Button variant="ghost" onClick={() => ref.current?.close()}>
            {t('export.cancel')}
          </Button>
          <Button type="submit" variant="solid" disabled={zip && count === 0}>
            {t('export.submit')}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
