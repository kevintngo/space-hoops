// The game's name, and its logo once there is one. The title screen shows the logo as its title art (inside a real
// h1 that still says the name, for assistive tech and in case the picture does not load); the pause menu a small one.
// To put the logo in: fill in `logo` (and `small`, if there is a smaller cut) with the files under public/assets/brand/.
/** a picture: its file, its size in pixels, and (if there is one) a half-size cut, sharper where it is drawn small */
export interface Art { src: string; w: number; h: number; half?: string }

export const BRAND = {
  name: 'Space Hoops',
  /** the title screen's logo */
  logo: { src: '/assets/brand/space-hoops-logo.webp', half: '/assets/brand/space-hoops-logo@half.webp', w: 2000, h: 1026 } as Art | null,
  /** the pause menu's (the big one is used, drawn small, if there is no other) */
  small: { src: '/assets/brand/space-hoops-mark.png', w: 512, h: 512 } as Art | null,
};

/** The title as markup: the logo with the name kept for screen readers, or the name in stencil when there is no logo. */
export function title(id: string, cls = ''): string {
  const a = BRAND.logo, [first, ...rest] = BRAND.name.split(' ');
  const words = `${first} <span class="w2">${rest.join(' ')}</span>`;
  if (!a) return `<h1 id="${id}" class="${cls}">${words}</h1>`;
  // (drawn about 560 css px wide, or 80% of a phone's width: the half-size cut is enough up to 500 px on a 2x screen)
  const set = a.half ? ` srcset="${a.half} ${a.w / 2}w, ${a.src} ${a.w}w" sizes="(max-width: 700px) 80vw, 560px"` : '';
  return `<h1 id="${id}" class="${cls} has-logo"><img class="logo" src="${a.src}"${set} width="${a.w}" height="${a.h}" alt="" data-fallback>`
    + `<span class="ui-quiet">${BRAND.name}</span><span class="words" hidden>${words}</span></h1>`;
}
/** If a logo fails to load, show the name in its place. */
export function fallback(root: ParentNode): void {
  root.querySelectorAll<HTMLImageElement>('img[data-fallback]').forEach((img) => img.addEventListener('error', () => {
    const h = img.closest('h1, .brand');
    img.remove();
    h?.classList.remove('has-logo');
    h?.querySelector('.ui-quiet')?.remove();
    const w = h?.querySelector<HTMLElement>('.words');
    if (w) w.hidden = false;
  }));
}
/** The small logo for the menu, or nothing until there is one. */
export function badge(): string {
  const a = BRAND.small ?? BRAND.logo;
  if (!a) return '';
  const h = 56, w = Math.round((a.w / a.h) * h);
  return `<div class="brand" aria-hidden="true"><img src="${a.src}" width="${w}" height="${h}" alt="" data-fallback></div>`;
}
