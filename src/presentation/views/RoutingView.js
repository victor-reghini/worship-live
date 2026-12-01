import { byId } from '../utils/dom.js';

export class RoutingView {
  constructor({ onRoutingChange, onTestClick, onTestPad }) {
    this.routeSelect = byId('route');
    this.stemRouteSelect = byId('stemRoute');
    this.routingLabel = byId('routing');
    this.testClickBtn = byId('testC');
    this.testPadBtn = byId('testP');

    const notify = () => {
      this.updateLabel();
      onRoutingChange(this.getClickRoute(), this.getStemRoute());
    };

    this.routeSelect.addEventListener('change', notify);
    this.stemRouteSelect.addEventListener('change', notify);
    this.testClickBtn.addEventListener('click', onTestClick);
    this.testPadBtn.addEventListener('click', onTestPad);
    this.updateLabel();
  }

  getClickRoute() {
    return this.routeSelect.value;
  }

  getStemRoute() {
    return this.stemRouteSelect.value;
  }

  updateLabel() {
    const left = this.routeSelect.value === 'L';
    this.routingLabel.textContent = `Pad: ${left ? 'R — direita' : 'L — esquerda'}`;
  }

  syncLocks({ busy, hasEditor }) {
    this.routeSelect.disabled = Boolean(busy);
    this.stemRouteSelect.disabled = Boolean(busy);
    this.testClickBtn.disabled = Boolean(busy) || hasEditor;
    this.testPadBtn.disabled = Boolean(busy) || hasEditor;
  }
}
