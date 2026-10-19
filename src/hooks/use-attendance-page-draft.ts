import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/api-client';
import {
  getPageDraft,
  publishPage,
  restorePage,
  savePageDraft,
  type PageDraft,
} from '@/lib/api/attendance-page';
import {
  normalizeAttendancePage,
  validateAttendancePage,
  type AttendancePageDocument,
} from '@/lib/attendance-page';

export function useAttendancePageDraft(queueId: string) {
  const [document, setDocument] = useState<AttendancePageDocument | null>(null);
  const [status, setStatus] = useState<
    'loading' | 'saved' | 'dirty' | 'saving' | 'error' | 'conflict'
  >('loading');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<PageDraft['revisions']>([]);
  const [publishedRevision, setPublishedRevision] = useState<number | null>(null);
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);
  const current = useRef<AttendancePageDocument | null>(null);
  const revision = useRef(0);
  const saved = useRef('');
  const blocked = useRef(false);
  const working = useRef(false);
  const undo = useRef<AttendancePageDocument[]>([]);
  const redo = useRef<AttendancePageDocument[]>([]);
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  const reload = useCallback(async () => {
    try {
      await chain.current;
      const data = await getPageDraft(queueId);
      if (current.current) undo.current = [...undo.current, current.current].slice(-50);
      const next = normalizeAttendancePage(data.document) ?? data.document;
      current.current = next;
      revision.current = data.revision;
      saved.current = JSON.stringify(data.document);
      blocked.current = false;
      redo.current = [];
      setUndoCount(undo.current.length);
      setRedoCount(0);
      setDocument(next);
      setHistory(data.revisions);
      setPublishedRevision(data.publishedRevision);
      setStatus(next === data.document ? 'saved' : 'dirty');
    } catch {
      setStatus('error');
    }
  }, [queueId]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const change = useCallback((next: AttendancePageDocument) => {
    if (working.current || !current.current) return;
    undo.current = [...undo.current, current.current].slice(-50);
    redo.current = [];
    current.current = next;
    setDocument(next);
    setUndoCount(undo.current.length);
    setRedoCount(0);
    if (!blocked.current) setStatus('dirty');
  }, []);
  function travel(backward: boolean) {
    if (working.current || !current.current) return;
    const from = backward ? undo : redo;
    const to = backward ? redo : undo;
    const next = from.current.pop();
    if (!next) return;
    to.current.push(current.current);
    current.current = next;
    setDocument(next);
    setUndoCount(undo.current.length);
    setRedoCount(redo.current.length);
    if (!blocked.current) setStatus('dirty');
  }
  const save = useCallback(() => {
    const task = chain.current.then(async () => {
      const next = current.current;
      if (!next || blocked.current) throw new Error('page_conflict');
      if (revision.current > 0 && JSON.stringify(next) === saved.current) return revision.current;
      if (!validateAttendancePage(next).ok) {
        setStatus('error');
        throw new Error('invalid_page');
      }
      setStatus('saving');
      try {
        const result = await savePageDraft(queueId, next, revision.current);
        revision.current = result.revision;
        saved.current = JSON.stringify(next);
        setStatus(JSON.stringify(current.current) === saved.current ? 'saved' : 'dirty');
        return result.revision;
      } catch (error) {
        blocked.current = error instanceof ApiError && error.status === 409;
        setStatus(blocked.current ? 'conflict' : 'error');
        throw error;
      }
    });
    chain.current = task.catch(() => undefined);
    return task;
  }, [queueId]);
  useEffect(() => {
    if (!document || status !== 'dirty') return;
    const timer = setTimeout(() => {
      void save().catch(() => undefined);
    }, 800);
    return () => clearTimeout(timer);
  }, [document, status, save]);

  async function publish() {
    if (working.current || blocked.current) return;
    working.current = true;
    setBusy(true);
    try {
      const savedRevision = await save();
      await publishPage(queueId, savedRevision);
      const data = await getPageDraft(queueId);
      setPublishedRevision(data.publishedRevision);
      setHistory(data.revisions);
    } catch (error) {
      blocked.current = error instanceof ApiError && error.status === 409;
      setStatus(blocked.current ? 'conflict' : 'error');
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  async function restore(id: string) {
    if (working.current || blocked.current) return;
    working.current = true;
    setBusy(true);
    try {
      const savedRevision = await save();
      const result = await restorePage(queueId, id, savedRevision);
      if (current.current) undo.current = [...undo.current, current.current].slice(-50);
      redo.current = [];
      const next = normalizeAttendancePage(result.document) ?? result.document;
      current.current = next;
      revision.current = result.revision;
      saved.current = JSON.stringify(result.document);
      setDocument(next);
      setUndoCount(undo.current.length);
      setRedoCount(0);
      setStatus(next === result.document ? 'saved' : 'dirty');
    } catch (error) {
      blocked.current = error instanceof ApiError && error.status === 409;
      setStatus(blocked.current ? 'conflict' : 'error');
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  return {
    document,
    status,
    busy,
    history,
    publishedRevision,
    undoCount,
    redoCount,
    change,
    undo: () => travel(true),
    redo: () => travel(false),
    save,
    publish,
    restore,
    reload,
  };
}
