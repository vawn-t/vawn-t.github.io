(() => {
  const proof = document.getElementById('proof');
  const crosshair = document.getElementById('crosshair');
  const bluePlate = document.getElementById('blue-plate');
  const offset = document.getElementById('offset');
  const controls = document.getElementById('controls');
  const reset = document.getElementById('reset');
  const announcement = document.getElementById('announcement');
  const initial = { x: 28, y: -8 };
  let plate = initial;
  let drag = null;

  const signed = number => `${number < 0 ? '\u2212' : '+'}${String(Math.abs(number)).padStart(2, '0')}`;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, Math.round(value)));

  function position(x, y) {
    // Keep the registration mark on the proof at every offset.
    plate = { x: clamp(x, -96, 64), y: clamp(y, -80, 80) };
    bluePlate.setAttribute('transform', `translate(${plate.x - initial.x} ${plate.y - initial.y})`);
    offset.value = `X ${signed(plate.x)} Y ${signed(plate.y)}`;
  }

  function announce() {
    announcement.textContent = `Blue plate offset: X ${plate.x}, Y ${plate.y}`;
  }

  function toProof(event) {
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(proof.getScreenCTM().inverse());
  }

  crosshair.addEventListener('pointerdown', event => {
    if (drag || event.button !== 0) return;
    const start = toProof(event);
    drag = { id: event.pointerId, start, origin: plate };
    crosshair.setPointerCapture(event.pointerId);
  });

  crosshair.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const point = toProof(event);
    position(drag.origin.x + point.x - drag.start.x, drag.origin.y + point.y - drag.start.y);
  });

  function endDrag(event) {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    announce();
  }

  for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    crosshair.addEventListener(eventName, endDrag);
  }

  controls.addEventListener('click', event => {
    if (drag) return;
    const button = event.target.closest('button');
    if (!button) return;
    if (button === reset) position(initial.x, initial.y);
    else position(plate.x + Number(button.dataset.x), plate.y + Number(button.dataset.y));
    announce();
  });

  proof.classList.add('is-interactive');
  controls.hidden = false;
  document.getElementById('drag-note').hidden = false;
})();