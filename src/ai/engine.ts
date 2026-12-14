/**
 * CPU の思考エンジン。
 * - alphabeta: 反復深化 + α-β(negamax)。残りマスが少なくなったら終局まで完全読み
 * - mcts: UCT によるモンテカルロ木探索（ランダムプレイアウト）
 * - random: 合法手からランダム
 *
 * 探索中は盤面を書き換えて戻す(make/unmake)方式で、配列の確保を避けている。
 */
import {
  BLACK, CELLS, DIRECTIONS, EMPTY, SIZE,
  type Board, type Color,
} from '../logic/board.ts';

// ---------------------------------------------------------------------------
// 高速な着手生成（各マスから8方向へのマス列を事前計算）
// ---------------------------------------------------------------------------

const RAYS: number[][][] = [];
for (let pos = 0; pos < CELLS; pos++) {
  const r0 = Math.floor(pos / SIZE);
  const c0 = pos % SIZE;
  const rays: number[][] = [];
  for (const [dr, dc] of DIRECTIONS) {
    const ray: number[] = [];
    let r = r0 + dr;
    let c = c0 + dc;
    while (r >= 0 && r < SIZE && c >= 0 && c < SIZE) {
      ray.push(r * SIZE + c);
      r += dr;
      c += dc;
    }
    if (ray.length >= 2) rays.push(ray); // 挟むには最低2マス必要
  }
  RAYS.push(rays);
}

function canMove(b: Int8Array, pos: number, color: number): boolean {
  if (b[pos] !== EMPTY) return false;
  for (const ray of RAYS[pos]) {
    if (b[ray[0]] !== -color) continue;
    let k = 1;
    while (k < ray.length && b[ray[k]] === -color) k++;
    if (k < ray.length && b[ray[k]] === color) return true;
  }
  return false;
}

function genMoves(b: Int8Array, color: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < CELLS; i++) if (b[i] === EMPTY && canMove(b, i, color)) out.push(i);
  return out;
}

function countMoves(b: Int8Array, color: number): number {
  let n = 0;
  for (let i = 0; i < CELLS; i++) if (b[i] === EMPTY && canMove(b, i, color)) n++;
  return n;
}

/** 着手して返した石を stack に積む。返した枚数を返す */
function doMove(b: Int8Array, pos: number, color: number, stack: Int8Array, sp: number): number {
  let n = 0;
  for (const ray of RAYS[pos]) {
    if (b[ray[0]] !== -color) continue;
    let k = 1;
    while (k < ray.length && b[ray[k]] === -color) k++;
    if (k < ray.length && b[ray[k]] === color) {
      for (let j = 0; j < k; j++) {
        b[ray[j]] = color;
        stack[sp + n++] = ray[j];
      }
    }
  }
  b[pos] = color;
  return n;
}

function undoMove(b: Int8Array, pos: number, color: number, stack: Int8Array, sp: number, n: number): void {
  for (let j = 0; j < n; j++) b[stack[sp + j]] = -color;
  b[pos] = EMPTY;
}

function discDiff(b: Int8Array, color: number): number {
  let d = 0;
  let empty = 0;
  for (let i = 0; i < CELLS; i++) {
    if (b[i] === EMPTY) empty++;
    else d += b[i] * color;
  }
  // 空きマスは勝った側のものとして数える（一般的な大会ルール）
  if (d > 0) d += empty;
  else if (d < 0) d -= empty;
  return d;
}

// ---------------------------------------------------------------------------
// 評価関数
// ---------------------------------------------------------------------------

/** 位置の重み。隅が高く、隅の隣(X打ち・C打ち)が低い */
// prettier-ignore
export const WEIGHTS: readonly number[] = [
  100, -25, 10,  5,  5, 10, -25, 100,
  -25, -50, -2, -2, -2, -2, -50, -25,
   10,  -2,  1,  1,  1,  1,  -2,  10,
    5,  -2,  1,  0,  0,  1,  -2,   5,
    5,  -2,  1,  0,  0,  1,  -2,   5,
   10,  -2,  1,  1,  1,  1,  -2,  10,
  -25, -50, -2, -2, -2, -2, -50, -25,
  100, -25, 10,  5,  5, 10, -25, 100,
];

