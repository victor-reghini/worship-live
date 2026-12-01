import { formatTimestamp } from '../../domain/entities/ChordSheet.js';
import { formatSongKeyLabel } from '../../domain/entities/Song.js';
import { byId, createEl } from '../utils/dom.js';

export class ChordSheetView {
  constructor({
    onTranspose,
    onApplyKeyToPad,
    onSaveEdit,
    onAlignLyrics,
    onCopy,
    onDownload,
    onSeekToTime,
    onAttachAudioFile,
  }) {
    this.panel = byId('chordSheetPanel');
    this.metaEl = byId('chordSheetMeta');
    this.activeChordEl = byId('activeChordSymbol');
    this.activeNotesEl = byId('activeChordNotes');
    this.linesEl = byId('chordLinesContainer');
    this.attachAudioBtn = byId('attachAudioToSongBtn');
    this.attachAudioInput = byId('attachAudioFileInput');

    this.editorBox = byId('chordEditorBox');
    this.editorTextarea = byId('chordEditorTextarea');
    this.lyricsBox = byId('lyricsAlignBox');
    this.lyricsTextarea = byId('lyricsPasteTextarea');

    this.callbacks = {
      onSaveEdit,
      onAlignLyrics,
      onSeekToTime,
      onAttachAudioFile,
    };

    this.currentSheet = null;
    this.lineElements = [];
    this.lastActiveIdx = -1;

    this.attachAudioBtn.addEventListener('click', () => {
      this.attachAudioInput.click();
    });
    this.attachAudioInput.addEventListener('change', async () => {
      const file = this.attachAudioInput.files?.[0];
      try {
        if (file) await this.callbacks.onAttachAudioFile?.(file);
      } finally {
        this.attachAudioInput.value = '';
      }
    });

    byId('transposeDown').addEventListener('click', () => onTranspose(-1));
    byId('transposeUp').addEventListener('click', () => onTranspose(1));
    byId('applyKeyToPad').addEventListener('click', onApplyKeyToPad);
    byId('copyChordSheet').addEventListener('click', onCopy);
    byId('downloadChordSheet').addEventListener('click', onDownload);

    byId('toggleChordEdit').addEventListener('click', () => {
      if (!this.currentSheet) return;
      this.lyricsBox.hidden = true;
      this.editorBox.hidden = !this.editorBox.hidden;
      if (!this.editorBox.hidden) {
        this.editorTextarea.value = this.currentSheet.rawText || '';
        this.editorTextarea.focus();
      }
    });

    byId('saveChordEdit').addEventListener('click', () => {
      this.callbacks.onSaveEdit(this.editorTextarea.value);
      this.editorBox.hidden = true;
    });

    byId('cancelChordEdit').addEventListener('click', () => {
      this.editorBox.hidden = true;
    });

    byId('toggleLyricsAlign').addEventListener('click', () => {
      this.editorBox.hidden = true;
      this.lyricsBox.hidden = !this.lyricsBox.hidden;
      if (!this.lyricsBox.hidden) {
        this.lyricsTextarea.focus();
      }
    });

    byId('applyLyricsAlign').addEventListener('click', () => {
      this.callbacks.onAlignLyrics(this.lyricsTextarea.value);
      this.lyricsBox.hidden = true;
    });

    byId('cancelLyricsAlign').addEventListener('click', () => {
      this.lyricsBox.hidden = true;
    });
  }

  isEditing() {
    return !this.editorBox.hidden || !this.lyricsBox.hidden;
  }

