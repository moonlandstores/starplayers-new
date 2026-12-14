// Static route modules only. No user data, game actions or API responses are cached.
export function createRouteLoader(loaders) {
  const modules = new Map();
  return function load(key) {
    if (!Object.prototype.hasOwnProperty.call(loaders, key)) {
      return Promise.reject(new Error('Unknown route: ' + key));
    }
    if (modules.has(key)) return modules.get(key);
    const task = Promise.resolve().then(loaders[key]);
    modules.set(key, task);
    task.catch(() => { if (modules.get(key) === task) modules.delete(key); });
    return task;
  };
}

export function scheduleRoutePreloads(keys, load, env = globalThis) {
  let stopped = false, index = 0, timer, idle;
  const canWarm = () => {
    const connection = env.navigator?.connection;
    return !env.document?.hidden && !connection?.saveData &&
      !['slow-2g', '2g', '3g'].includes(connection?.effectiveType);
  };
  function schedule(delay) {
    if (stopped || index >= keys.length) return;
    timer = env.setTimeout(() => {
      timer = undefined;
      if (stopped) return;
      if (!canWarm()) { schedule(2000); return; }
      if (typeof env.requestIdleCallback === 'function') {
        idle = env.requestIdleCallback(run, {timeout: 1200});
      } else run();
    }, delay);
  }
  function run() {
    idle = undefined;
    if (stopped) return;
    if (!canWarm()) { schedule(2000); return; }
    const key = keys[index++];
    Promise.resolve().then(() => { if (!stopped) return load(key); })
      .catch(() => {}).finally(() => schedule(300));
  }
  schedule(250);
  return () => {
    stopped = true;
    if (timer !== undefined) env.clearTimeout(timer);
    if (idle !== undefined) env.cancelIdleCallback?.(idle);
  };
}
