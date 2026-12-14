// Delayed indicator; overlapping operations retain independent lifetimes.
const states = new WeakMap();
export function beginLoading(target = document.body) {
    let state = states.get(target);
    if (!state) {
        const el = document.createElement('div');
        el.className = 'light-loading96' + (target === document.body ? ' global-loading96' : '');
        el.setAttribute('role', 'status');
        el.setAttribute('aria-label', 'Loading / Cargando');
        el.appendChild(document.createElement('span'));
        state = { count: 0, el, timer: setTimeout(() => target.appendChild(el), 200) };
        states.set(target, state);
    }
    state.count++;
    let ended = false;
    return () => {
        if (ended) return;
        ended = true;
        if (--state.count === 0) { clearTimeout(state.timer); state.el.remove(); states.delete(target); }
    };
}
