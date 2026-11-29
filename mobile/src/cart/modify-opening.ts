type Listener = () => void;

let opening = false;
let openingLabel = 'Opening cart…';
const listeners = new Set<Listener>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function isModifyOpening() {
  return opening;
}

export function modifyOpeningLabel() {
  return openingLabel;
}

export function setModifyOpening(next: boolean, label = 'Opening cart…') {
  opening = next;
  openingLabel = label;
  emit();
}

export function subscribeModifyOpening(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
