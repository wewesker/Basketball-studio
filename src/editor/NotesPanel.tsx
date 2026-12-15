import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Segmented } from '../components/ui';
import type { Note } from '../model/types';
import { useEditor } from '../store/editor';
import { uid } from '../utils/id';

export default function NotesPanel() {
  const play = useEditor((s) => s.play)!;
  const stepIndex = useEditor((s) => s.stepIndex);
  const update = useEditor((s) => s.update);
  const [scope, setScope] = useState<'step' | 'play'>('step');
  const [draft, setDraft] = useState('');
  const notes: Note[] = scope === 'step' ? play.steps[stepIndex].notes : play.notes;

  const add = () => {
    const text = draft.trim();
    if (!text) return;
    const n: Note = { id: uid('n_'), text, createdAt: Date.now() };
    update((d) => {
      if (scope === 'step') d.steps[stepIndex].notes.push(n);
      else d.notes.push(n);
    });
    setDraft('');
  };
  const edit = (id: string, text: string) =>
    update((d) => {
      const list = scope === 'step' ? d.steps[stepIndex].notes : d.notes;
      const n = list.find((x) => x.id === id);
      if (n) n.text = text;
    }, { coalesce: `note-${id}` });
  const remove = (id: string) =>
    update((d) => {
      if (scope === 'step') d.steps[stepIndex].notes = d.steps[stepIndex].notes.filter((x) => x.id !== id);
      else d.notes = d.notes.filter((x) => x.id !== id);
    });

  return (
    <div className="space-y-3 p-3">
      <Segmented
        size="sm"
        value={scope}
        onChange={setScope}
        options={[
          { value: 'step', label: `Этап ${stepIndex + 1}` },
          { value: 'play', label: 'Вся комбинация' },
        ]}
      />
      <div className="flex gap-2">
        <textarea
          className="field min-h-[42px] flex-1 resize-none"
          rows={2}
          placeholder={scope === 'step' ? 'например, Поставь заслон снайперу' : 'например, Разыгрывающий начинает комбинацию'}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              add();
            }
          }}
          data-testid="note-input"
        />
        <button onClick={add} disabled={!draft.trim()} className="flex w-10 items-center justify-center rounded-lg bg-hoop text-ink disabled:opacity-40" aria-label="Добавить заметку" data-testid="note-add">
          <Plus size={18} />
        </button>
      </div>
      {notes.length === 0 ? (
        <p className="px-1 text-xs text-mute">Заметок пока нет. Они сохраняются вместе с комбинацией и попадают в PDF.</p>
      ) : (
        <ul className="space-y-2">
          {notes.map((n, i) => (
            <li key={n.id} className="group flex gap-2 rounded-lg bg-ink p-2 ring-1 ring-edge">
              <span className="mt-1 w-4 shrink-0 text-right font-cond text-sm font-bold text-hoop">{i + 1}</span>
              <textarea className="min-h-0 flex-1 resize-none bg-transparent text-sm outline-none" rows={Math.max(1, Math.ceil(n.text.length / 32))} value={n.text} onChange={(e) => edit(n.id, e.target.value)} aria-label={`Заметка ${i + 1}`} />
              <button onClick={() => remove(n.id)} aria-label="Удалить заметку" className="self-start p-1 text-mute opacity-70 hover:text-danger group-hover:opacity-100">
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
