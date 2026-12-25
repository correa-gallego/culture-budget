/**
 * The navigation capsule opens on the page it is showing.
 *
 * Where the capsule is wider than the window it scrolls sideways, and the
 * entry of the current page may start out of sight. Everything else about it
 * is in the stylesheet, and without this file it only starts at the left.
 */

const bar = document.querySelector<HTMLElement>('.topbar');
const current = bar?.querySelector<HTMLElement>('[aria-current="page"]');

if (bar != null && current != null) {
  const centre = () => {
    bar.scrollLeft = current.offsetLeft - (bar.clientWidth - current.offsetWidth) / 2;
  };
  centre();
  // The names are set again when the real face arrives, a little wider.
  void document.fonts.ready.then(centre);
}