const CORNERS = [0, 7, 56, 63];
/** 各隅に対応する X/C マス。隅が埋まったらペナルティを消す */
const CORNER_NEIGHBORS: Record<number, number[]> = {
  0: [1, 8, 9], 7: [6, 15, 14], 56: [48, 57, 49], 63: [62, 55, 54],
};

/** 手番側から見た評価値（大きいほど手番側が有利） */
export function evaluate(b: Int8Array, color: number): number {
  let pos = 0;
  let empties = 0;
  for (let i = 0; i < CELLS; i++) {
    const v = b[i];
    if (v === EMPTY) empties++;
    else pos += WEIGHTS[i] * v;
  }
  // 隅を取った後の X/C マスは危険ではないので重みを打ち消す
  for (const c of CORNERS) {
    if (b[c] === EMPTY) continue;
    for (const n of CORNER_NEIGHBORS[c]) {
      if (b[n] !== EMPTY) pos -= WEIGHTS[n] * b[n];
    }
  }
  pos *= color;

  const my = countMoves(b, color);
  const opp = countMoves(b, -color);
  const mobility = (100 * (my - opp)) / (my + opp + 2);

  // 序中盤は着手可能数と位置、終盤ほど石数を重視
  let discs = 0;
  if (empties < 20) {
    for (let i = 0; i < CELLS; i++) discs += b[i];
    discs *= color;
  }
  const phase = empties / 60; // 1(序盤) → 0(終盤)
  return Math.round(pos + mobility * (0.5 + phase) + discs * (1 - phase) * 4);
}

// ---------------------------------------------------------------------------
// α-β 探索
// ---------------------------------------------------------------------------

/** 勝敗が確定した局面のスコア。評価値と区別できるよう大きくする */
export const WIN_SCORE = 100000;

export interface SearchResult {
  /** 最善手（打てる手がなければ null） */
  move: number | null;
  /**
   * 手番側から見たスコア。
   * exact=true の場合は最終石差。|score| >= WIN_SCORE は読み切りでの勝敗（石差 = score ∓ WIN_SCORE）
   */
  score: number;
  /** 読んだ深さ（手数） */
  depth: number;
  nodes: number;
  /** 終局まで完全に読み切ったか */
  exact: boolean;
  timeMs: number;
  /** 各候補手のスコア（UI表示用、深さ depth のもの） */
  candidates: { move: number; score: number }[];
}

export interface AlphaBetaOptions {
  maxDepth: number;
  timeMs: number;
  /** 残り空きマスがこれ以下なら終局まで完全読み */
  endgameDepth: number;
  /** 弱くするためのノイズ（評価値に加える乱数の幅） */
  noise?: number;
  random?: () => number;
}

class Aborted extends Error {}

const STATIC_ORDER = Array.from({ length: CELLS }, (_, i) => i).sort((a, b) => WEIGHTS[b] - WEIGHTS[a]);
const ORDER_RANK = new Int8Array(CELLS);
STATIC_ORDER.forEach((sq, rank) => { ORDER_RANK[sq] = rank; });

class AlphaBeta {
  nodes = 0;
  private stack = new Int8Array(CELLS * 64);
  private deadline: number;
  private b: Int8Array;

  constructor(board: Board, deadline: number) {
    this.b = new Int8Array(board);
    this.deadline = deadline;
  }

  private tick(): void {
    this.nodes++;
    if ((this.nodes & 2047) === 0 && performance.now() > this.deadline) throw new Aborted();
  }

