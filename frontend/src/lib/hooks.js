import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

/** Chargement d'une ressource GET avec états loading / error / data. */
export function useFetch(path, deps = []) {
  const [state, setState] = useState({ data: null, loading: Boolean(path), error: null });
  const seq = useRef(0);
  // reload({ silent: true }) : rafraîchit les données sans réafficher l'écran de chargement
  const load = useCallback(async (opts) => {
    if (!path) return;
    const n = ++seq.current;
    if (!opts?.silent) setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await api.get(path);
      if (n === seq.current) setState({ data, loading: false, error: null });
    } catch (error) {
      if (n === seq.current) setState({ data: null, loading: false, error });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(() => {
    load();
  }, [load]);
  return { ...state, reload: load };
}

export function useDocumentTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} · Tekken Côte d'Ivoire` : "Tekken Côte d'Ivoire";
  }, [title]);
}
