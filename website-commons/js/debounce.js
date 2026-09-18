export function debounce(listener, cooldownInterval) {

  let timerId = null;

  return (e) => {
    if (timerId) {
      window.clearTimeout(timerId);
    }
    timerId = window.setTimeout(() => {
      listener(e);
    }, cooldownInterval);
  }
}
