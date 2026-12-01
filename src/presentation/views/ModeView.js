import { byId } from '../utils/dom.js';

export class ModeView {
  constructor({ onSelectPlanned, onSelectFree, onFocusSetup, onStartBoth }) {
    this.plannedBtn = byId('planned');
    this.freeBtn = byId('free');
    this.freeBanner = byId('freeBanner');
    this.clickHint = byId('clickHint');
    this.padHint = byId('padHint');
    this.bothPanel = byId('bothPanel');
    this.bothStartBtn = byId('bothStart');
    this.freeClickStatus = byId('freeClickStatus');
    this.freePadStatus = byId('freePadStatus');
    this.freeNote = byId('freeNote');

    this.plannedBtn.addEventListener('click', onSelectPlanned);
    this.freeBtn.addEventListener('click', onSelectFree);
    byId('setupClick').addEventListener('click', () => onFocusSetup('bpm', 'clickPanel', false));
    byId('setupPad').addEventListener('click', () => onFocusSetup('keys', 'padPanel', false));
    byId('setupBoth').addEventListener('click', () => onFocusSetup('bpm', 'clickPanel', true));
    this.bothStartBtn.addEventListener('click', onStartBoth);
  }

  scrollToFreeBanner() {
    this.freeBanner.scrollIntoView({ block: 'nearest' });
  }

  focusSetup(inputId, panelId, showBoth) {
    this.bothPanel.hidden = !showBoth;
    byId(panelId)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const target = byId(inputId);
    if (!target) return;
    if (inputId === 'keys') {
      (target.querySelector('button.active') || target.querySelector('button'))?.focus();
    } else {
      (target.disabled ? byId('click') : target)?.focus();
    }
  }

  sync({ free, clickOn, padOn, switching, hasEditor, plannedEmpty, bpmValid }) {
    document.body.classList.toggle('free-mode', free);
    this.freeBanner.hidden = !free;
    this.clickHint.hidden = !free;
    this.padHint.hidden = !free;
    if (!free) this.bothPanel.hidden = true;

    this.plannedBtn.setAttribute('aria-pressed', String(!free));
    this.freeBtn.setAttribute('aria-pressed', String(free));
    this.plannedBtn.disabled = clickOn || switching || hasEditor;
    this.freeBtn.disabled = clickOn || switching || hasEditor;

    this.freeClickStatus.textContent = clickOn ? 'Click ativo' : 'Click parado';
    this.freePadStatus.textContent = padOn ? 'Pad ativo' : 'Pad parado';
    this.freeClickStatus.classList.toggle('on', clickOn);
    this.freePadStatus.classList.toggle('on', padOn);

    this.bothStartBtn.disabled = plannedEmpty || !bpmValid || switching || (clickOn && padOn);
    this.freeNote.textContent = clickOn
      ? 'Pare apenas o click para voltar ao repertório.'
      : 'Você pode voltar ao repertório mantendo o pad ativo.';
  }
}
