import { METERS, NOTES } from '../../domain/constants/music.js';
import { formatSongKeyLabel } from '../../domain/entities/Song.js';
import { byId, createBtn, createEl } from '../utils/dom.js';

export class PlaylistView {
  constructor({
    onSelectSong,
    onPlaySong,
    onReorder,
    onSaveSong,
    onDeleteSong,
    onOpenEditor,
    onCancelEditor,
    onExportJson,
    onImportJsonFile,
    onOpenYoutubeImport,
  }) {
    this.songsEl = byId('songs');
    this.countEl = byId('count');
    this.addBtn = byId('add');
    this.exportBtn = byId('export');
    this.importBtn = byId('import');
    this.fileInput = byId('file');
    this.openYoutubeBtn = byId('openYoutubeImport');

    this.callbacks = {
      onSelectSong,
      onPlaySong,
      onReorder,
      onSaveSong,
      onDeleteSong,
      onOpenEditor,
      onCancelEditor,
    };

    this.drag = null;

    this.addBtn.addEventListener('click', () => this.callbacks.onOpenEditor(-1));
    this.exportBtn.addEventListener('click', onExportJson);
    this.importBtn.addEventListener('click', () => {
      if (onImportJsonFile.canImport && !onImportJsonFile.canImport()) return;
      this.fileInput.click();
    });
    this.fileInput.addEventListener('change', async () => {
      const file = this.fileInput.files?.[0];
      try {
        if (file) await onImportJsonFile.handleFile(file);
      } finally {
        this.fileInput.value = '';
      }
    });
    this.openYoutubeBtn.addEventListener('click', onOpenYoutubeImport);
  }

  focusEditor() {
    this.songsEl.querySelector('form input')?.focus();
  }

  render({ songs, selectedIndex, liveIndex, clickOn, padOn, switching, editLocked, editorIndex }) {
    this.songsEl.replaceChildren();
    this.countEl.textContent = `${songs.length} ${songs.length === 1 ? 'música' : 'músicas'}`;

    if (songs.length === 0 && editorIndex === null) {
      this.songsEl.append(createEl('div', {
        className: 'empty-playlist',
        text: 'Nenhuma música no repertório ainda. Importe do YouTube, adicione manualmente (+ Adicionar música) ou clique em "Carregar exemplos" no topo.',
      }));
    }

    songs.forEach((song, i) => {
      if (editorIndex === i) {
        this.songsEl.append(this._buildEditorForm(i, song, editLocked));
        return;
      }

      const isSelected = i === selectedIndex;
      const isPlaying = liveIndex === i && (clickOn || padOn);
      const row = createEl('div', {
        className: `songrow${isSelected ? ' selected' : ''}${isPlaying ? ' playing' : ''}`,
        dataset: { index: i },
      });

      const handle = createBtn('⠿', 'handle', null, {
        'aria-label': `Mover ${song.name}`,
      });
      handle.title = 'Arrastar para reordenar; Alt + setas para mover';
      handle.disabled = editLocked || editorIndex !== null;
      handle.addEventListener('pointerdown', (e) => this._startDrag(e, i, row, editLocked, editorIndex));
      handle.addEventListener('keydown', (e) => {
        if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
          e.preventDefault();
          const j = i + (e.key === 'ArrowUp' ? -1 : 1);
          if (j >= 0 && j < songs.length) {
            this.callbacks.onReorder(i, j, j > i);
            this.songsEl.querySelector(`.songrow[data-index="${j}"] .handle`)?.focus();
          }
        }
      });

      const detailText = `${formatSongKeyLabel(song)} · ${song.bpm} BPM · ${song.meter}`;
      const detailEl = createEl('small', { text: detailText });
      if (Array.isArray(song.stems) && song.stems.length) {
        detailEl.append(createEl('span', { className: 'song-badges' },
          createEl('span', { className: 'badge', text: `${song.stems.length} Stems` }),
        ));
      }
      if (song.chordSheet?.lines?.length || song.chordSheet?.timedLyrics?.length) {
        let badges = detailEl.querySelector('.song-badges');
        if (!badges) {
          badges = createEl('span', { className: 'song-badges' });
          detailEl.append(badges);
        }
        badges.append(createEl('span', { className: 'badge chord', text: 'Cifra' }));
      }

      const songBtn = createBtn(`${i + 1}. ${song.name}`, 'song', () => this.callbacks.onSelectSong(i));
      songBtn.disabled = clickOn || switching || editorIndex !== null;
      songBtn.append(detailEl);

      const playBtn = createBtn(
        isPlaying ? '■ Stop' : '▶ Play',
        `playSong${isPlaying ? ' active' : ''}`,
        () => this.callbacks.onPlaySong(i),
        { 'aria-label': `${isPlaying ? '■ Stop' : '▶ Play'} ${song.name}` },
      );
      playBtn.disabled = switching || editorIndex !== null;

      const editBtn = createBtn('✎', 'editSong', () => {
        if (!editLocked) this.callbacks.onOpenEditor(i);
      }, { 'aria-label': `Editar ${song.name}` });
      editBtn.title = 'Editar música';
      editBtn.disabled = editLocked || editorIndex !== null;

      row.append(handle, songBtn, playBtn, editBtn);
      this.songsEl.append(row);
    });

