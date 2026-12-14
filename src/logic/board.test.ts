import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BLACK, WHITE, applyMove, countDiscs, flipsFor, formatBoard, fromNotation, initialBoard,
  legalMoves, newGame, parseBoard, perft, play, toNotation, winner,
} from './board.ts';

const names = (ms: number[]) => ms.map(toNotation).sort();

test('初期局面の合法手は d3 c4 f5 e6', () => {
  assert.deepEqual(names(legalMoves(initialBoard(), BLACK)), ['c4', 'd3', 'e6', 'f5']);
  assert.deepEqual(names(legalMoves(initialBoard(), WHITE)), ['c5', 'd6', 'e3', 'f4']);
});

test('着手で石が返り、元の盤面は変わらない', () => {
  const b0 = initialBoard();
  const b1 = applyMove(b0, fromNotation('d3'), BLACK);
  assert.deepEqual(countDiscs(b1), { black: 4, white: 1, empty: 59 });
  assert.deepEqual(countDiscs(b0), { black: 2, white: 2, empty: 60 });
});

test('非合法手は例外', () => {
  assert.throws(() => applyMove(initialBoard(), fromNotation('a1'), BLACK));
});

test('複数方向をまとめて返す', () => {
  const b = parseBoard(`
    ........
    .XXX....
    .XOX....
    .XO.O...
    ..OO....
    ........
    ........
    ........`);
  // d4 に黒: 上(d3=X)は挟まない、左(c4=O,b4=X)、左上(c3=O,b2=X)を返す
  const flips = flipsFor(b, fromNotation('d4'), BLACK).map(toNotation).sort();
  assert.deepEqual(flips, ['c3', 'c4']);
});

test('perft（既知の値と一致）', () => {
  const expected = [1, 4, 12, 56, 244, 1396, 8200, 55092, 390216];
  for (let d = 0; d < expected.length; d++) {
    assert.equal(perft(initialBoard(), BLACK, d), expected[d], `depth ${d}`);
  }
});

test('パス: 相手が打てなければ手番は変わらない', () => {
  // 白が a1 に打つと盤上から黒が消え、両者とも打てない → 終局
  const s = {
    ...newGame(),
    board: parseBoard(`
      .XO.....
      ........
      ........
      ........
      ........
      ........
      ........
      ........`),
    turn: WHITE as typeof WHITE,
  };
  const next = play(s, fromNotation('a1'));
  assert.equal(next.over, true);
  assert.equal(winner(next.board), WHITE);
});

test('パスが発生する局面', () => {
  // 黒が a1 に打った後、白は打てないが黒は h8 に打てる
  const board = parseBoard(`
    .OXXXXXX
    XXXXXXXX
    XXXXXXXX
    XXXXXXXX
    XXXXXXXX
    XXXXXXXX
    XXXXXXX.
    XXXXXXO.`);
  const s = { ...newGame(), board, turn: BLACK as typeof BLACK };
  const next = play(s, fromNotation('a1'));
  assert.equal(next.over, false);
  assert.equal(next.turn, BLACK);
  assert.equal(next.passed, WHITE);
  assert.ok(formatBoard(next.board).endsWith('XXXXXXO.\n'));
});
