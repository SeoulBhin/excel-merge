import { merge, readFile, writeResult, type Decisions, type MergeResult, type Plan, type Sheet, type Table } from './core';

export type Request =
  | { type: 'read'; name: string; bytes: Uint8Array }
  | { type: 'merge'; tables: Table[]; plan: Plan; decisions: Decisions }
  | { type: 'write'; result: MergeResult };
export type Reply = { read: Sheet[]; merge: MergeResult; write: Uint8Array };
export type Message =
  | { id: number; progress: [string, number, number] }
  | { id: number; ok: unknown }
  | { id: number; error: string };

const post = (m: Message) => self.postMessage(m);

self.onmessage = ({ data: { id, req } }: MessageEvent<{ id: number; req: Request }>) => {
  try {
    const ok =
      req.type === 'read' ? readFile(req.name, req.bytes)
      : req.type === 'merge' ? merge(req.tables, req.plan, req.decisions, (...progress) => post({ id, progress }))
      : writeResult(req.result);
    post({ id, ok });
  } catch (e) {
    post({ id, error: e instanceof Error ? e.message : String(e) });
  }
};
