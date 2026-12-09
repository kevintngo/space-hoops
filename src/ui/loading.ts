const ask = import.meta.env.DEV ? (new URLSearchParams(location.search).get('boot') ?? '').split(',').filter(Boolean) : [];
const pin = ask.map(Number).find((n) => n >= 0 && n <= 1);
const hold = ask.includes('hold') || ask.includes('still') || pin !== undefined;
const el = document.getElementById('boot') as HTMLElement;
const line = el.querySelector('.ln b') as HTMLElement;
const CAP = 0.92;
let shown = 0, floor = 0, timer = 0, over = false;
if (ask.includes('still')) el.classList.add('still');

function show(p: number): void {
  if (pin !== undefined) p = pin;
  else {
    p = Math.min(CAP, Math.max(floor, p));
    p += (CAP - p) * 0.25;
    if (p <= shown + 0.002) return;
  }
  shown = p;
  line.style.transform = `scaleX(${p.toFixed(4)})`;
}

const frame = (): Promise<number> => new Promise((r) => requestAnimationFrame(r));

export const Loading = {
  start(read: () => number): void {
    show(0);
    timer = window.setInterval(() => show(read()), 100);
  },
  stage(p: number): void { floor = Math.max(floor, p); show(floor); },
  async done(drawn: () => number): Promise<void> {
    window.clearInterval(timer);
    if (ask.includes('fail')) return Loading.fail('The game could not start.', 'Reload the page to try again.', 'Error: a test failure (?boot=fail)');
    if (hold || over) return;
    const was = drawn();
    while (drawn() === was) await frame();
    await frame();
    const t = performance.now();
    if (t > 450 && t < 900) await new Promise((r) => setTimeout(r, 900 - t));
    line.style.transition = 'transform 0.3s ease-out';
    line.style.transform = 'scaleX(1)';
    el.classList.add('out');
    const gone = (): void => el.remove();
    el.addEventListener('transitionend', (e) => { if (e.target === el) gone(); });
    setTimeout(gone, 900);
  },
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

if (import.meta.env.DEV && ask[0]) {
  Object.assign(window, {
    loading: {
      ...Loading,
      done: () => { line.style.transition = ''; el.classList.add('out'); setTimeout(() => el.remove(), 900); },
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
