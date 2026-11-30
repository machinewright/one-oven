// Asks for the saved copy (sw.js) and shows the line that promises it, but only once the copy is really there.
export async function offline(el) {
  try {
    const sw = navigator.serviceWorker;
    if (!sw || !globalThis.caches) return;
    sw.register(new URL('./sw.js', import.meta.url)).catch(() => {});
    await sw.ready; // a worker only gets there once it has saved every file
    if ((await caches.keys()).some((k) => k.startsWith('one-oven-'))) el.hidden = false;
  } catch { /* some private modes: the page works, it just isn't saved */ }
}
