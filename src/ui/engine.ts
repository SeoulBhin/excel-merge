import type { Progress } from '../core';
import type { Message, Reply, Request } from '../worker';

const worker = new Worker(new URL('../worker.ts', import.meta.url), { type: 'module' });
const waiting = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void; onProgress?: Progress }>();
let next = 0;

worker.onmessage = ({ data }: MessageEvent<Message>) => {
  const w = waiting.get(data.id);
  if (!w) return;
  if ('progress' in data) return w.onProgress?.(...data.progress);
  waiting.delete(data.id);
  if ('error' in data) w.reject(new Error(data.error));
  else w.resolve(data.ok as never);
};
worker.onerror = () => {
  for (const w of waiting.values()) w.reject(new Error('처리 중에 멈췄어요. 새로고침하고 다시 해 주세요.'));
  waiting.clear();
};

/** 화면이 멈추지 않게 엔진을 워커에서 돌린다. */
export function ask<T extends Request>(req: T, onProgress?: Progress): Promise<Reply[T['type']]> {
  return new Promise((resolve, reject) => {
    waiting.set(++next, { resolve, reject, onProgress });
    worker.postMessage({ id: next, req });
  });
}
