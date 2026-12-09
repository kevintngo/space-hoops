const FONTS = 'assets/show/fonts/';

export const CSS =  `
@font-face { font-family: 'Inter Tight'; src: url(${FONTS}inter-tight.woff2) format('woff2'); font-weight: 100 900; font-display: block; }
@font-face { font-family: 'Public Sans'; src: url(${FONTS}public-sans.woff2) format('woff2'); font-weight: 100 900; font-display: block; }
@font-face { font-family: 'Geist Mono'; src: url(${FONTS}geist-mono.woff2) format('woff2'); font-weight: 100 900; font-display: block; }

#show {
  --bg: #0d0c10; --surface: #17161b; --surface-strong: #24232a; --stage: #141318;
  --ink: #f7f5fa; --dim: #c8c6ce; --mute: #a9a7b0; --line: #2a2930; --line-strong: #7d7b84;
  --accent: #c0b1ff; --accent-soft: #221a3a; --on-accent: #0d0c10;
  --cyan: #99edff; --red: #ec0648; --amber: #f2b45a;
  --u: min(calc(100vh / 1080), calc(100vw / 1500));
  --panel: rgba(23, 22, 27, 0.97);
  --dots-x: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='3'%3E%3Ccircle cx='1.5' cy='1.5' r='1.5'/%3E%3C/svg%3E");
  position: fixed; inset: 0; z-index: 40; overflow: hidden; color: var(--ink);
  font-family: 'Public Sans', system-ui, sans-serif; -webkit-font-smoothing: antialiased; text-rendering: geometricPrecision;
  cursor: default; user-select: none; -webkit-user-select: none; touch-action: none;
}
#show :not(svg, rect, line, path, circle, g) { all: revert; box-sizing: border-box; margin: 0; padding: 0; }
#show.grab { cursor: grab; }
#show.grabbing { cursor: grabbing; }
#show button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; }
#show button:focus-visible { outline: calc(3 * var(--u)) solid var(--cyan); outline-offset: calc(3 * var(--u)); }
#show .abs { position: absolute; }
#show .veil { position: absolute; inset: 0; background: #000; opacity: 0; pointer-events: none; }
#show .lines { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; }

#show .brand { position: absolute; left: calc(40 * var(--u)); top: calc(34 * var(--u)); display: flex; align-items: center; gap: calc(14 * var(--u));
  font-size: calc(22 * var(--u)); font-weight: 600; color: var(--dim); line-height: 1; padding: calc(10 * var(--u)) calc(16 * var(--u)) calc(10 * var(--u)) calc(12 * var(--u));
  background: var(--panel); border-radius: calc(2 * var(--u)); }
#show .brand svg { width: calc(26 * var(--u)); height: calc(26 * var(--u)); color: var(--ink); }
#show .brand b { color: var(--ink); font-weight: 700; }

#show .close { position: absolute; right: calc(40 * var(--u)); top: calc(30 * var(--u)); display: flex; align-items: center; gap: calc(12 * var(--u));
  height: calc(52 * var(--u)); padding: 0 calc(14 * var(--u)) 0 calc(18 * var(--u)); border-radius: calc(2 * var(--u)); background: var(--panel);
  font-size: calc(22 * var(--u)); font-weight: 600; color: var(--ink); box-shadow: inset 0 0 0 calc(2 * var(--u)) var(--line-strong); }
#show .close:hover { background: var(--surface-strong); box-shadow: inset 0 0 0 calc(2 * var(--u)) var(--ink); }
#show .key { display: inline-flex; align-items: center; justify-content: center; min-width: calc(34 * var(--u)); height: calc(30 * var(--u)); padding: 0 calc(7 * var(--u));
  border-radius: calc(2 * var(--u)); background: var(--surface-strong); color: var(--dim); font-family: 'Geist Mono', monospace; font-size: calc(17 * var(--u)); font-weight: 500; }

#show .cap { position: absolute; background: var(--panel); border-radius: calc(4 * var(--u)); overflow: hidden; }
#show .cap.words { left: calc(64 * var(--u)); bottom: calc(196 * var(--u)); width: calc(760 * var(--u));
  padding: calc(34 * var(--u)) calc(44 * var(--u)) calc(38 * var(--u)) calc(42 * var(--u)); }
#show .cap.panel { padding: calc(26 * var(--u)) calc(30 * var(--u)) calc(28 * var(--u)); }
#show .cap.panel .kicker { font-size: calc(21 * var(--u)); }
#show .cap.panel .title { font-size: calc(50 * var(--u)); letter-spacing: -0.03em; line-height: 1.06; margin-top: calc(8 * var(--u)); }
#show .cap.panel .body { font-size: calc(25 * var(--u)); line-height: 1.42; margin-top: calc(16 * var(--u)); }
#show .cap.panel .chips { gap: calc(10 * var(--u)); margin-top: calc(20 * var(--u)); }
#show .cap.panel .chip { min-height: calc(44 * var(--u)); font-size: calc(21 * var(--u)); padding: calc(5 * var(--u)) calc(14 * var(--u)) calc(6 * var(--u)); }
#show .cap.panel .chips .lead { font-size: calc(19 * var(--u)); }
#show .cap.panel .slider { margin-top: calc(20 * var(--u)); font-size: calc(19 * var(--u)); }
#show .kicker { font-weight: 600; font-size: calc(26 * var(--u)); line-height: 1.3; color: var(--accent); }
#show .title { font-family: 'Inter Tight', sans-serif; font-weight: 500; font-size: calc(70 * var(--u)); letter-spacing: -0.035em; line-height: 1.03; margin-top: calc(12 * var(--u)); color: var(--ink); }
#show .title.xl { font-size: calc(92 * var(--u)); letter-spacing: -0.045em; line-height: 0.98; }
#show .mark { padding: 0 0.12em; background: var(--cyan); color: #0b0b0d; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
#show .body { font-size: calc(30 * var(--u)); line-height: 1.42; color: var(--dim); margin-top: calc(22 * var(--u)); }
#show .body b { color: var(--ink); font-weight: 650; }
#show .num { font-variant-numeric: tabular-nums; }
#show .logo { margin-top: calc(34 * var(--u)); height: calc(72 * var(--u)); color: var(--ink); }
#show .logo svg { display: block; height: 100%; width: auto; }
#show .logo + .chips { margin-top: calc(40 * var(--u)); }

#show .dframe { position: absolute; left: 0; top: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; color: var(--line-strong); }
#show .dframe rect { x: 1.5px; y: 1.5px; width: calc(100% - 3px); height: calc(100% - 3px); rx: 4px; fill: none; stroke: currentColor; stroke-width: 3; stroke-linecap: round; stroke-dasharray: 0.01 10; }
#show .rule { height: 3px; background-color: var(--line-strong); -webkit-mask: var(--dots-x) repeat-x left center; mask: var(--dots-x) repeat-x left center; }

#show .chips { display: flex; flex-wrap: wrap; gap: calc(12 * var(--u)); margin-top: calc(28 * var(--u)); }
#show .chip { display: inline-flex; align-items: center; gap: calc(12 * var(--u)); white-space: nowrap; min-height: calc(50 * var(--u));
  padding: calc(6 * var(--u)) calc(18 * var(--u)) calc(7 * var(--u)); border: calc(2 * var(--u)) solid var(--line-strong); border-radius: calc(2 * var(--u));
  font-weight: 550; font-size: calc(24 * var(--u)); line-height: 1.3; color: var(--ink); background: rgba(13, 12, 16, 0.92); }
#show .chip.model::before { content: ''; width: calc(12 * var(--u)); height: calc(12 * var(--u)); flex: none; background: var(--red); }
#show .chip.dashed { border-style: dashed; }
#show .chip b { color: var(--accent); font-weight: 700; }
#show .chip .n { color: var(--dim); font-weight: 500; font-variant-numeric: tabular-nums; }
#show button.chip { cursor: pointer; transition: background-color 0.12s, border-color 0.12s, color 0.12s; }
#show button.chip:hover { border-color: var(--ink); background: var(--surface-strong); }
#show button.chip.on { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
#show button.chip.on .n { color: var(--on-accent); }
#show button.chip .dot { width: calc(12 * var(--u)); height: calc(12 * var(--u)); border: calc(2 * var(--u)) solid currentColor; border-radius: 1px; flex: none; }
#show button.chip.on .dot { background: currentColor; }
#show button.chip.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); font-weight: 700; padding-left: calc(26 * var(--u)); padding-right: calc(26 * var(--u)); }
#show button.chip.primary:hover { background: #d4c9ff; }
#show .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: calc(22 * var(--u)) calc(28 * var(--u)); margin-top: calc(30 * var(--u)); }
#show .stat b { display: block; font-family: 'Inter Tight', sans-serif; font-weight: 500; font-size: calc(54 * var(--u)); letter-spacing: -0.03em; line-height: 1; color: var(--ink); font-variant-numeric: tabular-nums; }
#show .stat span { display: block; margin-top: calc(6 * var(--u)); font-size: calc(21 * var(--u)); line-height: 1.3; color: var(--mute); }
#show .ledger { display: grid; grid-template-columns: 1fr 1fr; gap: calc(6 * var(--u)) calc(36 * var(--u)); margin-top: calc(26 * var(--u)); }
#show .ledger .row { display: flex; align-items: center; gap: calc(12 * var(--u)); font-size: calc(23 * var(--u)); color: var(--dim); padding: calc(6 * var(--u)) 0; border-bottom: calc(1 * var(--u)) solid var(--line); }
#show .ledger .row .m { flex: 1; display: flex; align-items: center; gap: calc(12 * var(--u)); }
#show .ledger .row .m::before { content: ''; width: calc(12 * var(--u)); height: calc(12 * var(--u)); background: var(--red); flex: none; }
#show .ledger .row b { color: var(--ink); font-weight: 650; font-variant-numeric: tabular-nums; }
#show .chips .group { width: 100%; font-size: calc(17 * var(--u)); font-weight: 650; letter-spacing: 0.04em; text-transform: uppercase; color: var(--mute); margin: calc(8 * var(--u)) 0 calc(-4 * var(--u)); }
#show .chips .lead { width: 100%; font-size: calc(22 * var(--u)); color: var(--mute); margin-bottom: calc(-2 * var(--u)); }

#show .wipe { position: absolute; cursor: ew-resize; outline: calc(2 * var(--u)) solid var(--line-strong); box-shadow: 0 0 0 100vmax rgba(9, 9, 12, 0.72); }
#show .wipe:focus-visible { outline-color: var(--cyan); }
#show .wipe .pic { position: absolute; inset: 0; background-size: 100% 100%; }
#show .wipe .bar { position: absolute; top: 0; bottom: 0; width: 0; }
#show .wipe .bar::before { content: ''; position: absolute; top: 0; bottom: 0; left: calc(-1.5 * var(--u)); width: calc(3 * var(--u)); background: var(--ink); }
#show .wipe .bar i { position: absolute; top: 50%; left: calc(-22 * var(--u)); width: calc(44 * var(--u)); height: calc(44 * var(--u)); margin-top: calc(-22 * var(--u));
  border-radius: 50%; background: var(--ink); box-shadow: 0 0 0 calc(3 * var(--u)) rgba(0, 0, 0, 0.35); }
#show .wipe .bar i::before { content: '‹ ›'; position: absolute; inset: 0; display: grid; place-items: center; color: #0b0b0d; font-weight: 700; font-size: calc(24 * var(--u)); letter-spacing: 0.1em; }
#show .wipe .side { position: absolute; top: calc(14 * var(--u)); padding: calc(6 * var(--u)) calc(12 * var(--u)); background: #0b0b0d; color: #fff; font-weight: 650; font-size: calc(21 * var(--u)); border-radius: calc(2 * var(--u)); pointer-events: none; }
#show .wipe .side.l { left: calc(14 * var(--u)); display: flex; align-items: center; gap: calc(10 * var(--u)); }
#show .wipe .side.l::before { content: ''; width: calc(11 * var(--u)); height: calc(11 * var(--u)); background: var(--red); flex: none; } #show .wipe .side.r { right: calc(14 * var(--u)); }
#show .tag { position: absolute; left: 0; top: 0; display: inline-flex; flex-direction: column; gap: calc(4 * var(--u)); white-space: nowrap;
  padding: calc(9 * var(--u)) calc(16 * var(--u)) calc(10 * var(--u)); border-radius: calc(2 * var(--u)); background: #0b0b0d; pointer-events: none; }
#show .tag .t { display: flex; align-items: center; gap: calc(12 * var(--u)); font-weight: 650; font-size: calc(25 * var(--u)); line-height: 1.25; color: #fff; }
#show .tag.model .t::before { content: ''; width: calc(12 * var(--u)); height: calc(12 * var(--u)); flex: none; background: var(--red); }
#show .tag .s { font-size: calc(22 * var(--u)); line-height: 1.3; color: var(--dim); }
#show .tag .s b { color: var(--cyan); font-weight: 600; font-variant-numeric: tabular-nums; }
#show .tag.big .t { font-size: calc(28 * var(--u)); }


#show .foot { position: absolute; left: 50%; bottom: calc(22 * var(--u)); transform: translateX(-50%); height: calc(36 * var(--u));
  display: flex; align-items: center; gap: calc(14 * var(--u)); }
#show .arrow { flex: none; width: calc(36 * var(--u)); height: calc(36 * var(--u)); display: grid; place-items: center; border-radius: 50%; color: var(--mute); opacity: 0.55; transition: opacity 0.2s, color 0.2s; }
#show .arrow svg { width: calc(18 * var(--u)); height: calc(18 * var(--u)); }
#show .arrow:hover { opacity: 1; color: var(--ink); background: rgba(23, 22, 27, 0.7); }
#show .arrow.off { opacity: 0.15; pointer-events: none; }
#show .rail { display: flex; align-items: center; gap: calc(2 * var(--u)); }
#show .rail button { position: relative; width: calc(18 * var(--u)); height: calc(28 * var(--u)); display: grid; place-items: center; }
#show .rail button i { width: calc(6 * var(--u)); height: calc(6 * var(--u)); border-radius: 50%; background: var(--line-strong); opacity: 0.55; transition: all 0.2s; }
#show .rail button.done i { opacity: 0.8; }
#show .rail button.now i { width: calc(16 * var(--u)); border-radius: calc(3 * var(--u)); background: var(--ink); opacity: 0.9; }
#show .rail button:hover i { background: var(--ink); opacity: 1; }
#show .rail button .nm { position: absolute; bottom: 100%; left: 50%; transform: translateX(-50%); padding: calc(3 * var(--u)) calc(8 * var(--u)); border-radius: calc(2 * var(--u));
  background: rgba(11, 11, 13, 0.9); color: var(--dim); font-size: calc(15 * var(--u)); white-space: nowrap; opacity: 0; pointer-events: none; transition: opacity 0.15s; }
#show .rail button:hover .nm, #show .rail button:focus-visible .nm { opacity: 1; }
#show .count { font-size: calc(13 * var(--u)); color: var(--mute); opacity: 0.6; font-variant-numeric: tabular-nums; min-width: calc(40 * var(--u)); }

#show .hint { position: absolute; right: calc(36 * var(--u)); bottom: calc(30 * var(--u)); display: flex; align-items: center; gap: calc(6 * var(--u));
  font-size: calc(14 * var(--u)); line-height: 1; color: var(--mute); white-space: nowrap; pointer-events: none; transition: opacity 1.2s; }
#show .hint .key { min-width: 0; height: auto; padding: calc(2 * var(--u)) calc(4 * var(--u)); font-size: calc(12 * var(--u)); background: transparent; box-shadow: inset 0 0 0 1px var(--line-strong); color: var(--mute); }
#show .hint .sep { color: var(--line-strong); }
#show .hint .gest { display: inline-flex; gap: calc(6 * var(--u)); align-items: center; }
#show .loading { position: absolute; left: 50%; top: calc(36 * var(--u)); transform: translateX(-50%); display: flex; align-items: center; gap: calc(14 * var(--u));
  padding: calc(9 * var(--u)) calc(16 * var(--u)); border-radius: calc(2 * var(--u)); background: var(--panel); font-size: calc(22 * var(--u)); color: var(--dim); pointer-events: none; }
#show .loading .bar { width: calc(160 * var(--u)); height: calc(4 * var(--u)); background: var(--line); }
#show .loading .bar i { display: block; height: 100%; background: var(--cyan); transform-origin: 0 50%; }


#show .slider { display: flex; align-items: center; gap: calc(16 * var(--u)); margin-top: calc(28 * var(--u)); font-size: calc(22 * var(--u)); color: var(--mute); }
#show .slider input { -webkit-appearance: none; appearance: none; flex: 1; height: calc(36 * var(--u)); background: transparent; cursor: pointer; }
#show .slider input::-webkit-slider-runnable-track { height: calc(4 * var(--u)); background: var(--line-strong); }
#show .slider input::-moz-range-track { height: calc(4 * var(--u)); background: var(--line-strong); }
#show .slider input::-webkit-slider-thumb { -webkit-appearance: none; width: calc(26 * var(--u)); height: calc(26 * var(--u)); margin-top: calc(-11 * var(--u)); border-radius: 2px; background: var(--accent); }
#show .slider input::-moz-range-thumb { width: calc(26 * var(--u)); height: calc(26 * var(--u)); border: 0; border-radius: 2px; background: var(--accent); }

@media (max-aspect-ratio: 4/3) {
  #show .cap.words { width: calc(620 * var(--u)); }
}
`;
