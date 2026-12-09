// How the screens look: plates of dark enamel on the bay's walls, stencilled labels, amber phosphor figures, hazard
// stripes at the edges. Text always sits on a plate (never bare on the picture), so it reads whatever is behind.
// Sizes are in rem, so "Large text" (and the browser's own text size) scale it all. No fonts are fetched.
import { PLATE_CSS } from './plate';

const CSS = /* css */ `
:root {
  --plate: rgba(14, 16, 20, 0.95); --plate-solid: #0e1014; --plate-hi: #1b1f26;
  --edge: #8a939e; --cream: #f3ead8; --dim: #dcd5c8;
  --navy: #0e1424; --amber: #ffb340; --orange: #ff7a3d; --teal: #4fd8c8; --hazard: #f2c230; --green: #6ef29a; --red: #ff9488;
  --stencil: "DIN Condensed", "DIN Alternate", Bahnschrift, "Arial Narrow", "Roboto Condensed", system-ui, sans-serif;
  --read: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --mono: ui-monospace, "SF Mono", Menlo, Consolas, "Roboto Mono", monospace;
  --hazard-stripes: repeating-linear-gradient(-45deg, var(--hazard) 0 6px, #16181c 6px 12px);
  --sl: env(safe-area-inset-left, 0px); --sr: env(safe-area-inset-right, 0px);
  --st: env(safe-area-inset-top, 0px); --sb: env(safe-area-inset-bottom, 0px);
}
html.ui-big { font-size: 125%; }

#ui { position: fixed; inset: 0; z-index: 6; pointer-events: none; font-family: var(--read); color: var(--cream);
  -webkit-font-smoothing: antialiased; line-height: 1.3; }
#ui * { box-sizing: border-box; }
#ui button, #ui input, #ui a, #ui dialog, #ui .touch, #ui .start { pointer-events: auto; }
#ui.pre .hud, #ui.pre .touch, #ui.pre .shot { visibility: hidden !important; }
/* (the HUD comes in as play begins) */
#ui .hud, #ui .touch { transition: opacity 0.6s ease; }
#ui.pre .hud, #ui.pre .touch { opacity: 0; }
#ui.touchy .menu-btn .cap { display: none; }
.ui-quiet { position: absolute !important; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; }

/* ---- a plate: the thing every piece of text sits on */
.plate { background: var(--plate); border: 1px solid rgba(255, 255, 255, 0.14); border-radius: 0.3rem;
  box-shadow: 0 0.15rem 0.6rem rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.06); }
/* a button's words, centred on their capitals rather than on the face's line box (condensed faces carry room below the
   baseline, which leaves capitals sitting high): the box is trimmed to cap height and baseline, then centred */
.lbl { display: block; line-height: 1; text-box: trim-both cap alphabetic; }
@supports not (text-box: trim-both cap alphabetic) { .lbl { position: relative; top: 0.14em; } }
.stencil { font-family: var(--stencil); text-transform: uppercase; letter-spacing: 0.08em; font-weight: 700; }

/* ---- the score plate and its toasts: ui/plate.ts */
${PLATE_CSS}

/* ---- the shot: a gauge beside him, the key to hold, the words (ui/shot.ts) */
.shot { position: absolute; left: 0; top: 0; width: 76px; will-change: transform, opacity; visibility: hidden; }
.shot canvas { position: absolute; left: 0; top: 0; transition: opacity 0.15s ease; filter: drop-shadow(0 0.25rem 0.5rem rgba(0,0,0,0.55)); }
.shot[data-mode="idle"] canvas { opacity: 0.62; }
.shot.knows canvas, .shot.knows .s-tag { opacity: 0 !important; }
.shot.knows .s-cue { transform: scale(0.8); transform-origin: left bottom; }
.s-tag, .s-verdict, .s-cue { position: absolute; left: 80px; white-space: nowrap; }
.shot.left .s-tag, .shot.left .s-verdict, .shot.left .s-cue { left: auto; right: 80px; }
.s-tag, .s-cue, .s-verdict { background: linear-gradient(#1d2128, #0c0e12); border: 1px solid rgba(255,255,255,0.16); border-radius: 0.3rem;
  box-shadow: 0 0 0 1px #000, 0 0.3rem 0.8rem rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.08); }
.s-tag { transform: translateY(-50%); padding: 0.2rem 0.55rem 0.2rem 0.4rem; display: flex; gap: 0.35rem; align-items: center;
  font-family: var(--stencil); font-weight: 700; font-size: 0.9rem; letter-spacing: 0.12em; text-transform: uppercase; color: var(--cream);
  border-left: 0.2rem solid var(--green); transition: opacity 0.12s linear, background-color 0.08s, transform 0.12s ease, box-shadow 0.12s; }
.shot.near .s-tag { box-shadow: 0 0 0 1px #000, 0 0 0.7rem rgba(110,242,154,0.45); }
.s-tag .arr { color: var(--green); font-size: 0.7rem; }
.shot.left .s-tag { flex-direction: row-reverse; border-left-width: 1px; border-right: 0.2rem solid var(--green); }
.shot.left .s-tag .arr { transform: scaleX(-1); }
.shot.in .s-tag { background: var(--green); color: #08140c; transform: translateY(-50%) scale(1.12); }
.shot.in .s-tag .arr { color: #08140c; }
.shot[data-mode="told"] .s-cue { opacity: 0; }
.s-cue { transition: opacity 0.12s linear; }
.s-cue { bottom: 0; display: flex; align-items: center; gap: 0.5rem; padding: 0.3rem 0.6rem 0.3rem 0.3rem; }
.shot.left .s-cue { flex-direction: row-reverse; padding: 0.3rem 0.3rem 0.3rem 0.6rem; }
.s-cue .say { font-family: var(--stencil); font-size: 0.95rem; letter-spacing: 0.08em; text-transform: uppercase; color: var(--cream); }
.s-cue .say b { color: var(--amber); font-size: 1.15rem; letter-spacing: 0.1em; }
.shot.in .s-cue .say b { color: var(--green); }
.shot.late .s-cue .say b { color: var(--red); }
/* the key: a cap with a body under it, that goes down while it is held */
.s-key { display: inline-flex; align-items: center; justify-content: center; width: 2.3rem; height: 2.15rem; margin-bottom: 0.3rem;
  font-family: var(--stencil); font-size: 1.35rem; font-weight: 700; color: #16181c; border-radius: 0.35rem;
  background: linear-gradient(#fbf5e8, #e2d8c4 70%, #d3c8b2); border: 1px solid #fffaf0;
  box-shadow: 0 0.3rem 0 #8f8573, 0 0.3rem 0 1px #000, 0 0.55rem 0.7rem rgba(0,0,0,0.5);
  transition: transform 0.06s ease-out, box-shadow 0.06s ease-out, background 0.1s; }
.s-key.down { transform: translateY(0.25rem); background: linear-gradient(#ffd27a, #ffb340);
  box-shadow: 0 0.05rem 0 #8f6a2a, 0 0.05rem 0 1px #000, 0 0 0.9rem rgba(255,179,64,0.55); }
.shot.in .s-key.down { background: linear-gradient(#b5ffd0, #6ef29a); box-shadow: 0 0.05rem 0 #2c7a4a, 0 0.05rem 0 1px #000, 0 0 1rem rgba(110,242,154,0.6); }
.s-pill { display: inline-flex; align-items: center; min-height: 2rem; padding: 0 0.7rem; border-radius: 1rem; border: 2px solid var(--orange);
  font-family: var(--stencil); font-weight: 700; font-size: 0.85rem; letter-spacing: 0.08em; text-transform: uppercase; color: var(--cream); background: #16181c; }
.s-pill.down { background: var(--amber); color: #16181c; border-color: var(--amber); }
.shot.in .s-pill.down { background: var(--green); border-color: var(--green); color: #08140c; }
/* how the release went: a plate by the tick */
.s-verdict { transform: translateY(-50%); padding: 0.2rem 0.7rem 0.3rem 0.55rem; display: flex; flex-direction: column; border-left: 0.25rem solid; transition: opacity 0.15s linear; }
.shot.left .s-verdict { border-left-width: 1px; border-right: 0.25rem solid; text-align: right; }
.s-verdict .word { font-family: var(--stencil); font-weight: 700; font-size: 1.55rem; letter-spacing: 0.12em; text-transform: uppercase; line-height: 1.05; }
.s-verdict .ms { font-family: var(--mono); font-size: 0.75rem; color: var(--dim); }
.s-verdict[data-k="perfect"] { border-color: var(--green); } .s-verdict[data-k="perfect"] .word { color: var(--green); text-shadow: 0 0 0.6rem rgba(110,242,154,0.45); }
.s-verdict[data-k="near"] { border-color: var(--amber); } .s-verdict[data-k="near"] .word { color: var(--amber); }
.s-verdict[data-k="off"] { border-color: var(--red); } .s-verdict[data-k="off"] .word { color: var(--red); }
.s-verdict.pop { animation: s-pop 0.32s cubic-bezier(0.2, 1.6, 0.4, 1); }
.s-verdict[data-k="perfect"].pop { animation: s-pop 0.32s cubic-bezier(0.2, 1.6, 0.4, 1), s-flash 0.45s ease-out; }
@keyframes s-pop { from { transform: translateY(-50%) scale(1.45); } }
@keyframes s-flash { from { background: #e9fff1; } }
.shot.calm canvas, .shot.calm .s-tag, .shot.calm .s-key { transition: none; }
/* a narrow screen: the words above the gauge (the window is near its top) and the key below it */
.shot.narrow .s-tag, .shot.narrow .s-verdict { left: 50% !important; right: auto !important; top: -0.4rem !important; transform: translate(-50%, -100%); }
.shot.narrow.in .s-tag { transform: translate(-50%, -100%) scale(1.08); }
.shot.narrow .s-verdict { text-align: center; }
.shot.narrow .s-tag .arr { display: none; }
.shot.narrow .s-tag { border-left-width: 1px; border-right-width: 1px; border-bottom: 0.2rem solid var(--green); }
.shot.narrow .s-verdict.pop { animation: s-pop-n 0.32s cubic-bezier(0.2, 1.6, 0.4, 1); }
@keyframes s-pop-n { from { transform: translate(-50%, -100%) scale(1.35); } }
.shot.narrow .s-cue { left: 50% !important; right: auto !important; bottom: auto; top: calc(100% + 0.4rem); transform: translateX(-50%); flex-direction: row !important; }
.shot.narrow.knows .s-cue { transform: translateX(-50%) scale(0.8); transform-origin: center top; }
/* the touch Shoot button fills as the shot is held, and turns green in the window */
.tbtn.shoot { position: relative; overflow: hidden; }
.tbtn.shoot::after { content: ""; position: absolute; left: 0; bottom: 0; height: 0.45rem; width: calc(var(--charge, 0) * 100%); background: var(--amber); }
.tbtn.shoot.in { background: var(--green); color: #08140c; border-color: var(--green); }
.tbtn.shoot.in::after { background: #08140c; }

/* ---- the match is won: a band at the foot of the screen, clear of the hoop and of him */
.banner { position: absolute; left: 50%; bottom: calc(0.75rem + var(--sb)); transform: translateX(-50%); text-align: center; padding: 0.6rem 1.6rem 0.7rem;
  overflow: hidden; opacity: 0; transition: opacity 0.4s ease; max-width: calc(100% - 2rem); }
.banner.on { opacity: 1; }
.banner::before, .banner::after { content: ""; position: absolute; left: 0; right: 0; height: 0.3rem; background: var(--hazard-stripes); }
.banner::before { top: 0; } .banner::after { bottom: 0; }
.banner .big { font-family: var(--stencil); font-size: 2rem; letter-spacing: 0.12em; text-transform: uppercase; font-weight: 700; color: var(--hazard); }
.banner .small { font-size: 0.9rem; color: var(--cream); }

/* ---- what can be done now: key caps, low on the left */
.hints { position: absolute; left: calc(0.75rem + var(--sl)); bottom: calc(0.75rem + var(--sb)); display: flex; flex-direction: column; gap: 0.3rem; align-items: flex-start; }
.hint { padding: 0.2rem 0.55rem 0.2rem 0.3rem; display: flex; align-items: center; gap: 0.45rem; font-size: 0.85rem;
  transition: opacity 0.35s ease; }
.hint.gone { opacity: 0; }
.cap { display: inline-flex; align-items: center; justify-content: center; min-width: 1.6rem; height: 1.6rem; padding: 0 0.4rem;
  font-family: var(--mono); font-size: 0.8rem; font-weight: 700; color: #16181c; background: linear-gradient(#f6eedd, #d9cfbb);
  border: 1px solid #f9f3e6; border-bottom: 0.18rem solid #8f8573; border-radius: 0.25rem; white-space: nowrap; }
.cap.wide { font-size: 0.72rem; }
.or { font-size: 0.75rem; color: var(--dim); margin: 0 0.25rem; }

/* ---- the menu button: top right */
.menu-btn { position: absolute; right: calc(0.75rem + var(--sr)); top: calc(0.75rem + var(--st)); display: flex; align-items: center; gap: 0.5rem;
  min-height: 2.75rem; padding: 0.3rem 0.5rem 0.3rem 0.7rem; color: var(--cream); cursor: pointer; font: inherit; }
.menu-btn .bars { display: inline-flex; gap: 0.22rem; } .menu-btn .bars i { width: 0.3rem; height: 1rem; background: var(--orange); }
.menu-btn .label { font-family: var(--stencil); font-size: 1rem; letter-spacing: 0.1em; text-transform: uppercase; font-weight: 700; }
.menu-btn:hover { background: var(--plate-hi); }

/* ---- focus: a teal ring with a black ring outside it, so it shows on anything */
#ui :focus-visible, #ui .menu :is(button, input):focus { outline: 0.2rem solid var(--teal); outline-offset: 0.15rem; box-shadow: 0 0 0 0.4rem #000; }
#ui .menu .switch:focus, #ui .menu input[type="range"]:focus { outline-offset: 0.25rem; }

/* ---- the menu */
.menu { pointer-events: auto; position: fixed; inset: 0; margin: 0; padding: 0; width: 100%; height: 100%; max-width: none; max-height: none;
  border: 0; background: transparent; color: var(--cream); display: none; align-items: center; justify-content: center; font-family: var(--read); }
.menu[open] { display: flex; }
.menu::backdrop { background: rgba(5, 7, 12, 0.62); }
.menu .scrim { position: absolute; inset: 0; background: rgba(5, 7, 12, 0.35); backdrop-filter: blur(3px) saturate(0.7); -webkit-backdrop-filter: blur(3px) saturate(0.7); }
.sheet { position: relative; width: min(34rem, calc(100% - 1.5rem - var(--sl) - var(--sr))); max-height: calc(100% - 1.5rem - var(--st) - var(--sb));
  overflow: auto; overscroll-behavior: contain; background: var(--plate-solid); border: 1px solid #3a3f47; border-radius: 0.4rem;
  box-shadow: 0 1rem 3rem rgba(0, 0, 0, 0.6); padding: 0 1.25rem 1.25rem; }
.sheet .stripe { height: 0.45rem; margin: 0 -1.25rem 0.9rem; background: var(--hazard-stripes); }
.sheet h2 { margin: 0 0 0.2rem; font-family: var(--stencil); font-size: 1.7rem; letter-spacing: 0.12em; text-transform: uppercase; color: var(--cream); }
.sheet h2:focus { outline: none; }
.sheet h2:focus-visible { outline: 0.2rem solid var(--teal); }
.sheet .sub { margin: 0 0 1rem; color: var(--dim); font-size: 0.85rem; font-family: var(--mono); }
.sheet h3 { margin: 1.1rem 0 0.4rem; font-family: var(--stencil); font-size: 0.95rem; letter-spacing: 0.12em; text-transform: uppercase; color: var(--amber); font-weight: 700; }
.page[hidden] { display: none; }
.stack { display: flex; flex-direction: column; gap: 0.55rem; }
.btn { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; width: 100%; min-height: 3rem; padding: 0.55rem 0.9rem;
  font: inherit; font-family: var(--stencil); font-size: 1.15rem; letter-spacing: 0.1em; text-transform: uppercase; font-weight: 700; text-align: left;
  color: var(--cream); background: var(--plate-hi); border: 1px solid var(--edge); border-left: 0.35rem solid var(--edge); border-radius: 0.25rem; cursor: pointer; }
.btn:hover { background: #262b33; border-left-color: var(--orange); }
.btn.go { border-left-color: var(--orange); }
.btn .k { font-family: var(--mono); font-size: 0.75rem; color: var(--dim); letter-spacing: 0; text-transform: none; font-weight: 400; }
.btn.back { min-height: 2.75rem; font-size: 1rem; width: auto; display: inline-flex; margin-top: 1.1rem; }

/* the controls list: its groups side by side where there is room */
.sheet.wide { width: min(56rem, calc(100% - 1.5rem - var(--sl) - var(--sr))); }
.cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr)); gap: 0 1.75rem; }
.keys { width: 100%; border-collapse: collapse; }
.keys th, .keys td { text-align: left; vertical-align: middle; padding: 0.35rem 0; border-bottom: 1px solid #262a31; }
.keys th { width: 42%; padding-right: 0.75rem; font-weight: 400; white-space: nowrap; }
/* (a line of the rules has no caps: its words take the row) */
.keys th:empty { display: none; }
.keys td b { font-weight: 600; color: var(--cream); } .keys td span { display: block; font-size: 0.8rem; color: var(--dim); }
.tabs { display: flex; gap: 0.5rem; margin-bottom: 0.25rem; }
.tabs button { min-height: 2.5rem; padding: 0.3rem 0.9rem; font: inherit; font-size: 0.9rem; color: var(--cream); background: transparent;
  border: 1px solid var(--edge); border-radius: 0.25rem; cursor: pointer; }
.tabs button[aria-selected="true"] { background: var(--cream); color: #16181c; border-color: var(--cream); font-weight: 700; }

/* settings */
.set { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.55rem 0; border-bottom: 1px solid #262a31; flex-wrap: wrap; }
.set > label, .set > .name { font-size: 1rem; flex: 1 1 9rem; } .set .note { display: block; font-size: 0.78rem; color: var(--dim); }
.set input[type="range"] { width: min(12rem, 100%); height: 2rem; accent-color: var(--amber); cursor: pointer; }
.set > span:has(> input[type="range"]) { display: flex; align-items: center; gap: 0.5rem; }
.set output { font-family: var(--mono); color: var(--amber); min-width: 3.2rem; text-align: right; }
.switch { appearance: none; -webkit-appearance: none; position: relative; width: 3.2rem; height: 1.75rem; flex: none; margin: 0; cursor: pointer;
  border: 2px solid var(--edge); border-radius: 0.3rem; background: #22262d; }
.switch::after { content: "OFF"; position: absolute; top: 0.15rem; left: 0.15rem; width: 1.5rem; height: 1.25rem; border-radius: 0.2rem;
  background: #9aa2ad; color: #16181c; font: 700 0.55rem/1.25rem var(--mono); text-align: center; transition: left 0.12s ease; }
.switch:checked { background: #3b2a10; border-color: var(--amber); }
.switch:checked::after { content: "ON"; left: 1.3rem; background: var(--amber); }
.seg { display: inline-flex; border: 2px solid var(--edge); border-radius: 0.3rem; overflow: hidden; }
.seg label { position: relative; display: inline-flex; align-items: center; min-height: 2.5rem; padding: 0 0.9rem; cursor: pointer; font-size: 0.9rem; }
.seg input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
.seg label:has(input:checked) { background: var(--amber); color: #16181c; font-weight: 700; }
.seg label:has(input:focus-visible) { outline: 0.2rem solid var(--teal); outline-offset: -0.35rem; }

/* ---- the title, before play: over the hall itself, the logo high in the middle, what to do below it */
.start { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: space-between;
  padding: calc(clamp(1.5rem, 9vh, 6rem) + var(--st)) calc(1rem + var(--sr)) calc(clamp(1.25rem, 7vh, 4.5rem) + var(--sb)) calc(1rem + var(--sl));
  cursor: pointer; text-align: center; transition: opacity 0.6s ease; }
.start.gone { opacity: 0; pointer-events: none; }
/* the shade: the hall dimmed toward the edges and the foot, and a pool of dark under the name (so it reads on anything) */
.start .t-shade { position: absolute; inset: 0; pointer-events: none;
  background:
    radial-gradient(ellipse 46rem 15rem at 50% var(--t-mid, 27%), rgba(6, 9, 18, 0.8), rgba(6, 9, 18, 0.62) 55%, rgba(6, 9, 18, 0) 100%),
    linear-gradient(rgba(6, 9, 18, 0.55), rgba(6, 9, 18, 0) 38%, rgba(6, 9, 18, 0) 55%, rgba(6, 9, 18, 0.78)),
    radial-gradient(ellipse 120% 95% at 50% 45%, rgba(6, 9, 18, 0) 55%, rgba(6, 9, 18, 0.6)); }
.start .t-top, .start .t-foot { position: relative; display: flex; flex-direction: column; align-items: center; max-width: 100%; }
.start h1 { margin: 0; font-family: var(--stencil); font-weight: 700; font-size: clamp(3.2rem, 11vw, 8rem); line-height: 0.9;
  letter-spacing: 0.06em; text-transform: uppercase; color: var(--cream); white-space: nowrap;
  /* the bridges of a stencil: a thin cut across every letter */
  -webkit-mask-image: linear-gradient(#000 0 47%, transparent 47% 50.5%, #000 50.5%);
  mask-image: linear-gradient(#000 0 47%, transparent 47% 50.5%, #000 50.5%); }
.start h1 .w2 { color: var(--orange); }
/* (the stand-in words take the logo's own dark keyline, so they read on whatever the camera passes) */
.start h1:not(.has-logo), .start h1 .words { -webkit-text-stroke: 0.09em var(--navy); paint-order: stroke fill; }
/* the logo, when there is one: it is the title (the h1 keeps the name for screen readers) */
.start h1.has-logo { -webkit-mask-image: none; mask-image: none; line-height: 0; }
.start h1 .logo { display: block; width: clamp(12.5rem, 80vw, 35rem); max-height: 36vh; height: auto; object-fit: contain; margin: 0 auto; }
/* (its clear space: about 8% of its width all round, with the trail's corner, low on the left, kept free) */
.start h1.has-logo { padding: 0 clamp(1rem, 6.4vw, 2.8rem); }
.start h1 .words:not([hidden]) { line-height: 0.9; }
.sheet .brand { float: right; margin: 0 0 0.4rem 0.75rem; } .sheet .brand img { display: block; height: 3.5rem; width: auto; }
.start .play { display: inline-flex; align-items: center; justify-content: center; min-height: 3.6rem; min-width: 15rem; padding: 0 2.5rem; font: inherit;
  /* (one weight heavier than the stencil's only one: the same narrow grotesk in its bold, where the system has it) */
  font-family: "Avenir Next Condensed", var(--stencil); font-size: 1.6rem; line-height: 1; letter-spacing: 0.15em; text-transform: uppercase; font-weight: 700; color: var(--navy);
  background: linear-gradient(#ff9a5e, var(--orange)); border: 0; border-radius: 0.3rem; cursor: pointer;
  box-shadow: 0 0 0 2px var(--navy), 0 0.3rem 0 #9a3a12, 0 0.3rem 0 2px var(--navy), 0 0.8rem 1.8rem rgba(0, 0, 0, 0.55); }
.start .play .lbl { margin-right: -0.15em; } .start .t-btn .lbl { margin-right: -0.14em; }
.start .play:hover { background: linear-gradient(#ffb27f, #ff8a52); }
.start .hint-line { margin: 1rem 0 0; padding: 0.25rem 0.75rem; font-size: 0.9rem; color: var(--dim); background: rgba(8, 10, 14, 0.82); border-radius: 0.25rem; }
.start .blink { color: var(--cream); animation: ui-blink 1.6s steps(2, jump-none) infinite; }
.start.rest .blink { animation-play-state: paused; }
.start .t-more { margin-top: 1.1rem; display: flex; gap: 0.75rem; flex-wrap: wrap; justify-content: center; }
.start .t-btn { min-height: 2.75rem; min-width: 8.5rem; padding: 0.35rem 1.1rem; font: inherit; font-family: var(--stencil); font-size: 1rem; font-weight: 700;
  letter-spacing: 0.14em; text-transform: uppercase; color: var(--cream); background: var(--plate); border: 1px solid #6c7480; border-radius: 0.25rem; cursor: pointer; }
.start .t-btn:hover { border-color: var(--cream); background: #1b1f26; }
/* the entrance: the name settles, then what can be done fades up */
.start .t-top { opacity: 0; transform: scale(1.06); filter: blur(6px); transition: opacity 1.1s ease 0.35s, transform 1.6s cubic-bezier(0.16, 1, 0.3, 1) 0.35s, filter 1.1s ease 0.35s; }
.start .t-foot { opacity: 0; transform: translateY(0.75rem); transition: opacity 0.7s ease 1.1s, transform 0.9s cubic-bezier(0.16, 1, 0.3, 1) 1.1s; }
.start.in .t-top { opacity: 1; transform: none; filter: none; }
.start.in .t-foot { opacity: 1; transform: none; }
.start.gone .t-top { transform: translateY(-1.5rem) scale(0.98); transition: transform 0.6s ease, opacity 0.5s ease; }
.start.gone .t-foot { transform: translateY(1rem); transition: transform 0.6s ease, opacity 0.4s ease; }
html.ui-calm .start .t-top, html.ui-calm .start .t-foot { filter: none !important; transform: none !important; transition: none !important; }
@media (max-height: 520px) { .start h1 { font-size: clamp(2.6rem, 9vw, 5rem); } .start .hint-line, .start .t-more { margin-top: 0.6rem; } }

/* ---- touch */
.touch { position: absolute; inset: 0; pointer-events: none; }
.touch .pad { position: absolute; left: 0; bottom: 0; width: 45%; height: 62%; pointer-events: auto; touch-action: none; }
.touch .ring, .touch .nub { position: absolute; border-radius: 50%; pointer-events: none; transform: translate(-50%, -50%); opacity: 0; }
.touch .ring { width: 7.5rem; height: 7.5rem; border: 2px solid rgba(243, 234, 216, 0.75); background: rgba(14, 16, 20, 0.35); }
.touch .nub { width: 3.2rem; height: 3.2rem; background: rgba(243, 234, 216, 0.85); border: 2px solid #16181c; }
.touch.held .ring, .touch.held .nub { opacity: 1; }
.touch .idle { position: absolute; left: calc(2.2rem + var(--sl)); bottom: calc(2.2rem + var(--sb)); width: 6rem; height: 6rem; border-radius: 50%;
  border: 2px dashed rgba(243, 234, 216, 0.55); pointer-events: none; }
.touch.held .idle { opacity: 0; }
.touch .acts { position: absolute; right: calc(0.75rem + var(--sr)); bottom: calc(0.75rem + var(--sb)); display: grid; gap: 0.5rem;
  grid-template-columns: repeat(3, 3.6rem); grid-template-areas: "pump back sprint" "left jump right" ". shoot shoot"; pointer-events: none; }
.tbtn { pointer-events: auto; touch-action: none; min-width: 3.6rem; min-height: 3.6rem; border-radius: 50%; font: inherit;
  font-family: var(--stencil); font-weight: 700; font-size: 0.85rem; letter-spacing: 0.06em; text-transform: uppercase;
  color: var(--cream); background: var(--plate); border: 2px solid var(--edge); -webkit-user-select: none; user-select: none; }
.tbtn.down { background: var(--amber); color: #16181c; border-color: var(--amber); }
.tbtn.shoot { grid-area: shoot; border-radius: 2rem; min-height: 4.4rem; border-color: var(--orange); font-size: 1.05rem; }
.tbtn.jump { grid-area: jump; border-color: var(--teal); } .tbtn.left { grid-area: left; } .tbtn.right { grid-area: right; }
.tbtn.back { grid-area: back; } .tbtn.pump { grid-area: pump; } .tbtn.sprint { grid-area: sprint; }

@keyframes ui-in { from { opacity: 0; transform: translateX(-0.5rem); } }
@keyframes ui-bump { 30% { transform: scale(1.25); color: #fff3d0; } }
@keyframes ui-blink { 50% { color: var(--amber); } }

/* reduced motion: things appear and go, nothing slides, swells or blinks */
html.ui-calm #ui *, html.ui-calm #ui *::after { animation: none !important; transition-duration: 0.01s !important; }

/* small screens: the HUD shrinks to its corners */
@media (max-width: 520px) {
  .menu-btn .label { display: none; } .menu-btn { padding: 0.3rem 0.75rem; min-width: 2.75rem; }
  /* a narrow screen: the band goes under the score */
  .banner { bottom: auto; top: calc(6.5rem + var(--st)); } .banner .big { font-size: 1.5rem; }
  .score.duel ~ .banner { top: calc(6.5rem + var(--st)); }
}
@media (max-height: 460px) { .banner { bottom: auto; top: calc(0.75rem + var(--st)); } }
`;

export function style(): void {
  const s = document.createElement('style');
  s.id = 'ui-style';
  s.textContent = CSS;
  document.head.appendChild(s);
}
