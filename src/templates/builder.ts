import { newPlay, newStep } from '../model/factory';
import type { Action, CourtType, Play, ScreenType, Step, TeamId, Vec } from '../model/types';
import { defaultTiming } from '../scene/engine';
import { uid } from '../utils/id';

type T = { start?: number; end?: number };

/** Small DSL for authoring starter plays as real, editable data. */
export class PlayBuilder {
  play: Play;
  private pos = new Map<string, Vec>();
  private byName = new Map<string, string>();
  private stepPos = new Map<string, Vec>();
  private cur: Step;

  constructor(name: string, category: string, description: string, court: CourtType = 'half') {
    this.play = newPlay({ name, category, description });
    this.play.court.type = court;
    // Diagrams read best with the basket at the top for half court, sideways for full court.
    this.play.court.orientation = court === 'full' ? 'horizontal' : 'vertical';
    this.cur = this.play.steps[0];
  }

  private add(team: TeamId, number: string, x: number, y: number, label = '') {
    const id = uid('pl_');
    this.play.players.push({ id, team, number, label, size: 1 });
    this.play.initial[id] = { x, y };
    this.pos.set(id, { x, y });
    this.stepPos.set(id, { x, y });
    this.byName.set(team === 'A' ? number : 'x' + number, id);
    return this;
  }
  /** Offense player (Team A). */
  o(number: number | string, x: number, y: number, label = '') {
    return this.add('A', String(number), x, y, label);
  }
  /** Defender (Team B). Referenced as "x1", "x2"… */
  d(number: number | string, x: number, y: number, label = '') {
    return this.add('B', String(number), x, y, label);
  }
  id(name: string | number): string {
    const id = this.byName.get(String(name));
    if (!id) throw new Error(`Unknown player ${name}`);
    return id;
  }
  ball(holder: string | number) {
    const id = this.id(holder);
    this.play.ball = { holder: id, pos: { ...this.play.initial[id] } };
    return this;
  }
  teams(a: string, b: string) {
    this.play.teams.A.name = a;
    this.play.teams.B.name = b;
    return this;
  }

  step(title: string, duration = 2.5, description = '') {
    const first = this.play.steps.length === 1 && this.cur.actions.length === 0 && this.cur.title === 'Этап 1' && !this.cur.description;
    if (first) {
      this.cur.title = title;
      this.cur.duration = duration;
      this.cur.description = description;
    } else {
      // Commit last positions of the previous step.
      for (const [k, v] of this.stepPos) this.pos.set(k, v);
      this.cur = newStep(title, duration);
      this.cur.description = description;
      this.play.steps.push(this.cur);
    }
    return this;
  }

  private pathAction(kind: 'move' | 'dribble', who: string | number, pts: Vec[], t: T, curved?: boolean) {
    const id = this.id(who);
    const tm = { ...defaultTiming(this.cur, kind, id), ...t };
    const startPos = this.stepPos.get(id)!;
    const a: Action = { id: uid('a_'), kind, player: id, path: [startPos, ...pts], curved: curved ?? pts.length > 1, ...tm };
    this.cur.actions.push(a);
    this.stepPos.set(id, pts[pts.length - 1]);
    return this;
  }
  move(who: string | number, pts: [number, number][], t: T = {}, curved?: boolean) {
    return this.pathAction('move', who, pts.map(([x, y]) => ({ x, y })), t, curved);
  }
  dribble(who: string | number, pts: [number, number][], t: T = {}) {
    return this.pathAction('dribble', who, pts.map(([x, y]) => ({ x, y })), t);
  }
  pass(from: string | number, to: string | number, t: T = {}, bend: Vec | null = null) {
    const f = this.id(from);
    const r = this.id(to);
    this.cur.actions.push({ id: uid('a_'), kind: 'pass', from: f, to: r, bend, ...defaultTiming(this.cur, 'pass', f, r), ...t });
    return this;
  }
  shot(who: string | number, t: T = {}) {
    const id = this.id(who);
    this.cur.actions.push({ id: uid('a_'), kind: 'shot', player: id, ...defaultTiming(this.cur, 'shot', id), ...t });
    return this;
  }
  screen(type: ScreenType, screener: string | number, spot: [number, number] | null, user: string | number | null, t: T = {}, screener2?: string | number) {
    const id = this.id(screener);
    const startPos = this.stepPos.get(id)!;
    const path = spot ? [startPos, { x: spot[0], y: spot[1] }] : [startPos];
    this.cur.actions.push({
      id: uid('a_'),
      kind: 'screen',
      screenType: type,
      screener: id,
      screener2: screener2 !== undefined ? this.id(screener2) : null,
      user: user !== null ? this.id(user) : null,
      path,
      curved: false,
      angle: null,
      ...defaultTiming(this.cur, 'screen', id),
      ...t,
    });
    if (spot) this.stepPos.set(id, { x: spot[0], y: spot[1] });
    return this;
  }
  note(text: string, whole = false) {
    const n = { id: uid('n_'), text, createdAt: Date.now() };
    if (whole) this.play.notes.push(n);
    else this.cur.notes.push(n);
    return this;
  }
  build(templateId: string): Play {
    this.play.templateId = templateId;
    return this.play;
  }
}
