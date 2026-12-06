import { useSearchParams } from 'react-router-dom';

export function useSelectedItem<T extends { id: string }>(items: T[] | undefined) {
  const [params, setParams] = useSearchParams();
  const id = params.get('item');
  const item = id ? items?.find((candidate) => candidate.id === id) : undefined;
  function clear() {
    if (!id) return;
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete('item');
      return next;
    }, { replace: true });
  }
  return { item, clear };
}
