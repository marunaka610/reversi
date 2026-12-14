/**
 * エンジン同士を対戦させて勝率を出す。
 *   node scripts/arena.ts [対局数] [プリセットA] [プリセットB]
 *   例: node scripts/arena.ts 10 hard mcts
 * 先手・後手は交互に入れ替える。
 */
import { BLACK, countDiscs, newGame, play } from '../src/logic/board.ts';
import { PRESETS, think, type PresetKey } from '../src/ai/engine.ts';

const games = Number(process.argv[2] ?? 10);
const a = (process.argv[3] ?? 'hard') as PresetKey;
const b = (process.argv[4] ?? 'mcts') as PresetKey;
for (const k of [a, b]) {
  if (!(k in PRESETS)) {
    console.error(`unknown preset: ${k} (choose from ${Object.keys(PRESETS).join(', ')})`);
    process.exit(1);
  }
}

let winA = 0;
let winB = 0;
let draw = 0;
let discDiffA = 0;
for (let g = 0; g < games; g++) {
  const aIsBlack = g % 2 === 0;
  let s = newGame();
  while (!s.over) {
    const key = (s.turn === BLACK) === aIsBlack ? a : b;
    const r = think(s.board, s.turn, PRESETS[key].config);
    s = play(s, r.move as number);
  }
  const { black, white } = countDiscs(s.board);
  const diff = (black - white) * (aIsBlack ? 1 : -1);
  discDiffA += diff;
  if (diff > 0) winA++;
  else if (diff < 0) winB++;
  else draw++;
  console.log(`game ${g + 1}: ${a}(${aIsBlack ? '黒' : '白'}) ${diff > 0 ? '+' : ''}${diff}`);
}
console.log(`\n${a} ${winA}勝 / ${b} ${winB}勝 / 引き分け ${draw}  平均石差(${a}側) ${(discDiffA / games).toFixed(1)}`);
