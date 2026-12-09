interface Art { src: string; w: number; h: number; half?: string }

const BRAND = {
  name: 'Space Hoops',
  logo: { src: '/assets/brand/space-hoops-logo.webp', half: '/assets/brand/space-hoops-logo@half.webp', w: 2000, h: 1026 } as Art | null,
  small: { src: '/assets/brand/space-hoops-mark.png', w: 512, h: 512 } as Art | null,
};

export function title(id: string, cls = ''): string {
  const a = BRAND.logo, [first, ...rest] = BRAND.name.split(' ');
  const words = `${first} <span class="w2">${rest.join(' ')}</span>`;
  if (!a) return `<h1 id="${id}" class="${cls}">${words}</h1>`;
  const set = a.half ? ` srcset="${a.half} ${a.w / 2}w, ${a.src} ${a.w}w" sizes="(max-width: 700px) 80vw, 560px"` : '';
  return `<h1 id="${id}" class="${cls} has-logo"><img class="logo" src="${a.src}"${set} width="${a.w}" height="${a.h}" alt="" data-fallback>`
    + `<span class="ui-quiet">${BRAND.name}</span><span class="words" hidden>${words}</span></h1>`;
}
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
export function badge(): string {
  const a = BRAND.small ?? BRAND.logo;
  if (!a) return '';
  const h = 56, w = Math.round((a.w / a.h) * h);
  return `<div class="brand" aria-hidden="true"><img src="${a.src}" width="${w}" height="${h}" alt="" data-fallback></div>`;
}
