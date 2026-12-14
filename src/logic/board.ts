/**
 * オセロ(リバーシ)のルール。
 * 盤面は長さ64の Int8Array（index = row * 8 + col）。値は 1=黒, -1=白, 0=空。
 * 関数はすべて引数の盤面を書き換えない（AI用の高速版は ai/ 側で別に持つ）。
 */

export type Color = 1 | -1;
export const BLACK: Color = 1;
export const WHITE: Color = -1;
export const EMPTY = 0;
export const SIZE = 8;
export const CELLS = SIZE * SIZE;

export type Board = Int8Array;

/** 8方向（行の増分, 列の増分） */
export const DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1], [0, 1],
  [1, -1], [1, 0], [1, 1],
];

export const opponent = (c: Color): Color => (c === BLACK ? WHITE : BLACK);
export const toIndex = (row: number, col: number): number => row * SIZE + col;
export const rowOf = (i: number): number => Math.floor(i / SIZE);
export const colOf = (i: number): number => i % SIZE;

/** "d3" 形式の座標表記 */
export const toNotation = (i: number): string =>
  String.fromCharCode(97 + colOf(i)) + (rowOf(i) + 1);

export function fromNotation(s: string): number {
  const col = s.toLowerCase().charCodeAt(0) - 97;
  const row = Number(s.slice(1)) - 1;
  if (col < 0 || col >= SIZE || !(row >= 0 && row < SIZE)) {
    throw new Error(`invalid square: ${s}`);
  }
  return toIndex(row, col);
}

export function initialBoard(): Board {
  const b = new Int8Array(CELLS);
  b[toIndex(3, 3)] = WHITE;
  b[toIndex(4, 4)] = WHITE;
  b[toIndex(3, 4)] = BLACK;
  b[toIndex(4, 3)] = BLACK;
  return b;
}

/** pos に color を置いたときに返る石の index 一覧（置けなければ空配列） */
export function flipsFor(board: Board, pos: number, color: Color): number[] {
  if (board[pos] !== EMPTY) return [];
  const r0 = rowOf(pos);
  const c0 = colOf(pos);
  const result: number[] = [];
  for (const [dr, dc] of DIRECTIONS) {
    let r = r0 + dr;
    let c = c0 + dc;
    const line: number[] = [];
    while (r >= 0 && r < SIZE && c >= 0 && c < SIZE && board[r * SIZE + c] === -color) {
      line.push(r * SIZE + c);
      r += dr;
      c += dc;
    }
    if (line.length > 0 && r >= 0 && r < SIZE && c >= 0 && c < SIZE && board[r * SIZE + c] === color) {
      result.push(...line);
    }
  }
  return result;
}

export function isLegal(board: Board, pos: number, color: Color): boolean {
  return flipsFor(board, pos, color).length > 0;
}

export function legalMoves(board: Board, color: Color): number[] {
  const moves: number[] = [];
  for (let i = 0; i < CELLS; i++) {
    if (board[i] === EMPTY && isLegal(board, i, color)) moves.push(i);
  }
  return moves;
}

/** 着手後の新しい盤面を返す。非合法手なら例外 */
export function applyMove(board: Board, pos: number, color: Color): Board {
  const flips = flipsFor(board, pos, color);
  if (flips.length === 0) throw new Error(`illegal move: ${toNotation(pos)}`);
  const next = new Int8Array(board);
  next[pos] = color;
  for (const f of flips) next[f] = color;
  return next;
}

export interface Count {
  black: number;
  white: number;
  empty: number;
}

export function countDiscs(board: Board): Count {
  let black = 0;
  let white = 0;
  for (let i = 0; i < CELLS; i++) {
    if (board[i] === BLACK) black++;
    else if (board[i] === WHITE) white++;
  }
  return { black, white, empty: CELLS - black - white };
}

// ---------------------------------------------------------------------------
// 対局の状態（パスと終局を含む）
// ---------------------------------------------------------------------------

export interface GameState {
  board: Board;
  /** 次に打つ側（終局時は最後の手番のまま） */
  turn: Color;
  over: boolean;
  lastMove: number | null;
  /** 直前に相手がパスしたか（UI表示用） */
  passed: Color | null;
}

export function newGame(): GameState {
  return { board: initialBoard(), turn: BLACK, over: false, lastMove: null, passed: null };
}

/** 着手してパス・終局判定まで行った次の状態を返す */
export function play(state: GameState, pos: number): GameState {
  if (state.over) throw new Error('game is over');
  const board = applyMove(state.board, pos, state.turn);
  const opp = opponent(state.turn);
  if (legalMoves(board, opp).length > 0) {
    return { board, turn: opp, over: false, lastMove: pos, passed: null };
  }
  if (legalMoves(board, state.turn).length > 0) {
    // 相手はパス、続けて同じ側が打つ
    return { board, turn: state.turn, over: false, lastMove: pos, passed: opp };
  }
  return { board, turn: state.turn, over: true, lastMove: pos, passed: null };
}

export type Winner = Color | 0;

export function winner(board: Board): Winner {
  const { black, white } = countDiscs(board);
  if (black === white) return 0;
  return black > white ? BLACK : WHITE;
}

/**
 * perft: depth 手先までの局面数（パスも1手と数える、終局局面はそこで葉）。
 * ルール実装の検証用。初期局面からの既知の値は 4, 12, 56, 244, 1396, 8200, 55092, 390216, ...
 */
export function perft(board: Board, color: Color, depth: number, passed = false): number {
  if (depth === 0) return 1;
  const moves = legalMoves(board, color);
  if (moves.length === 0) {
    if (passed) return 1; // 両者打てない＝終局
    return perft(board, opponent(color), depth - 1, true);
  }
  let total = 0;
  for (const m of moves) total += perft(applyMove(board, m, color), opponent(color), depth - 1, false);
  return total;
}

/** テストやデバッグ用：テキストから盤面を作る（X=黒, O=白, .=空。空白と改行は無視） */
export function parseBoard(text: string): Board {
  const chars = text.replace(/\s+/g, '');
  if (chars.length !== CELLS) throw new Error(`board text must have 64 cells, got ${chars.length}`);
  const b = new Int8Array(CELLS);
  for (let i = 0; i < CELLS; i++) {
    const ch = chars[i];
    b[i] = ch === 'X' ? BLACK : ch === 'O' ? WHITE : EMPTY;
  }
  return b;
}

export function formatBoard(board: Board): string {
  let s = '';
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const v = board[r * SIZE + c];
      s += v === BLACK ? 'X' : v === WHITE ? 'O' : '.';
    }
    s += '\n';
  }
  return s;
}
