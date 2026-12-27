// The two ways out of the game, shown in the VR menu. Each needs a second press, so a stray trigger ends nothing.
const BOX = 'https://2amcartridge.vercel.app/';

let sure = null, off;
/** What the button says now. */
export const wayText = (way) => (sure === way ? 'Sure? Press again' : way === 'box' ? 'Back to 2AM Cartridge' : 'Quit to browser');
export const forget = () => { sure = null; };

/** Leaves VR, then goes back to the shoebox of games, or to this game's own first page, loaded fresh so that nothing keeps running. */
export async function press(way, renderer, changed = () => {}) {
  clearTimeout(off);
  if (sure !== way) { sure = way; off = setTimeout(() => { forget(); changed(); }, 4000); return; }
  forget();
  const session = renderer.xr.getSession();
  if (session) await Promise.race([session.end().catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
  if (way === 'box') location.assign(BOX); else location.reload();
}
