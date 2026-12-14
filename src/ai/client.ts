import type { Board, Color } from '../logic/board.ts';
import type { EngineConfig } from './engine.ts';
import type { ThinkRequest, ThinkResponse } from './worker.ts';

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, (r: ThinkResponse) => void>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<ThinkResponse>) => {
      const resolve = pending.get(e.data.id);
      pending.delete(e.data.id);
      resolve?.(e.data);
    };
  }
  return worker;
}

export interface ThinkHandle {
  promise: Promise<ThinkResponse>;
  /** 思考を打ち切る（Worker ごと作り直す） */
  cancel: () => void;
}

export function requestThink(board: Board, color: Color, config: EngineConfig): ThinkHandle {
  const id = nextId++;
  const promise = new Promise<ThinkResponse>((resolve) => pending.set(id, resolve));
  const req: ThinkRequest = { id, board: Array.from(board), color, config };
  getWorker().postMessage(req);
  return {
    promise,
    cancel: () => {
      if (!pending.has(id)) return;
      pending.delete(id);
      worker?.terminate();
      worker = null;
      // 同じ Worker で待っていた他の要求も破棄される
      pending.clear();
    },
  };
}