  render(song, hasAudioLoaded = false) {
    const sheet = song?.chordSheet;
    this.currentSheet = sheet || null;
    this.panel.hidden = !sheet;
    if (!sheet) {
      this.linesEl.replaceChildren();
      this.lineElements = [];
      this.attachAudioBtn.hidden = true;
      return;
    }

    this.attachAudioBtn.hidden = Boolean(hasAudioLoaded);
    this.editorBox.hidden = true;
    this.lyricsBox.hidden = true;

    const lyricsLabelMap = {
      'lrclib-synced': ' · Letra sincronizada (LRCLIB)',
      'lrclib-plain': ' · Letra (LRCLIB)',
      'youtube-captions': ' · Legenda (YouTube)',
      description: ' · Letra (Descrição)',
    };
    const lyricsBadge = lyricsLabelMap[song.source?.lyricsSource] || '';
    const keySuffix = song.source?.keyPending ? ' (tom aguardando áudio)' : '';
    this.metaEl.textContent = `${song.name} · Tom ${formatSongKeyLabel({ key: sheet.key, scale: sheet.scale })}${keySuffix} · ${sheet.meter} · ${sheet.bpm} BPM${lyricsBadge}`;

    this.linesEl.replaceChildren();
    this.lineElements = [];
    this.lastActiveIdx = -1;

    const lines = sheet.lines || [];
    if (!lines.length && !(sheet.timedLyrics || []).length) {
      this.linesEl.append(createEl('small', {
        text: 'Nenhum acorde detectado ainda. Clique em "Anexar áudio (MP3/WAV/M4A)" para analisar a música ou use "Editar cifra".',
      }));
      return;
    }

    // If timedLyrics arrived from YouTube without chords yet, display lyrics ready to sync
    const displayLines = lines.length
      ? lines
      : (sheet.timedLyrics || []).map((l) => ({
          time: l.time,
          endTime: l.endTime,
          chordsLine: '',
          lyricLine: l.text,
          tokens: [],
        }));

    displayLines.forEach((line, idx) => {
      const block = createEl('div', {
        className: 'chord-line-block',
        dataset: { index: idx },
        on: {
          click: () => {
            const firstToken = line.tokens?.[0];
            if (firstToken) {
              this._showChordNotes(firstToken.chord, firstToken.notes);
            }
            this.callbacks.onSeekToTime?.(line.time);
          },
        },
      });

      const top = createEl('div', { className: 'chord-line-top' },
        createEl('span', { className: 'chord-time', text: `[${formatTimestamp(line.time)}]` }),
        createEl('span', { className: 'chord-symbols', text: line.chordsLine || '' }),
      );
      block.append(top);

      if (line.lyricLine) {
        block.append(createEl('div', { className: 'chord-lyric', text: line.lyricLine }));
      }

      this.linesEl.append(block);
      this.lineElements.push({ block, line });
    });

    const firstChord = sheet.chords?.[0];
    if (firstChord) {
      this._showChordNotes(firstChord.chord, firstChord.notes);
    } else {
      this._showChordNotes('—', []);
    }
  }

  updateLiveTime(currentTime) {
    if (this.panel.hidden || !this.currentSheet) return;

    const chords = this.currentSheet.chords || [];
    let currentChord = null;
    for (let i = 0; i < chords.length; i++) {
      if (chords[i].time <= currentTime + 0.1) {
        currentChord = chords[i];
      } else {
        break;
      }
    }
    if (currentChord) {
      this._showChordNotes(currentChord.chord, currentChord.notes);
    }

    let activeLineIdx = -1;
    for (let i = 0; i < this.lineElements.length; i++) {
      const { line } = this.lineElements[i];
      if (line.time <= currentTime + 0.15) {
        activeLineIdx = i;
      } else {
        break;
      }
    }

    if (activeLineIdx !== this.lastActiveIdx) {
      if (this.lastActiveIdx >= 0 && this.lineElements[this.lastActiveIdx]) {
        this.lineElements[this.lastActiveIdx].block.classList.remove('active');
      }
      if (activeLineIdx >= 0 && this.lineElements[activeLineIdx]) {
        this.lineElements[activeLineIdx].block.classList.add('active');
      }
      this.lastActiveIdx = activeLineIdx;
    }
  }

  showLiveDetectedChord(chord, notes) {
    if (this.panel.hidden) return;
    this._showChordNotes(chord, notes);
  }

  _showChordNotes(chord, notes) {
    this.activeChordEl.textContent = chord || '—';
    this.activeNotesEl.textContent = Array.isArray(notes) && notes.length
      ? `Notas: ${notes.join(' · ')}`
      : 'Anexe um áudio ou clique em uma linha com cifra para visualizar as notas';
  }
}
