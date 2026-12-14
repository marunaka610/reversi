import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BLACK, WHITE, countDiscs, legalMoves, newGame, play, toNotation, winner,
  type Color, type GameState,
} from '../logic/board.ts';
import { PRESETS, type PresetKey } from '../ai/engine.ts';
import { requestThink, type ThinkHandle } from '../ai/client.ts';

type Mode = 'cpu' | 'pvp';

const colorName = (c: Color) => (c === BLACK ? '黒' : '白');
/** CPU が一瞬で打つと何が起きたか分からないので、最低これだけ待つ */
const MIN_CPU_DELAY_MS = 400;

export function App() {
  const [history, setHistory] = useState<GameState[]>(() => [newGame()]);
  const [mode, setMode] = useState<Mode>('cpu');
  const [humanColor, setHumanColor] = useState<Color>(BLACK);
  const [preset, setPreset] = useState<PresetKey>('normal');
  const [showLegal, setShowLegal] = useState(true);
  const [thinking, setThinking] = useState(false);
  const [cpuInfo, setCpuInfo] = useState<string | null>(null);
  const [hint, setHint] = useState<{ move: number; summary: string } | null>(null);
  const [hintLoading, setHintLoading] = useState(false);
  const hintHandle = useRef<ThinkHandle | null>(null);

  const state = history[history.length - 1];
  const legal = useMemo(
    () => (state.over ? [] : legalMoves(state.board, state.turn)),
    [state],
  );
  const legalSet = useMemo(() => new Set(legal), [legal]);
  const count = countDiscs(state.board);
  const isCpuTurn = mode === 'cpu' && !state.over && state.turn !== humanColor;

  // CPU の手番になったら Worker に考えさせる
  useEffect(() => {
    if (!isCpuTurn) return;
    let cancelled = false;
    setThinking(true);
    const started = performance.now();
    const handle = requestThink(state.board, state.turn, PRESETS[preset].config);
    handle.promise.then(async (r) => {
      const wait = MIN_CPU_DELAY_MS - (performance.now() - started);
      if (wait > 0) await new Promise((ok) => setTimeout(ok, wait));
      if (cancelled || r.move === null) return;
      setCpuInfo(`CPU（${colorName(state.turn)}）: ${toNotation(r.move)}　${r.summary}`);
      setHistory((h) => [...h, play(state, r.move as number)]);
      setThinking(false);
    });
    return () => {
      cancelled = true;
      handle.cancel();
      setThinking(false);
    };
  }, [isCpuTurn, state, preset]);

  const cancelHint = () => {
    hintHandle.current?.cancel();
    hintHandle.current = null;
    setHint(null);
    setHintLoading(false);
  };

  const reset = (nextMode = mode, nextHuman = humanColor) => {
    cancelHint();
    setMode(nextMode);
    setHumanColor(nextHuman);
    setHistory([newGame()]);
    setCpuInfo(null);
  };

  const onCellClick = (pos: number) => {
    if (state.over || isCpuTurn || !legalSet.has(pos)) return;
    cancelHint();
    setHistory((h) => [...h, play(state, pos)]);
  };

  const undo = () => {
    cancelHint();
    setHistory((h) => {
      if (h.length <= 1) return h;
      let next = h.slice(0, -1);
      // CPU 戦では自分の手番まで戻す
      if (mode === 'cpu') {
        while (next.length > 1 && next[next.length - 1].turn !== humanColor) next = next.slice(0, -1);
        if (next[next.length - 1].turn !== humanColor) return h;
      }
      return next;
    });
    setCpuInfo(null);
  };

  const askHint = () => {
    if (state.over || isCpuTurn || hintLoading) return;
    setHintLoading(true);
    const handle = requestThink(state.board, state.turn, PRESETS.hard.config);
    hintHandle.current = handle;
    handle.promise.then((r) => {
      if (hintHandle.current !== handle) return;
      hintHandle.current = null;
      setHintLoading(false);
      if (r.move !== null) setHint({ move: r.move, summary: r.summary });
    });
  };

  const status = (() => {
    if (state.over) {
      const w = winner(state.board);
      const result = w === 0 ? '引き分け' : `${colorName(w)}の勝ち`;
      if (mode === 'cpu' && w !== 0) {
        return `${result}（${w === humanColor ? 'あなたの勝ち！' : 'CPUの勝ち'}）`;
      }
      return result;
    }
    const who = mode === 'cpu' ? (state.turn === humanColor ? 'あなた' : 'CPU') : '';
    const pass = state.passed ? `${colorName(state.passed)}はパス。` : '';
    return `${pass}${colorName(state.turn)}の番${who ? `（${who}）` : ''}${thinking ? ' 考え中…' : ''}`;
  })();

  const record = history
    .slice(1)
    .map((s) => (s.lastMove === null ? '' : toNotation(s.lastMove)))
    .join(' ');

  return (
    <div className="app">
      <header>
        <h1>Reversi</h1>
      </header>

      <section className="settings">
        <label>
          対局
          <select value={mode} onChange={(e) => reset(e.target.value as Mode)}>
            <option value="cpu">CPUと対戦</option>
            <option value="pvp">2人で対戦</option>
          </select>
        </label>
        {mode === 'cpu' && (
          <>
            <label>
              あなた
              <select
                value={humanColor}
                onChange={(e) => reset(mode, Number(e.target.value) as Color)}
              >
                <option value={BLACK}>黒（先手）</option>
                <option value={WHITE}>白（後手）</option>
              </select>
            </label>
            <label>
              CPU
              <select value={preset} onChange={(e) => setPreset(e.target.value as PresetKey)}>
                {(Object.keys(PRESETS) as PresetKey[]).map((k) => (
                  <option key={k} value={k}>{PRESETS[k].label}</option>
                ))}
              </select>
            </label>
          </>
        )}
        <label className="check">
          <input type="checkbox" checked={showLegal} onChange={(e) => setShowLegal(e.target.checked)} />
          置ける場所を表示
        </label>
      </section>

      <div className="scores">
        <span className={`score ${state.turn === BLACK && !state.over ? 'active' : ''}`}>
          <span className="disc black" /> {count.black}
        </span>
        <span className="status">{status}</span>
        <span className={`score ${state.turn === WHITE && !state.over ? 'active' : ''}`}>
          {count.white} <span className="disc white" />
        </span>
      </div>

      <div className="board-frame">
        <div className={`board ${thinking ? 'thinking' : ''}`}>
          {Array.from(state.board, (v, i) => {
            const canPlay = !isCpuTurn && legalSet.has(i);
            return (
              <button
                key={i}
                type="button"
                className={`cell ${canPlay ? 'playable' : ''} ${hint?.move === i ? 'hint' : ''}`}
                onClick={() => onCellClick(i)}
                aria-label={toNotation(i)}
                disabled={!canPlay}
              >
                {v !== 0 && (
                  <span className={`disc ${v === BLACK ? 'black' : 'white'} ${state.lastMove === i ? 'last' : ''}`} />
                )}
                {v === 0 && canPlay && showLegal && <span className="dot" />}
              </button>
            );
          })}
        </div>
      </div>

      <div className="buttons">
        <button type="button" onClick={undo} disabled={history.length <= 1}>待った</button>
        <button type="button" onClick={askHint} disabled={state.over || isCpuTurn || hintLoading}>
          {hintLoading ? '考え中…' : 'ヒント'}
        </button>
        <button type="button" onClick={() => reset()}>最初から</button>
      </div>

      {hint && <p className="info">ヒント: {toNotation(hint.move)}　{hint.summary}</p>}
      {cpuInfo && <p className="info">{cpuInfo}</p>}
      {record && (
        <details className="record">
          <summary>棋譜（{history.length - 1}手）</summary>
          <p>{record}</p>
        </details>
      )}

      <footer>by Marunaka610</footer>
    </div>
  );
}
