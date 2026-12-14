/** CPU の思考を UI スレッドの外で行う Web Worker */
import type { Color } from '../logic/board.ts';
import { think, type EngineConfig } from './engine.ts';

export interface ThinkRequest {
  id: number;
  board: number[];
  color: Color;
  config: EngineConfig;
}

export interface ThinkResponse {
  id: number;
  move: number | null;
  summary: string;
}

self.onmessage = (e: MessageEvent<ThinkRequest>) => {
  const { id, board, color, config } = e.data;
  const r = think(Int8Array.from(board), color, config);
  const res: ThinkResponse = { id, move: r.move, summary: r.summary };
  self.postMessage(res);
};
