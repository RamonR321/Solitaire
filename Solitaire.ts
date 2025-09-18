import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";

/**
 * Klondike Solitaire – iOS-friendly React component
 *
 * Fix for build error: defines onTouchMove and ensures tableauRefs is useRef([]).
 * Also supports Draw 1 / Draw 2 / Draw 3 and renders newest drawn card on TOP of waste.
 * Absolute-positioned tableau so index increases downward.
 */

// --------------------------- Helpers & Constants ---------------------------
const SUITS = ["♠", "♥", "♦", "♣"];
const VALUES = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const RANK = { A: 1, "2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "7": 7, "8": 8, "9": 9, "10": 10, J: 11, Q: 12, K: 13 };

let __idCounter = 0;
const makeId = () => `c_${++__idCounter}_${Math.random().toString(36).slice(2, 7)}`;
const suitIsRed = (s) => s === "♥" || s === "♦";
const suitColorClass = (s) => (suitIsRed(s) ? "text-red-600" : "text-black");
const suitColorHex = (s) => (suitIsRed(s) ? "#dc2626" : "#111827");
const sameColor = (a, b) => suitIsRed(a) === suitIsRed(b);

const canStackOnTableau = (top, movingTop) => {
  if (!movingTop) return false;
  if (!top) return movingTop.value === "K"; // only Kings on empty columns
  return !sameColor(top.suit, movingTop.suit) && RANK[top.value] === RANK[movingTop.value] + 1;
};

const canMoveToFoundation = (foundation, card) => {
  if (foundation.length === 0) return card.value === "A";
  const last = foundation[foundation.length - 1];
  return last.suit === card.suit && RANK[card.value] === RANK[last.value] + 1;
};

const generateDeck = () => {
  const deck = [];
  for (const suit of SUITS) for (const value of VALUES) deck.push({ id: makeId(), suit, value, faceUp: false });
  return deck;
};

const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const dealTableau = (deck) => {
  const tableau = [];
  let idx = 0;
  for (let col = 0; col < 7; col++) {
    const pile = [];
    for (let j = 0; j <= col; j++) {
      const card = { ...deck[idx++], faceUp: j === col };
      pile.push(card);
    }
    tableau.push(pile);
  }
  return { tableau, remaining: deck.slice(idx) };
};

const cloneState = (s) => JSON.parse(JSON.stringify(s));

// Safe localStorage helpers
const safeGet = (key, fallback) => { try { if (typeof localStorage === "undefined") return fallback; const v = localStorage.getItem(key); return v == null ? fallback : v; } catch { return fallback; } };
const safeSet = (key, value) => { try { if (typeof localStorage !== "undefined") localStorage.setItem(key, value); } catch {} };

// ------------------------------ Main Component -----------------------------
export default function KlondikeMobile() {
  // Game state
  const [state, setState] = useState(() => newGame());
  const [selected, setSelected] = useState({ type: null }); // {type:'waste'|'tableau'|'foundation', ...}
  const [seconds, setSeconds] = useState(0);
  const [won, setWon] = useState(false);

  // Settings & scoring
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [drawCount, setDrawCount] = useState(() => {
    const v = parseInt(safeGet("drawCount", "1"), 10);
    return v === 2 ? 2 : v === 3 ? 3 : 1;
  });
  const [soundOn, setSoundOn] = useState(() => safeGet("soundOn", "1") !== "0");
  const [hapticsOn, setHapticsOn] = useState(() => safeGet("hapticsOn", "1") !== "0");
  const [scoringMode, setScoringMode] = useState(() => (safeGet("scoringMode", "standard") === "vegas" ? "vegas" : "standard"));
  const [score, setScore] = useState(() => (safeGet("scoringMode", "standard") === "vegas" ? -52 : 0));
  const [vegasBank, setVegasBank] = useState(() => Number(safeGet("vegasBank", "0")) || 0);

  // Refs
  const timerRef = useRef(null);
  const undoStack = useRef([]);
  const tableauRefs = useRef([]); // FIX: properly initialized
  const foundationRefs = useRef({ "♠": null, "♥": null, "♦": null, "♣": null });

  // Drag state
  const [drag, setDrag] = useState({ active: false });

  // Sound / Haptics
  const audioRef = useRef(null);
  const ensureAudio = () => {
    if (!soundOn) return null;
    if (!audioRef.current) {
      try { const AC = window.AudioContext || window.webkitAudioContext; audioRef.current = new AC(); } catch {}
    }
    return audioRef.current;
  };
  const beep = (freq = 440, dur = 0.06) => {
    const ctx = ensureAudio(); if (!ctx) return;
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = "sine"; o.frequency.value = freq; g.gain.value = 0.05;
    o.connect(g).connect(ctx.destination);
    const t = ctx.currentTime; o.start(t); o.stop(t + dur);
  };
  const haptic = (ms = 10) => { if (hapticsOn) try { navigator.vibrate?.(ms); } catch {} };

  // Effects: timer, win, persistence
  useEffect(() => { if (timerRef.current == null) timerRef.current = window.setInterval(() => setSeconds((s) => s + 1), 1000); return () => { if (timerRef.current != null) window.clearInterval(timerRef.current); }; }, []);
  useEffect(() => { const total = Object.values(state.foundations).reduce((sum, f) => sum + f.length, 0); if (total === 52 && !won) { setWon(true); if (scoringMode === "vegas") setVegasBank((b) => b + score); } }, [state, won, score, scoringMode]);
  useEffect(() => { safeSet("drawCount", String(drawCount)); }, [drawCount]);
  useEffect(() => { safeSet("soundOn", soundOn ? "1" : "0"); }, [soundOn]);
  useEffect(() => { safeSet("hapticsOn", hapticsOn ? "1" : "0"); }, [hapticsOn]);
  useEffect(() => { safeSet("scoringMode", scoringMode); }, [scoringMode]);
  useEffect(() => { safeSet("vegasBank", String(vegasBank)); }, [vegasBank]);

  // ------------------------------ Game Logic --------------------------------
  function newGame() {
    const deck = shuffle(generateDeck());
    const { tableau, remaining } = dealTableau(deck);
    const foundations = { "♠": [], "♥": [], "♦": [], "♣": [] };
    return { tableau, stock: remaining, waste: [], foundations, moves: 0 };
  }
  const applyScore = (delta) => setScore((s) => s + delta);
  const pushUndo = () => undoStack.current.push(cloneState(state));

  const resetGame = () => {
    setSelected({ type: null }); setWon(false); setSeconds(0);
    setState(newGame()); undoStack.current = [];
    setScore(scoringMode === "vegas" ? -52 : 0); beep(660, 0.08);
  };
  const newDeal = () => { if (scoringMode === "vegas") setVegasBank((b) => b + score); resetGame(); };
  const undo = () => { const prev = undoStack.current.pop(); if (!prev) return; setState(prev); setSelected({ type: null }); beep(220, 0.05); };

  const draw = () => {
    if (state.stock.length === 0) {
      if (state.waste.length === 0) return; // nothing to recycle
      pushUndo();
      const recycled = state.waste.map((c) => ({ ...c, faceUp: false })).reverse();
      setState({ ...state, stock: recycled, waste: [], moves: state.moves + 1 });
      if (scoringMode === "standard") applyScore(-20);
      beep(330, 0.05);
      return;
    }
    pushUndo();
    const n = Math.min(drawCount, state.stock.length);
    const take = state.stock.slice(0, n).map((c) => ({ ...c, faceUp: true }));
    // Newest card should be on TOP of waste: put last-drawn at index 0
    const newWaste = take.reverse().concat(state.waste);
    const newStock = state.stock.slice(n);
    setState({ ...state, stock: newStock, waste: newWaste, moves: state.moves + 1 });
    beep(520, 0.04);
  };

  const autoToFoundation = () => {
    let changed = false; let curr = cloneState(state);
    const tryMoveCard = (card, from, after) => {
      const f = curr.foundations[card.suit];
      if (canMoveToFoundation(f, card)) {
        from(); curr.foundations[card.suit] = [...f, card]; after(); changed = true;
        if (scoringMode === "standard" || scoringMode === "vegas") applyScore(5);
        beep(800, 0.05); haptic(8);
      }
    };
    const attempt = () => {
      const w = curr.waste[0]; if (w) tryMoveCard(w, () => { curr.waste = curr.waste.slice(1); }, () => {});
      for (let i = 0; i < curr.tableau.length; i++) {
        const pile = curr.tableau[i]; if (pile.length === 0) continue;
        const top = pile[pile.length - 1]; if (!top.faceUp) continue;
        tryMoveCard(top, () => { curr.tableau[i] = pile.slice(0, -1); }, () => {
          const np = curr.tableau[i]; if (np.length > 0 && !np[np.length - 1].faceUp) { np[np.length - 1].faceUp = true; if (scoringMode === "standard") applyScore(5); }
        });
      }
    };
    pushUndo(); do { changed = false; attempt(); } while (changed);
    setState({ ...curr, moves: state.moves + 1 }); setSelected({ type: null });
  };

  const selectWaste = () => setSelected({ type: "waste" });
  const selectFoundation = (suit) => setSelected({ type: "foundation", suit });
  const selectStack = (col, index) => setSelected({ type: "tableau", col, index });

  const moveSelectedToTableau = (targetCol) => {
    if (selected.type === "waste") {
      const moving = state.waste[0]; if (!moving) return false;
      const targetTop = state.tableau[targetCol][state.tableau[targetCol].length - 1];
      if (!canStackOnTableau(targetTop, moving)) { beep(160, 0.04); return false; }
      pushUndo();
      const newTab = state.tableau.map((p, i) => (i === targetCol ? [...p, moving] : p));
      const newWaste = state.waste.slice(1);
      setState({ ...state, tableau: newTab, waste: newWaste, moves: state.moves + 1 });
      beep(600, 0.04); haptic(8); setSelected({ type: null }); return true;
    }
    if (selected.type === "tableau") {
      const { col, index } = selected; const fromPile = state.tableau[col];
      const movingStack = fromPile.slice(index);
      if (movingStack.length === 0 || !movingStack[0].faceUp) { beep(160, 0.04); return false; }
      const targetTop = state.tableau[targetCol][state.tableau[targetCol].length - 1];
      if (!canStackOnTableau(targetTop, movingStack[0])) { beep(160, 0.04); return false; }
      pushUndo();
      const newTab = state.tableau.map((p, i) => {
        if (i === col) return p.slice(0, index);
        if (i === targetCol) return [...p, ...movingStack];
        return p;
      });
      const srcPile = newTab[col];
      if (srcPile.length > 0 && !srcPile[srcPile.length - 1].faceUp) { srcPile[srcPile.length - 1].faceUp = true; if (scoringMode === "standard") applyScore(5); }
      setState({ ...state, tableau: newTab, moves: state.moves + 1 });
      beep(600, 0.04); haptic(8); setSelected({ type: null }); return true;
    }
    return false;
  };

  const moveSelectedToFoundation = (suit) => {
    const f = state.foundations[suit];
    if (selected.type === "waste") {
      const card = state.waste[0];
      if (!card || card.suit !== suit || !canMoveToFoundation(f, card)) { beep(160, 0.04); return false; }
      pushUndo(); const nw = state.waste.slice(1);
      const nf = { ...state.foundations, [suit]: [...f, card] };
      setState({ ...state, waste: nw, foundations: nf, moves: state.moves + 1 });
      if (scoringMode === "standard" || scoringMode === "vegas") applyScore(5);
      beep(800, 0.05); haptic(8); setSelected({ type: null }); return true;
    }
    if (selected.type === "tableau") {
      const { col, index } = selected; const fromPile = state.tableau[col];
      const top = fromPile[fromPile.length - 1];
      if (index !== fromPile.length - 1) { beep(160, 0.04); return false; }
      if (!top || top.suit !== suit || !canMoveToFoundation(f, top)) { beep(160, 0.04); return false; }
      pushUndo(); const newPile = fromPile.slice(0, -1);
      const newTab = state.tableau.map((p, i) => (i === col ? newPile : p));
      if (newPile.length > 0 && !newPile[newPile.length - 1].faceUp) { newPile[newPile.length - 1].faceUp = true; if (scoringMode === "standard") applyScore(5); }
      const nf = { ...state.foundations, [suit]: [...f, top] };
      setState({ ...state, tableau: newTab, foundations: nf, moves: state.moves + 1 });
      if (scoringMode === "standard" || scoringMode === "vegas") applyScore(5);
      beep(800, 0.05); haptic(8); setSelected({ type: null }); return true;
    }
    return false;
  };

  // Tap handlers & double-tap detector
  const tapTimeout = useRef(null);
  const quickTap = (onDouble) => {
    if (tapTimeout.current) { window.clearTimeout(tapTimeout.current); tapTimeout.current = null; onDouble(); }
    else { tapTimeout.current = window.setTimeout(() => { if (tapTimeout.current) window.clearTimeout(tapTimeout.current); tapTimeout.current = null; }, 300); }
  };

  const onWasteTap = () => { if (state.waste.length === 0) return; quickTap(() => moveSelectedToFoundation(state.waste[0].suit)); setSelected((sel) => (sel.type === "waste" ? { type: null } : { type: "waste" })); };
  const onTableauTap = (col, idx) => {
    const card = state.tableau[col][idx]; if (!card) return;
    if (!card.faceUp) { if (idx === state.tableau[col].length - 1) { pushUndo(); const newTab = state.tableau.map((p, i) => (i === col ? [...p.slice(0, -1), { ...card, faceUp: true }] : p)); setState({ ...state, tableau: newTab, moves: state.moves + 1 }); if (scoringMode === "standard") applyScore(5); beep(700, 0.04);} return; }
    if (selected.type === "tableau" || selected.type === "waste") { if (!moveSelectedToTableau(col)) selectStack(col, idx); } else { selectStack(col, idx); }
  };
  const onEmptyColTap = (col) => { if (!selected || selected.type === null) return; moveSelectedToTableau(col); };
  const onFoundationTap = (suit) => { if (selected.type === null) { selectFoundation(suit); return; } if (!moveSelectedToFoundation(suit)) selectFoundation(suit); };

  // Drag handlers (touch)
  const startDragFromWaste = (e) => { const card = state.waste[0]; if (!card) return; const t = e.touches[0]; setDrag({ active: true, from: { kind: "waste" }, cards: [card], x: t.clientX, y: t.clientY }); };
  const startDragFromTableau = (col, idx) => (e) => { const pile = state.tableau[col]; const top = pile[idx]; if (!top || !top.faceUp) return; const t = e.touches[0]; setDrag({ active: true, from: { kind: "tableau", col, index: idx }, cards: pile.slice(idx), x: t.clientX, y: t.clientY }); };
  const onTouchMove = (e) => { if (!drag.active) return; const t = e.touches[0]; setDrag((d) => (d.active ? { ...d, x: t.clientX, y: t.clientY } : d)); };
  const endDrag = () => {
    if (!drag.active) return; const { x, y } = drag;
    // Foundations first
    for (const suit of SUITS) { const el = foundationRefs.current[suit]; if (el) { const r = el.getBoundingClientRect(); if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) { if (drag.from.kind === "waste") moveSelectedToFoundation(drag.cards[0].suit); else { setSelected({ type: "tableau", col: drag.from.col, index: drag.from.index }); moveSelectedToFoundation(drag.cards[0].suit); } setDrag({ active: false }); return; } } }
    // Then tableau
    let dropped = false; tableauRefs.current.forEach((el, col) => { if (dropped || !el) return; const r = el.getBoundingClientRect(); if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) { if (drag.from.kind === "waste") { setSelected({ type: "waste" }); dropped = moveSelectedToTableau(col); } else { setSelected({ type: "tableau", col: drag.from.col, index: drag.from.index }); dropped = moveSelectedToTableau(col); } } }); if (!dropped) beep(160, 0.04);
    setDrag({ active: false });
  };

  // ------------------------------- Derived UI -------------------------------
  const timeFmt = useMemo(() => { const m = String(Math.floor(seconds / 60)).padStart(2, "0"); const s = String(seconds % 60).padStart(2, "0"); return `${m}:${s}`; }, [seconds]);
  const confetti = useMemo(() => new Array(80).fill(0).map((_, i) => ({ id: i, delay: Math.random() * 0.8, x: Math.random() * 90 + 5, rot: Math.random() * 360, size: Math.random() * 8 + 6, dur: Math.random() * 1 + 1.2 })), []);

  const CardFace = ({ card }) => (
    <div className="w-full h-full relative">
      <div className="absolute top-1 left-1 text-xs font-bold" style={{ color: suitColorHex(card.suit) }}>
        <div>{card.value}</div><div>{card.suit}</div>
      </div>
      <div className="absolute bottom-1 right-1 rotate-180 text-xs font-bold" style={{ color: suitColorHex(card.suit) }}>
        <div>{card.value}</div><div>{card.suit}</div>
      </div>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="text-3xl" style={{ color: suitColorHex(card.suit) }}>{card.suit}</span>
      </div>
    </div>
  );
  const CardBack = () => (
    <div className="w-full h-full relative rounded-xl overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-br from-blue-600 to-indigo-700" />
      <div className="absolute inset-2 rounded-lg border-2 border-white/60" />
      <div className="absolute inset-0 grid grid-cols-3 opacity-30">{Array.from({ length: 9 }).map((_, i) => (<div key={i} className="border border-white/20" />))}</div>
      <div className="absolute inset-0 flex items-center justify-center text-white/80 text-2xl">★</div>
    </div>
  );

  // --------------------------------- Render ---------------------------------
  return (
    <div className="p-3 min-h-screen bg-green-700 text-white select-none" onTouchMove={onTouchMove} onTouchEnd={endDrag}>
      <header className="flex items-center justify-between mb-3">
        <h1 className="text-2xl font-bold">Klondike</h1>
        <div className="flex items-center gap-2 text-sm">
          <span className="px-2 py-1 rounded bg-green-800">⏱ {timeFmt}</span>
          <span className="px-2 py-1 rounded bg-green-800">🧮 {state.moves}</span>
          <span className="px-2 py-1 rounded bg-green-800">⭐ {score}</span>
          {scoringMode === "vegas" && (<span className="px-2 py-1 rounded bg-green-800">🏦 {vegasBank}</span>)}
          <Button onClick={undo} className="bg-gray-900 hover:bg-gray-800">Undo</Button>
          <Button onClick={newDeal} className="bg-gray-900 hover:bg-gray-800">New</Button>
          <Button onClick={() => setSettingsOpen(true)} className="bg-gray-900 hover:bg-gray-800">⚙︎</Button>
        </div>
      </header>

      {/* Stock / Waste / Auto */}
      <div className="grid grid-cols-3 gap-3 mb-4">
        <div className="flex items-center gap-2">
          <Button onClick={draw} className="bg-gray-900 w-20 h-28 rounded-xl shadow-inner">{state.stock.length ? (drawCount === 1 ? "Draw" : `Draw ${drawCount}`) : "Recycle"}</Button>
        </div>
        <div className="flex items-center justify-center">
          <div className="relative w-20 h-28" onClick={onWasteTap} onTouchStart={startDragFromWaste}>
            {state.waste.slice(0, 3).map((c, i) => (
              <motion.div key={c.id} className={`absolute inset-0 rounded-xl bg-white shadow-md flex items-center justify-center text-lg font-semibold ${suitColorClass(c.suit)} ${i === 0 && selected.type === "waste" ? "ring-4 ring-yellow-400" : ""}`} style={{ transform: `translateX(${i * 10}px)`, zIndex: 100 - i }} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: i * 10 }}>
                <CardFace card={c} />
              </motion.div>
            ))}
            {state.waste.length === 0 && (<div className="w-full h-full rounded-xl overflow-hidden"><CardBack /></div>)}
          </div>
        </div>
        <div className="flex items-center justify-end">
          <Button onClick={autoToFoundation} className="bg-amber-500 text-black w-24 h-10 rounded-xl shadow">Auto ↗︎</Button>
        </div>
      </div>

      {/* Foundations */}
      <div className="flex gap-3 mb-4">
        {SUITS.map((suit) => (
          <div key={suit} className="w-20 h-28" onClick={() => onFoundationTap(suit)}>
            <div ref={(el) => (foundationRefs.current[suit] = el)} className={`w-full h-full rounded-xl bg-gray-100 flex items-center justify-center shadow-inner text-xl font-semibold ${suitColorClass(suit)} ${selected.type === "foundation" && selected.suit === suit ? "ring-4 ring-yellow-400" : ""}`}>
              {state.foundations[suit].length ? `${state.foundations[suit][state.foundations[suit].length - 1].value}${suit}` : suit}
            </div>
          </div>
        ))}
      </div>

      {/* Tableau - absolute positioned stack with downward indexing */}
      <div className="grid grid-cols-7 gap-2 sm:gap-3">
        {state.tableau.map((pile, col) => {
          const cardHeight = 112; // h-28
          const overlap = 24;     // px between cards
          const stackHeight = pile.length > 0 ? cardHeight + (pile.length - 1) * overlap : cardHeight;
          return (
            <div key={col} className="relative" ref={(el) => (tableauRefs.current[col] = el)}>
              <div className="w-20 h-28 rounded-xl bg-green-900/40 border-2 border-white/20 mb-2" onClick={() => onEmptyColTap(col)} />
              <div className="relative w-20 mx-auto" style={{ height: stackHeight }}>
                {pile.map((card, idx) => (
                  <motion.div
                    key={card.id}
                    onClick={() => onTableauTap(col, idx)}
                    onTouchStart={startDragFromTableau(col, idx)}
                    className={`absolute left-0 w-20 h-28 rounded-xl shadow-md ${card.faceUp ? "bg-white" : "bg-gray-500"} ${selected.type === "tableau" && selected.col === col && selected.index === idx ? "ring-4 ring-yellow-400" : ""}`}
                    style={{ top: idx * overlap, zIndex: idx + 1 }}
                    initial={{ y: -8, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                  >
                    {card.faceUp ? <CardFace card={card} /> : <CardBack />}
                  </motion.div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Drag ghost */}
      {drag.active && (
        <div className="pointer-events-none fixed z-50" style={{ left: drag.x - 40, top: drag.y - 56 }}>
          {drag.cards.map((c, i) => (
            <div key={c.id} className={`w-20 h-28 rounded-xl shadow-lg -mt-20 first:mt-0 bg-white flex items-center justify-center text-lg font-semibold ${suitColorClass(c.suit)}`} style={{ transform: `translateY(${i * 24}px)` }}>
              <CardFace card={c} />
            </div>
          ))}
        </div>
      )}

      {/* Win overlay + confetti */}
      {won && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center">
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            {confetti.map((p) => (
              <motion.div key={p.id} className="absolute rounded-sm" style={{ width: p.size, height: p.size * 0.6, left: `${p.x}vw`, top: "-20px", backgroundColor: `hsl(${(p.id * 47) % 360} 80% 60%)`, rotate: p.rot }} initial={{ y: -40, opacity: 1 }} animate={{ y: "100vh", rotate: p.rot + 360 }} transition={{ duration: p.dur, delay: p.delay, repeat: 0, ease: "easeIn" }} />
            ))}
          </div>
          <div className="bg-white text-black rounded-2xl p-6 w-[90%] max-w-sm text-center space-y-3 relative z-10">
            <h2 className="text-2xl font-bold">You Win! 🎉</h2>
            <p>Time: {timeFmt} · Moves: {state.moves} · Score: {score}{scoringMode === "vegas" ? ` · Bank: ${vegasBank}` : ""}</p>
            <div className="flex flex-wrap gap-2 justify-center">
              <Button onClick={resetGame} className="bg-green-700">Replay</Button>
              <Button onClick={newDeal} className="bg-amber-600 text-black">Cash In & New</Button>
              <Button onClick={() => setWon(false)} className="bg-gray-800 text-white">Keep Playing</Button>
            </div>
          </div>
        </div>
      )}

      {/* Settings */}
      {settingsOpen && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center" onClick={() => setSettingsOpen(false)}>
          <div className="bg-white text-black rounded-2xl p-4 w-[90%] max-w-sm space-y-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-xl font-semibold">Settings</h3>
            <div className="flex items-center justify-between">
              <span>Draw</span>
              <div className="flex gap-2">
                <Button className={drawCount === 1 ? 'bg-green-700 text-white' : 'bg-gray-200 text-black'} onClick={() => setDrawCount(1)}>1</Button>
                <Button className={drawCount === 2 ? 'bg-green-700 text-white' : 'bg-gray-200 text-black'} onClick={() => setDrawCount(2)}>2</Button>
                <Button className={drawCount === 3 ? 'bg-green-700 text-white' : 'bg-gray-200 text-black'} onClick={() => setDrawCount(3)}>3</Button>
              </div>
            </div>
            <div className="flex items-center justify-between"><span>Sound</span><Button className={soundOn ? "bg-green-700 text-white" : "bg-gray-200 text-black"} onClick={() => setSoundOn((v) => !v)}>{soundOn ? "On" : "Off"}</Button></div>
            <div className="flex items-center justify-between"><span>Haptics</span><Button className={hapticsOn ? "bg-green-700 text-white" : "bg-gray-200 text-black"} onClick={() => setHapticsOn((v) => !v)}>{hapticsOn ? "On" : "Off"}</Button></div>
            <div className="flex items-center justify-between"><span>Scoring</span><div className="flex gap-2"><Button className={scoringMode === "standard" ? "bg-green-700 text-white" : "bg-gray-200 text-black"} onClick={() => { setScoringMode("standard"); setScore(0); }}>Standard</Button><Button className={scoringMode === "vegas" ? "bg-green-700 text-white" : "bg-gray-200 text-black"} onClick={() => { setScoringMode("vegas"); setScore(-52); }}>Vegas</Button></div></div>
            {scoringMode === "vegas" && (<div className="flex items-center justify-between"><span>Vegas Bank</span><div className="flex gap-2 items-center"><span className="px-2 py-1 rounded bg-green-100 text-green-800">{vegasBank}</span><Button className="bg-gray-200 text-black" onClick={() => setVegasBank(0)}>Reset Bank</Button></div></div>)}
            <div className="flex justify-end gap-2"><Button className="bg-gray-800 text-white" onClick={() => setSettingsOpen(false)}>Close</Button></div>
          </div>
        </div>
      )}

      <div className="mt-4 text-center text-sm text-white/90">
        <p>Tap to select/drop or long-press & drag. Double-tap a top card to send to foundation. Kings fill empty columns. ⚙︎ opens Draw-1/2/3, Sound, Haptics, Scoring, Bank.</p>
      </div>
    </div>
  );
}

// ------------------------------- Dev Tests ---------------------------------
// Sanity tests for core helpers and draw ordering.
(function runDevTests(){
  try {
    // generateDeck length & uniqueness
    const d = generateDeck();
    console.assert(d.length === 52, "Deck should have 52 cards");
    const ids = new Set(d.map((c) => c.id));
    console.assert(ids.size === 52, "Card IDs should be unique");

    // shuffle keeps size
    const s = shuffle(d);
    console.assert(s.length === 52, "Shuffled deck should keep size");

    // rules
    console.assert(canStackOnTableau(undefined, { suit: "♠", value: "K" }), "Empty col accepts King");
    console.assert(canStackOnTableau({ suit: "♥", value: "7" }, { suit: "♣", value: "6" }), "Alternating color descending works");
    console.assert(!canStackOnTableau({ suit: "♥", value: "7" }, { suit: "♦", value: "6" }), "Same color should fail");

    console.assert(canMoveToFoundation([], { suit: "♠", value: "A" }), "Foundation starts with Ace");
    console.assert(canMoveToFoundation([{ suit: "♠", value: "A" }], { suit: "♠", value: "2" }), "Foundation increments by suit");

    // draw ordering tests (newest on top for Draw 1 and Draw 2)
    const stock = [{v:1},{v:2},{v:3},{v:4}];
    const waste = [{v:"old"}];
    const simulate = (stk, n, w) => stk.slice(0,n).reverse().concat(w);
    const w1 = simulate(stock, 1, waste); console.assert(w1[0].v === 1, "Draw1: newest should be first");
    const w2 = simulate(stock, 2, waste); console.assert(w2[0].v === 2 && w2[1].v === 1, "Draw2: newest two should be [2,1]");
  } catch (e) { /* ignore in prod */ }
})();
