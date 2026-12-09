// The loading screen (index.html #boot): black, the word LOADING in the middle with a soft light passing through its
// letters, and a hairline of real progress beneath. Everything that moves is a CSS animation of opacity or transform,
// so it keeps moving while the page is busy parsing the court and compiling shaders.
//   ?boot=hold   it stays up (the game loads behind it)     ?boot=0.4   the line pinned at 40%, and it stays up
//   ?boot=fail   the failure message                        ?boot=still  as with reduced motion (with hold or a number)
// With ?boot, window.loading has done() (the real hand-over), fail() and shoot(name) (a review picture of it).
const ask = (new URLSearchParams(location.search).get('boot') ?? '').split(',').filter(Boolean);
const pin = ask.map(Number).find((n) => n >= 0 && n <= 1);
const hold = ask.includes('hold') || ask.includes('still') || pin !== undefined;
const el = document.getElementById('boot') as HTMLElement;
const line = el.querySelector('.ln b') as HTMLElement;
/** the line never claims more than this before the title is drawn */
const CAP = 0.92;
let shown = 0, floor = 0, timer = 0, over = false;
if (ask.includes('still')) el.classList.add('still');

function show(p: number): void {
  if (pin !== undefined) p = pin;
  else {
    // (a little ahead of the truth, eased over three seconds, so a long stall still creeps; never back)
    p = Math.min(CAP, Math.max(floor, p));
    p += (CAP - p) * 0.25;
    if (p <= shown + 0.002) return;
  }
  shown = p;
  line.style.transform = `scaleX(${p.toFixed(4)})`;
}

const frame = (): Promise<number> => new Promise((r) => requestAnimationFrame(r));

export const Loading = {
  /** `read`: how much of the files are in (0..1), asked ten times a second */
  start(read: () => number): void {
    show(0);
    timer = window.setInterval(() => show(read()), 100);
  },
  /** at least this far: a stage of the load is behind us */
  stage(p: number): void { floor = Math.max(floor, p); show(floor); },
  /** Lift it once the title's first picture has been drawn (`drawn` counts the renderer's pictures; while the tab is
   *  hidden nothing is drawn, so it waits for the first picture after the page comes back). */
  async done(drawn: () => number): Promise<void> {
    window.clearInterval(timer);
    if (ask.includes('fail')) return Loading.fail('The game could not start.', 'Reload the page to try again.', 'Error: a test failure (?boot=fail)');
    if (hold || over) return;
    const was = drawn();
    while (drawn() === was) await frame();
    await frame();
    // (a load quick enough that the word never faded in is simply a brief black; one that showed it, shows it a moment)
    const t = performance.now();
    if (t > 450 && t < 900) await new Promise((r) => setTimeout(r, 900 - t));
    line.style.transition = 'transform 0.3s ease-out';
    line.style.transform = 'scaleX(1)';
    el.classList.add('out');
    const gone = (): void => el.remove();
    el.addEventListener('transitionend', (e) => { if (e.target === el) gone(); });
    setTimeout(gone, 900);
  },
  /** Stop, and say in its place what went wrong and what to try. */
  fail(what: string, tip: string, detail = ''): void {
    over = true;
    window.clearInterval(timer);
    const msg = el.querySelector('.msg') as HTMLElement, put = (tag: string, text: string): void => {
      const n = document.createElement(tag); n.textContent = text; msg.appendChild(n);
    };
    el.querySelector('.sr')!.textContent = '';
    msg.replaceChildren();
    put('b', what); put('span', tip);
    if (detail) put('small', detail);
    el.classList.add('fail');
  },
};

if (ask[0]) {
  Object.assign(window, {
    loading: {
      ...Loading,
      done: () => { line.style.transition = ''; el.classList.add('out'); setTimeout(() => el.remove(), 900); },
      /** A review picture (art/review/shots/<name>.jpg) through the title's own: a still copy of the screen as it is
       *  this moment is laid into #ui for the length of the snapshot (`opacity`: the copy's, for a picture mid-fade). */
      shoot(name: string, opacity?: number): Promise<string> {
        const hoops = (window as unknown as { hoops?: { Screens: { keep(n: string): Promise<string> } } }).hoops;
        const ui = document.getElementById('ui');
        if (!hoops || !ui) return Promise.resolve('not ready');
        const copy = el.cloneNode(true) as HTMLElement, live = [el, ...el.querySelectorAll<HTMLElement>('*')];
        const dead = [copy, ...copy.querySelectorAll<HTMLElement>('*')];
        live.forEach((n, i) => {
          const cs = getComputedStyle(n), d = dead[i];
          d.style.opacity = cs.opacity; d.style.transform = cs.transform; d.style.animation = 'none'; d.style.transition = 'none';
        });
        if (opacity !== undefined) copy.style.opacity = String(opacity);
        ui.appendChild(copy);
        const p = hoops.Screens.keep(name);
        copy.remove();
        return p;
      },
    },
  });
}