  /** 中盤探索（評価関数を使う） */
  search(color: number, depth: number, alpha: number, beta: number, passed: boolean, sp: number): number {
    this.tick();
    const b = this.b;
    if (depth === 0) return evaluate(b, color);
    const moves = genMoves(b, color);
    if (moves.length === 0) {
      if (passed) return this.terminal(color);
      return -this.search(-color, depth, -beta, -alpha, true, sp);
    }
    moves.sort((x, y) => ORDER_RANK[x] - ORDER_RANK[y]);
    let best = -Infinity;
    for (const m of moves) {
      const n = doMove(b, m, color, this.stack, sp);
      const v = -this.search(-color, depth - 1, -beta, -alpha, false, sp + n);
      undoMove(b, m, color, this.stack, sp, n);
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }

  /** 終盤の完全読み。戻り値は最終石差 */
  solve(color: number, alpha: number, beta: number, passed: boolean, sp: number): number {
    this.tick();
    const b = this.b;
    const moves = genMoves(b, color);
    if (moves.length === 0) {
      if (passed) return discDiff(b, color);
      return -this.solve(-color, -beta, -alpha, true, sp);
    }
    // 速さ優先: 相手の着手可能数が少なくなる手から読む
    if (moves.length > 2) {
      const keyed = moves.map((m) => {
        const n = doMove(b, m, color, this.stack, sp);
        const k = countMoves(b, -color) * 64 + ORDER_RANK[m];
        undoMove(b, m, color, this.stack, sp, n);
        return [k, m] as const;
      });
      keyed.sort((x, y) => x[0] - y[0]);
      for (let i = 0; i < moves.length; i++) moves[i] = keyed[i][1];
    }
    let best = -Infinity;
    for (const m of moves) {
      const n = doMove(b, m, color, this.stack, sp);
      const v = -this.solve(-color, -beta, -alpha, false, sp + n);
      undoMove(b, m, color, this.stack, sp, n);
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }

  private terminal(color: number): number {
    const d = discDiff(this.b, color);
    return d > 0 ? WIN_SCORE + d : d < 0 ? -WIN_SCORE + d : 0;
  }

  /** ルート: 各手のスコアを（深さ depth で）正確に求める */
  root(color: number, moves: number[], depth: number, exact: boolean): { move: number; score: number }[] {
    const b = this.b;
    const out: { move: number; score: number }[] = [];
    let alpha = -Infinity;
    for (const m of moves) {
      const n = doMove(b, m, color, this.stack, 0);
      // 最善手以外も「最善手との差」が分かるよう、窓を少しだけ広げる
      const lower = alpha === -Infinity ? -Infinity : alpha - 1;
      const v = exact
        ? -this.solve(-color, -Infinity, -lower, false, n)
        : -this.search(-color, depth - 1, -Infinity, -lower, false, n);
      undoMove(b, m, color, this.stack, 0, n);
      out.push({ move: m, score: v });
      if (v > alpha) alpha = v;
    }
    return out;
  }
}

export function alphaBeta(board: Board, color: Color, opts: AlphaBetaOptions): SearchResult {
  const start = performance.now();
  const rand = opts.random ?? Math.random;
  const moves = genMoves(board, color);
  const base = { nodes: 0, timeMs: 0, candidates: [] as { move: number; score: number }[] };
  if (moves.length === 0) return { ...base, move: null, score: 0, depth: 0, exact: false };
  moves.sort((x, y) => ORDER_RANK[x] - ORDER_RANK[y]);

  let empties = 0;
  for (let i = 0; i < CELLS; i++) if (board[i] === EMPTY) empties++;

  const engine = new AlphaBeta(board, start + opts.timeMs);
  const pick = (cands: { move: number; score: number }[]) => {
    let best = cands[0];
    let bestKey = -Infinity;
    for (const c of cands) {
      const key = c.score + (opts.noise ? (rand() - 0.5) * opts.noise : 0);
      if (key > bestKey) { bestKey = key; best = c; }
    }
    return best;
  };

  // 完全読み（時間切れになったら中盤探索にフォールバック）
  if (empties <= opts.endgameDepth) {
    try {
      const cands = engine.root(color, moves, empties, true);
      const best = pick(cands);
      return {
        move: best.move, score: best.score, depth: empties, nodes: engine.nodes,
        exact: true, timeMs: performance.now() - start, candidates: cands,
      };
    } catch (e) {
      if (!(e instanceof Aborted)) throw e;
    }
  }

  let result: SearchResult | null = null;
  let order = moves;
  const maxDepth = Math.min(opts.maxDepth, empties);
  for (let d = 1; d <= maxDepth; d++) {
    try {
      const cands = engine.root(color, order, d, false);
      const best = pick(cands);
      result = {
        move: best.move, score: best.score, depth: d, nodes: engine.nodes,
        exact: false, timeMs: performance.now() - start, candidates: cands,
      };
      // 次の深さは良さそうな手から読む
      order = [...cands].sort((x, y) => y.score - x.score).map((c) => c.move);
    } catch (e) {
      if (!(e instanceof Aborted)) throw e;
      break;
    }
  }
  if (!result) {
    // 深さ1すら終わらないことは通常ないが、念のため
    return { ...base, move: moves[0], score: 0, depth: 0, exact: false, nodes: engine.nodes, timeMs: performance.now() - start };
  }
  result.nodes = engine.nodes;
  result.timeMs = performance.now() - start;
  return result;
}

/** 完全読みで最終石差を返す（テスト用） */
export function solveExact(board: Board, color: Color): number {
  const e = new AlphaBeta(board, Infinity);
  return e.solve(color, -Infinity, Infinity, false, 0);
}

// ---------------------------------------------------------------------------
// MCTS (UCT)
// ---------------------------------------------------------------------------

export interface MctsOptions {
  timeMs: number;
  /** プレイアウト数の上限（テストで決定的にしたいとき用） */
  maxPlayouts?: number;
  /** UCB の探索係数 */
  c?: number;
  random?: () => number;
}

export interface MctsResult {
  move: number | null;
  /** 手番側の推定勝率 0..1 */
  winRate: number;
  playouts: number;
  timeMs: number;
  candidates: { move: number; visits: number; winRate: number }[];
}

const PASS = -1;

interface Node {
  move: number;
  /** この局面で打つ側 */
  toMove: number;
  parent: Node | null;
  children: Node[];
  untried: number[] | null;
  visits: number;
  /** この局面に着手した側(= -toMove)から見た勝ち数 */
  wins: number;
}

export function mcts(board: Board, color: Color, opts: MctsOptions): MctsResult {
  const start = performance.now();
  const rand = opts.random ?? Math.random;
  const c = opts.c ?? 1.4;
  const rootMoves = genMoves(board, color);
  if (rootMoves.length === 0) {
    return { move: null, winRate: 0.5, playouts: 0, timeMs: 0, candidates: [] };
  }

  const root: Node = { move: PASS, toMove: color, parent: null, children: [], untried: null, visits: 0, wins: 0 };
  const b = new Int8Array(CELLS);
  const stack = new Int8Array(CELLS * 64);
  let playouts = 0;
  const limit = opts.maxPlayouts ?? Infinity;

  const movesAt = (toMove: number): number[] => {
    const ms = genMoves(b, toMove);
    if (ms.length > 0) return ms;
    // パスが可能なのは相手が打てる場合のみ。両者打てなければ終局(空配列)
    return countMoves(b, -toMove) > 0 ? [PASS] : [];
  };

  while (playouts < limit) {
    if ((playouts & 63) === 0 && performance.now() - start > opts.timeMs) break;
    b.set(board);
    let node = root;

    // 1. 選択
    while (node.untried !== null && node.untried.length === 0 && node.children.length > 0) {
      const logN = Math.log(node.visits);
      let best: Node = node.children[0];
      let bestU = -Infinity;
      for (const ch of node.children) {
        const u = ch.wins / ch.visits + c * Math.sqrt(logN / ch.visits);
        if (u > bestU) { bestU = u; best = ch; }
      }
      node = best;
      if (node.move !== PASS) doMove(b, node.move, -node.toMove, stack, 0);
    }

    // 2. 展開
    if (node.untried === null) node.untried = movesAt(node.toMove);
    if (node.untried.length > 0) {
      const i = Math.floor(rand() * node.untried.length);
      const m = node.untried[i];
      node.untried[i] = node.untried[node.untried.length - 1];
      node.untried.pop();
      if (m !== PASS) doMove(b, m, node.toMove, stack, 0);
      const child: Node = { move: m, toMove: -node.toMove, parent: node, children: [], untried: null, visits: 0, wins: 0 };
      node.children.push(child);
      node = child;
    }

    // 3. プレイアウト（ランダム）
    let turn = node.toMove;
    let passes = 0;
    while (passes < 2) {
      const ms = genMoves(b, turn);
      if (ms.length === 0) {
        passes++;
      } else {
        passes = 0;
        doMove(b, ms[Math.floor(rand() * ms.length)], turn, stack, 0);
      }
      turn = -turn;
    }
    let diff = 0;
    for (let i = 0; i < CELLS; i++) diff += b[i];
    const winnerColor = diff > 0 ? BLACK : diff < 0 ? -BLACK : 0;

    // 4. 逆伝播
    for (let n: Node | null = node; n; n = n.parent) {
      n.visits++;
      const mover = -n.toMove;
      if (winnerColor === 0) n.wins += 0.5;
      else if (winnerColor === mover) n.wins += 1;
    }
    playouts++;
  }

  const candidates = root.children
    .map((ch) => ({ move: ch.move, visits: ch.visits, winRate: ch.visits ? ch.wins / ch.visits : 0 }))
    .sort((x, y) => y.visits - x.visits);
  const best = candidates[0] ?? { move: rootMoves[0], visits: 0, winRate: 0.5 };
  return {
    move: best.move,
    winRate: best.winRate,
    playouts,
    timeMs: performance.now() - start,
    candidates,
  };
}

// ---------------------------------------------------------------------------
// 共通インターフェース
// ---------------------------------------------------------------------------

export type EngineConfig =
  | { kind: 'random' }
  | { kind: 'alphabeta'; maxDepth: number; timeMs: number; endgameDepth: number; noise?: number }
  | { kind: 'mcts'; timeMs: number };

export interface ThinkResult {
  move: number | null;
  /** 表示用の要約 */
  summary: string;
  detail: SearchResult | MctsResult | null;
}

export const PRESETS = {
  random: { label: 'ランダム', config: { kind: 'random' } },
  easy: { label: 'α-β よわい（2手読み）', config: { kind: 'alphabeta', maxDepth: 2, timeMs: 300, endgameDepth: 0, noise: 60 } },
  normal: { label: 'α-β ふつう（4手読み）', config: { kind: 'alphabeta', maxDepth: 4, timeMs: 800, endgameDepth: 10 } },
  hard: { label: 'α-β つよい（〜1.5秒）', config: { kind: 'alphabeta', maxDepth: 64, timeMs: 1500, endgameDepth: 16 } },
  mcts: { label: 'MCTS（1.5秒）', config: { kind: 'mcts', timeMs: 1500 } },
} as const satisfies Record<string, { label: string; config: EngineConfig }>;

export type PresetKey = keyof typeof PRESETS;

function formatScore(r: SearchResult): string {
  if (r.exact) {
    const s = r.score > 0 ? `+${r.score}` : `${r.score}`;
    return `完全読み: 石差 ${s}`;
  }
  if (Math.abs(r.score) >= WIN_SCORE) {
    const d = r.score > 0 ? r.score - WIN_SCORE : r.score + WIN_SCORE;
    return `深さ${r.depth}で${r.score > 0 ? '勝ち' : '負け'}確定（石差 ${d > 0 ? '+' : ''}${d}）`;
  }
  return `深さ${r.depth} / 評価値 ${r.score > 0 ? '+' : ''}${r.score}`;
}

export function think(board: Board, color: Color, config: EngineConfig, random: () => number = Math.random): ThinkResult {
  switch (config.kind) {
    case 'random': {
      const ms = genMoves(board, color);
      const move = ms.length ? ms[Math.floor(random() * ms.length)] : null;
      return { move, summary: 'ランダムに選択', detail: null };
    }
    case 'alphabeta': {
      const r = alphaBeta(board, color, { ...config, random });
      return {
        move: r.move,
        summary: `${formatScore(r)} / ${r.nodes.toLocaleString()}局面 / ${Math.round(r.timeMs)}ms`,
        detail: r,
      };
    }
    case 'mcts': {
      const r = mcts(board, color, { timeMs: config.timeMs, random });
      return {
        move: r.move,
        summary: `推定勝率 ${(r.winRate * 100).toFixed(1)}% / ${r.playouts.toLocaleString()}プレイアウト / ${Math.round(r.timeMs)}ms`,
        detail: r,
      };
    }
  }
}
