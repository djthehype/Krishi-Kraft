import { useEffect, useState } from 'react';
import { api } from './api.js';

let cache = null;

/** The Punjab/Haryana district list (state, name, lat, lng), fetched once per page load. */
export function useDistricts() {
  const [districts, setDistricts] = useState(cache ?? []);
  useEffect(() => {
    if (cache) return;
    api.get('/hotspots/districts').then((d) => { cache = d.districts; setDistricts(d.districts); }).catch(() => {});
  }, []);
  return districts;
}

/** Runs `loader` on mount and whenever deps change; returns { data, error, loading, reload }. */
export function useLoad(loader, deps) {
  const [state, setState] = useState({ data: null, error: '', loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let ignore = false;
    setState((s) => ({ ...s, loading: true, error: '' }));
    loader().then(
      (data) => { if (!ignore) setState({ data, error: '', loading: false }); },
      (e) => { if (!ignore) setState({ data: null, error: e.message, loading: false }); },
    );
    return () => { ignore = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}
