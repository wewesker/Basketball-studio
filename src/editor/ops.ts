import type { Draft } from 'immer';
import { freeSpot, makePlayer, newStep, nextNumber } from '../model/factory';
import type { Action, Play, Selection, Step, TeamId, Vec } from '../model/types';
import { uid } from '../utils/id';
import { roundV } from '../utils/geom';

export function addPlayer(d: Draft<Play>, team: TeamId, pos?: Vec): string {
  const p = makePlayer(team, nextNumber(d as Play, team));
  d.players.push(p);
  d.initial[p.id] = roundV(pos ?? freeSpot(d as Play, team));
  return p.id;
}

/** Remove a player and everything that only makes sense with them. */
export function removePlayer(d: Draft<Play>, id: string) {
  const pos = d.initial[id];
  d.players = d.players.filter((p) => p.id !== id);
  delete d.initial[id];
  for (const s of d.steps) {
    s.actions = s.actions.filter((a) => {
      switch (a.kind) {
        case 'move':
        case 'dribble':
        case 'shot':
          return a.player !== id;
        case 'pass':
          return a.from !== id && a.to !== id;
        case 'screen':
          if (a.screener === id) return false;
          if (a.user === id) a.user = null;
          if (a.screener2 === id) a.screener2 = null;
          return true;
      }
    });
  }
  if (d.ball?.holder === id) d.ball = { holder: null, pos: pos ?? { x: 0, y: 0 } };
}

export function deleteSelection(d: Draft<Play>, sel: Selection, stepIndex: number): boolean {
  const step = d.steps[stepIndex];
  switch (sel.type) {
    case 'player':
      removePlayer(d, sel.id);
      return true;
    case 'ball':
      d.ball = null;
      for (const s of d.steps) s.actions = s.actions.filter((a) => a.kind !== 'pass' && a.kind !== 'shot' && a.kind !== 'dribble');
      return true;
    case 'action': {
      const n = step.actions.length;
      step.actions = step.actions.filter((a) => a.id !== sel.id);
      return step.actions.length !== n;
    }
    case 'drawing': {
      const n = step.drawings.length;
      step.drawings = step.drawings.filter((x) => x.id !== sel.id);
      return step.drawings.length !== n;
    }
  }
}

export function cloneStep(s: Step): Step {
  const c = structuredClone(JSON.parse(JSON.stringify(s))) as Step;
  c.id = uid('s_');
  c.actions = c.actions.map((a: Action) => ({ ...a, id: uid('a_') }));
  c.drawings = c.drawings.map((x) => ({ ...x, id: uid('d_') }));
  c.notes = c.notes.map((n) => ({ ...n, id: uid('n_') }));
  return c;
}

export function insertStep(d: Draft<Play>, after: number): number {
  const prev = d.steps[after];
  const s = newStep(`Этап ${d.steps.length + 1}`, prev?.duration ?? 2.5);
  d.steps.splice(after + 1, 0, s);
  return after + 1;
}

export function duplicateStep(d: Draft<Play>, index: number): number {
  const c = cloneStep(d.steps[index] as Step);
  c.title = `${c.title} (копия)`;
  d.steps.splice(index + 1, 0, c);
  return index + 1;
}

export function removeStep(d: Draft<Play>, index: number): number {
  if (d.steps.length <= 1) {
    d.steps[0].actions = [];
    d.steps[0].drawings = [];
    return 0;
  }
  d.steps.splice(index, 1);
  return Math.min(index, d.steps.length - 1);
}

export function moveStep(d: Draft<Play>, from: number, to: number): number {
  if (to < 0 || to >= d.steps.length || from === to) return from;
  const [s] = d.steps.splice(from, 1);
  d.steps.splice(to, 0, s);
  return to;
}

export function findAction(d: Play | Draft<Play>, stepIndex: number, id: string) {
  return d.steps[stepIndex]?.actions.find((a) => a.id === id);
}

export function findDrawing(d: Play | Draft<Play>, stepIndex: number, id: string) {
  return d.steps[stepIndex]?.drawings.find((a) => a.id === id);
}

/** Translate a drawing or the free points of an action path. */
export function translateObject(d: Draft<Play>, stepIndex: number, sel: Selection, delta: Vec) {
  const mv = (p: Vec) => {
    p.x += delta.x;
    p.y += delta.y;
  };
  if (sel.type === 'drawing') {
    const x = findDrawing(d, stepIndex, sel.id);
    if (!x) return;
    switch (x.kind) {
      case 'free':
      case 'line':
      case 'arrow':
        x.points.forEach(mv);
        break;
      case 'circle':
        mv(x.center);
        break;
      case 'rect':
        mv(x.a);
        mv(x.b);
        break;
      case 'text':
        mv(x.pos);
        break;
    }
  } else if (sel.type === 'action') {
    const a = findAction(d, stepIndex, sel.id);
    if (a && 'path' in a) a.path.slice(1).forEach(mv);
  }
}
