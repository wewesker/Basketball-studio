import { Crosshair, Eye, EyeOff, Lock, LockOpen } from 'lucide-react';
import { IconButton, cx } from '../components/ui';
import { LAYER_IDS, LAYER_LABELS, type LayerId, type Play, layerOfAction, layerOfDrawing } from '../model/types';
import { useEditor } from '../store/editor';

function countLayer(play: Play, stepIndex: number, l: LayerId): number {
  const step = play.steps[stepIndex];
  switch (l) {
    case 'players':
      return play.players.length;
    case 'ball':
      return play.ball ? 1 : 0;
    case 'text':
      return step.drawings.filter((d) => layerOfDrawing(d) === 'text').length + play.players.filter((p) => p.label).length;
    case 'drawings':
      return step.drawings.filter((d) => layerOfDrawing(d) === 'drawings').length;
    default:
      return step.actions.filter((a) => layerOfAction(a) === l).length;
  }
}

/** LayerManager: visibility, locking and "select only in this layer". */
export default function LayersPanel() {
  const play = useEditor((s) => s.play)!;
  const stepIndex = useEditor((s) => s.stepIndex);
  const update = useEditor((s) => s.update);
  const filter = useEditor((s) => s.layerFilter);
  const setFilter = useEditor((s) => s.setLayerFilter);
  const select = useEditor((s) => s.select);

  const toggle = (l: LayerId, key: 'visible' | 'locked') => {
    update((d) => void (d.layers[l][key] = !d.layers[l][key]));
    if (key === 'locked' || key === 'visible') select(null);
  };

  return (
    <div className="p-3">
      <ul className="space-y-1">
        {LAYER_IDS.map((l) => {
          const st = play.layers[l];
          return (
            <li key={l} className={cx('flex items-center gap-1 rounded-lg px-2 py-1 ring-1', filter === l ? 'bg-hoop-soft ring-hoop' : 'ring-transparent hover:bg-raised')} data-testid={`layer-${l}`}>
              <span className={cx('flex-1 text-sm font-medium', !st.visible && 'text-dim line-through')}>{LAYER_LABELS[l]}</span>
              <span className="mr-1 font-cond text-sm tabular-nums text-mute">{countLayer(play, stepIndex, l)}</span>
              <IconButton label={filter === l ? 'Выбирать во всех слоях' : `Выбирать только в слое «${LAYER_LABELS[l]}»`} active={filter === l} onClick={() => setFilter(filter === l ? null : l)} className="h-8 w-8">
                <Crosshair size={15} />
              </IconButton>
              <IconButton label={st.visible ? `Скрыть слой «${LAYER_LABELS[l]}»` : `Показать слой «${LAYER_LABELS[l]}»`} onClick={() => toggle(l, 'visible')} className="h-8 w-8" data-testid={`layer-${l}-visible`}>
                {st.visible ? <Eye size={16} /> : <EyeOff size={16} className="text-dim" />}
              </IconButton>
              <IconButton label={st.locked ? `Разблокировать слой «${LAYER_LABELS[l]}»` : `Заблокировать слой «${LAYER_LABELS[l]}»`} onClick={() => toggle(l, 'locked')} className="h-8 w-8" data-testid={`layer-${l}-lock`}>
                {st.locked ? <Lock size={15} className="text-hoop" /> : <LockOpen size={15} className="text-mute" />}
              </IconButton>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 px-1 text-xs leading-relaxed text-mute">Заблокированные слои нельзя выбрать, сдвинуть или стереть. Скрытые слои не попадают в экспорт.</p>
    </div>
  );
}
