// Coalesce bursts without postponing updates indefinitely during long imports.
export function refreshQueue(refresh: () => void, delay = 800) {
  let timer: number | undefined;
  const clear = () => {
    window.clearTimeout(timer);
    timer = undefined;
  };
  const flush = () => {
    clear();
    refresh();
  };
  return {
    schedule() {
      timer ??= window.setTimeout(flush, delay);
    },
    flush,
    clear,
  };
}
