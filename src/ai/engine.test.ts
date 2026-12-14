import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BLACK, WHITE, applyMove, countDiscs, legalMoves, newGame, opponent, play,
  type Board, type Color, type GameState,
} from '../logic/board.ts';
import { PRESETS, alphaBeta, evaluate, mcts, solveExact, think, type EngineConfig } from './engine.ts';

/** 再現性のある乱数 */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 初期局面からランダムに打って、空きマスが empties 個の局面を作る */
function randomPosition(empties: number, seed: number): GameState {
  const rand = mulberry32(seed);
  for (;;) {
    let s = newGame();
    while (!s.over && countDiscs(s.board).empty > empties) {
      const ms = legalMoves(s.board, s.turn);
      s = play(s, ms[Math.floor(rand() * ms.length)]);
    }
    if (!s.over) return s;
  }
}

/** 素朴な negamax（枝刈りなし）。α-β の結果と一致するはず */
function naive(board: Board, color: Color, depth: number, passed = false): number {
  if (depth === 0) return evaluate(board, color);
  const ms = legalMoves(board, color);
  if (ms.length === 0) {
    if (passed) {
      const { black, white } = countDiscs(board);
      const d = (black - white) * color;
      // engine と同じく空きは勝者に加算し、勝敗確定スコアにする
      const e = countDiscs(board).empty;
      const diff = d > 0 ? d + e : d < 0 ? d - e : 0;
      return diff > 0 ? 100000 + diff : diff < 0 ? -100000 + diff : 0;
    }
    return -naive(board, opponent(color), depth, true);
  }
  let best = -Infinity;
  for (const m of ms) best = Math.max(best, -naive(applyMove(board, m, color), opponent(color), depth - 1));
  return best;
}

/** 素朴な完全読み（最終石差） */
function naiveSolve(board: Board, color: Color, passed = false): number {
  const ms = legalMoves(board, color);
  if (ms.length === 0) {
    if (passed) {
      const { black, white, empty } = countDiscs(board);
      const d = (black - white) * color;
      return d > 0 ? d + empty : d < 0 ? d - empty : 0;
    }
    return -naiveSolve(board, opponent(color), true);
  }
  let best = -Infinity;
  for (const m of ms) best = Math.max(best, -naiveSolve(applyMove(board, m, color), opponent(color)));
  return best;
}

test('α-β の最善値は素朴な minimax と一致する', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const s = randomPosition(40, seed);
    for (const depth of [1, 2, 3]) {
      const r = alphaBeta(s.board, s.turn, { maxDepth: depth, timeMs: 1e9, endgameDepth: 0 });
      // depth > 空きマスでない限り、深さ depth まで読み切る
      assert.equal(r.depth, depth);
      assert.equal(r.score, naive(s.board, s.turn, depth), `seed ${seed} depth ${depth}`);
    }
  }
});

test('終盤の完全読みは総当たりと一致する', () => {
  for (let seed = 1; seed <= 5; seed++) {
    const s = randomPosition(9, seed);
    assert.equal(solveExact(s.board, s.turn), naiveSolve(s.board, s.turn), `seed ${seed}`);
    const r = alphaBeta(s.board, s.turn, { maxDepth: 4, timeMs: 1e9, endgameDepth: 12 });
    assert.equal(r.exact, true);
    assert.equal(r.score, naiveSolve(s.board, s.turn));
  }
});

/** a(黒) vs b(白) で1局打って黒から見た石差を返す */
function match(a: EngineConfig, b: EngineConfig, rand: () => number): number {
  let s = newGame();
  while (!s.over) {
    const cfg = s.turn === BLACK ? a : b;
    const r = think(s.board, s.turn, cfg, rand);
    assert.notEqual(r.move, null);
    s = play(s, r.move as number);
  }
  const { black, white } = countDiscs(s.board);
  return black - white;
}

test('α-β(ふつう) はランダムに勝ち越す', () => {
  const rand = mulberry32(42);
  const normal: EngineConfig = { kind: 'alphabeta', maxDepth: 3, timeMs: 1e9, endgameDepth: 8 };
  let wins = 0;
  for (let i = 0; i < 6; i++) {
    const asBlack = i % 2 === 0;
    const d = asBlack ? match(normal, PRESETS.random.config, rand) : -match(PRESETS.random.config, normal, rand);
    if (d > 0) wins++;
  }
  assert.ok(wins >= 5, `wins=${wins}/6`);
});

test('MCTS はランダムに勝ち越す', () => {
  const rand = mulberry32(7);
  let wins = 0;
  for (let i = 0; i < 6; i++) {
    const s0 = newGame();
    let s = s0;
    const me: Color = i % 2 === 0 ? BLACK : WHITE;
    while (!s.over) {
      let move: number;
      if (s.turn === me) {
        move = mcts(s.board, s.turn, { timeMs: 1e9, maxPlayouts: 300, random: rand }).move as number;
      } else {
        const ms = legalMoves(s.board, s.turn);
        move = ms[Math.floor(rand() * ms.length)];
      }
      s = play(s, move);
    }
    const { black, white } = countDiscs(s.board);
    if ((black - white) * me > 0) wins++;
  }
  assert.ok(wins >= 5, `wins=${wins}/6`);
});

test('打てる手がないときは null', () => {
  const s = randomPosition(9, 3);
  const empty = new Int8Array(64);
  assert.equal(alphaBeta(empty, BLACK, PRESETS.normal.config).move, null);
  assert.equal(mcts(empty, BLACK, { timeMs: 10 }).move, null);
  assert.ok(s);
});