    if (editorIndex === -1) {
      this.songsEl.append(this._buildEditorForm(-1, { name: '', key: 'C', scale: 'major', bpm: '', meter: '4/4' }, editLocked));
    }

    this.addBtn.disabled = editLocked || editorIndex !== null;
    this.importBtn.disabled = editLocked || editorIndex !== null;
    this.openYoutubeBtn.disabled = editLocked || editorIndex !== null;
  }

  _buildEditorForm(index, song, editLocked) {
    const form = createEl('form', { className: 'editor' });
    const fields = createEl('div', { className: 'editFields' });

    const nameInput = createEl('input', {
      attrs: { name: 'name', maxlength: 160, required: '', placeholder: 'Nome da música' },
    });
    nameInput.value = song.name || '';

    const bpmInput = createEl('input', {
      type: 'number',
      attrs: { name: 'bpm', min: 30, max: 250, step: 'any', required: '', placeholder: 'BPM' },
    });
    bpmInput.value = song.bpm || '';

    const keySelect = createEl('select', { attrs: { name: 'key' } });
    for (const n of NOTES) keySelect.add(new Option(n, n));
    keySelect.value = song.key || 'C';

    const scaleSelect = createEl('select', { attrs: { name: 'scale' } });
    scaleSelect.add(new Option('Maior', 'major'));
    scaleSelect.add(new Option('Menor', 'minor'));
    scaleSelect.add(new Option('Neutro', 'neutral'));
    scaleSelect.value = song.scale || 'major';

    const meterSelect = createEl('select', { attrs: { name: 'meter' } });
    for (const m of METERS) meterSelect.add(new Option(m, m));
    meterSelect.value = song.meter || '4/4';

    fields.append(
      createEl('label', { text: 'Nome da música' }, nameInput),
      createEl('label', { text: 'BPM' }, bpmInput),
      createEl('label', { text: 'Tom' }, keySelect),
      createEl('label', { text: 'Modo' }, scaleSelect),
      createEl('label', { text: 'Compasso' }, meterSelect),
    );

    const errorEl = createEl('span', { className: 'editError', attrs: { role: 'alert' } });
    const actions = createEl('div', { className: 'editActions' }, errorEl);

    if (index >= 0) {
      actions.append(createBtn('Excluir', 'delete', () => {
        if (editLocked) return;
        if (!confirm(`Excluir ${song.name}?`)) return;
        this.callbacks.onDeleteSong(index);
      }));
    }

    actions.append(createBtn('Cancelar', '', () => this.callbacks.onCancelEditor()));
    const saveBtn = createEl('button', { type: 'submit', className: 'primary', text: 'Salvar' });
    actions.append(saveBtn);

    form.append(fields, actions);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (editLocked) return;
      const result = this.callbacks.onSaveSong(index, {
        name: nameInput.value,
        bpm: bpmInput.value,
        key: keySelect.value,
        scale: scaleSelect.value,
        meter: meterSelect.value,
      });
      if (result && !result.ok) {
        errorEl.textContent = result.error || 'Dados inválidos.';
      }
    });

    return form;
  }

  _clearDrag() {
    this.songsEl.querySelectorAll('.dragging,.dropBefore,.dropAfter').forEach((el) => {
      el.classList.remove('dragging', 'dropBefore', 'dropAfter');
    });
    this.drag = null;
  }

  _targetAt(x, y) {
    const row = document.elementFromPoint(x, y)?.closest('.songrow');
    if (!row) return null;
    const rect = row.getBoundingClientRect();
    return {
      row,
      index: Number(row.dataset.index),
      after: y > rect.top + rect.height / 2,
    };
  }

  _startDrag(e, index, row, editLocked, editorIndex) {
    if (editLocked || editorIndex !== null || e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    this.drag = { index, pointerId: e.pointerId, target: null };
    row.classList.add('dragging');

    handle.onpointermove = (ev) => {
      if (!this.drag) return;
      this.songsEl.querySelectorAll('.dropBefore,.dropAfter').forEach((el) => {
        el.classList.remove('dropBefore', 'dropAfter');
      });
      const t = this._targetAt(ev.clientX, ev.clientY);
      this.drag.target = t;
      if (t && t.index !== index) {
        t.row.classList.add(t.after ? 'dropAfter' : 'dropBefore');
      }
    };

    const finish = (ev) => {
      if (!this.drag) return;
      const t = this._targetAt(ev.clientX, ev.clientY) || this.drag.target;
      this._clearDrag();
      if (t) this.callbacks.onReorder(index, t.index, t.after);
    };

    handle.onpointerup = finish;
    handle.onpointercancel = () => this._clearDrag();
    handle.onlostpointercapture = () => this._clearDrag();
  }
}
