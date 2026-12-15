import { useSyncExternalStore } from 'react';

export type Route = { name: 'playbook' } | { name: 'editor'; id: string };

function parse(hash: string): Route {
  const m = /^#\/play\/([\w-]+)/.exec(hash);
  if (m) return { name: 'editor', id: m[1] };
  return { name: 'playbook' };
}

function subscribe(cb: () => void) {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => '');
  return parse(hash);
}

export function navigate(route: Route) {
  window.location.hash = route.name === 'editor' ? `#/play/${route.id}` : '#/';
}

export function hasExplicitRoute() {
  return window.location.hash.length > 2;
}
