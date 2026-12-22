// Links from before there were pages: everything behind the "#" belongs to the atlas.
if (/^#(.*&)?(t|r|at|story)=/.test(location.hash)) location.replace(`/atlas${location.hash}`);

// The globe is several megabytes. It comes after everything else, and only where it is welcome.
const globe = document.querySelector('link[rel="globe"]');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const thrifty = navigator.connection?.saveData === true;
if (globe && !calm && !thrifty && matchMedia('(min-width: 56.01rem)').matches) {
  const start = () => import(globe.href).catch((error) => console.warn(error));
  addEventListener('load', () => {
    if ('requestIdleCallback' in window) requestIdleCallback(start, { timeout: 3000 });
    else setTimeout(start, 500);
  });
}
