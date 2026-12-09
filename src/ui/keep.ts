// For review pictures only: the whole page as the player sees it (the game's picture with the screens over it), at the
// page's own size, kept by the dev server as art/review/shots/<name>.jpg. The screens are drawn through an SVG
// foreignObject, with the style sheet, the pictures and the gauge's canvas put inline, so nothing is fetched.
//   hoops.Screens.keep('title-desktop')
import { Game } from '../game/game';
import { Post } from '../engine/post';

export async function keep(name: string, scale = 1): Promise<string> {
  const w = innerWidth, h = innerHeight, gl = document.getElementById('gl') as HTMLCanvasElement;
  const ui = document.getElementById('ui')!;
  const clone = ui.cloneNode(true) as HTMLElement;
  // what a clone does not carry: canvases' pictures, pictures' files, the open dialog's state
  const cvs = ui.querySelectorAll('canvas'), ccs = clone.querySelectorAll('canvas');
  cvs.forEach((c, i) => {
    const img = document.createElement('img');
    img.src = c.toDataURL(); img.style.cssText = c.style.cssText; img.className = c.className;
    img.style.position = 'absolute'; img.style.left = '0'; img.style.top = '0';
    ccs[i].replaceWith(img);
  });
  // (each picture put inline at the size it is drawn, twice over: a picture inside an SVG picture fails if it is large)
  const lims = [...ui.querySelectorAll('img')], cims = [...clone.querySelectorAll('img')].filter((i) => !i.src.startsWith('data:'));
  lims.forEach((li, i) => {
    const ci = cims[i], r = li.getBoundingClientRect();
    if (!ci || !li.complete || !li.naturalWidth || !r.width) return;
    const c = document.createElement('canvas');
    c.width = Math.ceil(r.width * 2); c.height = Math.ceil(r.height * 2);
    c.getContext('2d')!.drawImage(li, 0, 0, c.width, c.height);
    ci.removeAttribute('srcset'); ci.src = c.toDataURL('image/png');
  });
  const live = ui.querySelectorAll<HTMLElement>('*'), dead = clone.querySelectorAll<HTMLElement>('*');
  live.forEach((n, i) => {
    // (the picture is drawn afresh, so a fade or a slide part way through would show at its end: each element keeps how
    // it looks this moment; and a modal dialog, which stands above everything, is put on top)
    const cs = getComputedStyle(n), d = dead[i];
    if (!d) return;
    d.style.opacity = cs.opacity; d.style.transform = cs.transform; d.style.filter = cs.filter; d.style.visibility = cs.visibility;
    d.style.transition = 'none'; d.style.animation = 'none';
    if (n instanceof HTMLDialogElement && n.open) { d.setAttribute('open', ''); d.style.zIndex = '50'; }
  });
  const css = [...document.querySelectorAll('style')].map((s) => s.textContent).join('\n');
  const html = new XMLSerializer().serializeToString(clone);
  const cls = document.documentElement.className;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="100%" height="100%">`
    + `<div xmlns="http://www.w3.org/1999/xhtml" class="${cls}" style="position:relative;width:${w}px;height:${h}px;overflow:hidden;font-size:${getComputedStyle(document.documentElement).fontSize}"><style>${css.replace(/html\.(ui-[a-z]+)/g, '.$1')}</style>${html}</div></foreignObject></svg>`;
  const pic = new Image();
  pic.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await pic.decode();
  const out = document.createElement('canvas');
  out.width = Math.round(w * scale); out.height = Math.round(h * scale);
  const g = out.getContext('2d')!;
  Post.render(Game.time);
  g.drawImage(gl, 0, 0, out.width, out.height);
  g.drawImage(pic, 0, 0, out.width, out.height);
  const blob = await new Promise<Blob | null>((done) => out.toBlob(done, 'image/jpeg', 0.9));
  if (!blob) return 'no picture';
  return (await fetch(`/__shot?name=${name}`, { method: 'POST', body: blob })).text();
}
