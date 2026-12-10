const board = document.getElementById('board');
const arena = document.getElementById('arena');
const zone = document.getElementById('paddle-zone');
const transport = document.getElementById('transport');
const boardTransport = document.getElementById('board-transport');
const scoreOutput = document.getElementById('score');
const livesOutput = document.getElementById('lives');
const status = document.getElementById('game-status');
const paddleNode = document.getElementById('paddle');
const ballNode = document.getElementById('ball');
const bricks = [...document.getElementById('bricks').children].map(node => {
  const { e: x, f: y } = node.transform.baseVal.getItem(0).matrix;
  const rect = node.querySelector('rect');
  return { node, x, y, w: rect.width.baseVal.value, h: rect.height.baseVal.value, intact: true };
});

const { width, height } = board.viewBox.baseVal;
const radius = ballNode.r.baseVal.value;
const paddleY = 353;
const halfPaddle = 50;
const keys = new Set();
let paddle = width / 2;
let ball = { x: paddle, y: paddleY - 18, vx: 0, vy: 0 };
let score = 0;
let lives = 3;
let mode = 'ready';
let pointer = null;
let raf = 0;
let previousTime = 0;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function render() {
  paddleNode.setAttribute('transform', `translate(${paddle - halfPaddle} ${paddleY})`);
  ballNode.setAttribute('cx', ball.x);
  ballNode.setAttribute('cy', ball.y);
}

function move(target) {
  paddle = clamp(target, halfPaddle, width - halfPaddle);
  if (mode === 'ready' || mode === 'serve') ball.x = paddle;
  render();
}

function setMode(next, message) {
  mode = next;
  if (mode !== 'playing') {
    cancelAnimationFrame(raf);
    keys.clear();
  }
  const label = { ready: 'Play a round', playing: 'Pause', paused: 'Resume', serve: 'Serve next ball', won: 'Play again', lost: 'Play again' }[mode];
  transport.textContent = label;
  boardTransport.textContent = mode === 'ready' ? 'Play' : label;
  boardTransport.hidden = mode === 'ready';
  status.textContent = message;
}

function showScore() {
  scoreOutput.value = String(score).padStart(4, '0');
  livesOutput.value = lives;
}

function reset() {
  score = 0;
  lives = 3;
  pointer = null;
  for (const brick of bricks) {
    brick.intact = true;
    brick.node.classList.remove('broken');
  }
  paddle = width / 2;
  ball = { x: paddle, y: paddleY - 18, vx: 0, vy: 0 };
  setMode('ready', 'Ready. Break all nine letters.');
  showScore();
  render();
}

function togglePlay() {
  if (mode === 'playing') {
    setMode('paused', 'Paused. Resume when you are ready.');
    return;
  }
  if (mode === 'lost' || mode === 'won') reset();
  if (mode !== 'paused') {
    ball.vx = lives % 2 ? 78 : -78;
    ball.vy = -285;
  }
  setMode('playing', 'In play. Keep the ball above the paddle.');
  previousTime = performance.now();
  raf = requestAnimationFrame(tick);
}

function loseBall() {
  lives -= 1;
  showScore();
  if (!lives) {
    setMode('lost', `Round over. Final score ${score}.`);
    return;
  }
  ball = { x: paddle, y: paddleY - 18, vx: 0, vy: 0 };
  setMode('serve', `Ball lost. ${lives} ${lives === 1 ? 'ball' : 'balls'} left.`);
}

function update(dt) {
  const direction = Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft'));
  paddle = clamp(paddle + direction * 445 * dt, halfPaddle, width - halfPaddle);
  const lastX = ball.x;
  const lastY = ball.y;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  if (ball.x <= radius || ball.x >= width - radius) {
    ball.x = clamp(ball.x, radius, width - radius);
    ball.vx *= -1;
  }
  if (ball.y <= radius) { ball.y = radius; ball.vy = Math.abs(ball.vy); }

  for (const brick of bricks) {
    if (!brick.intact) continue;
    const dx = ball.x - clamp(ball.x, brick.x, brick.x + brick.w);
    const dy = ball.y - clamp(ball.y, brick.y, brick.y + brick.h);
    if (dx * dx + dy * dy > radius * radius) continue;
    brick.intact = false;
    brick.node.classList.add('broken');
    score += 100;
    showScore();
    if (lastX <= brick.x - radius || lastX >= brick.x + brick.w + radius) ball.vx *= -1;
    else ball.vy *= -1;
    if (!bricks.some(item => item.intact)) setMode('won', `All letters broken. You win! Final score ${score}.`);
    break;
  }

  if (ball.vy > 0 && lastY + radius <= paddleY && ball.y + radius >= paddleY && Math.abs(ball.x - paddle) <= halfPaddle + radius) {
    const angle = clamp((ball.x - paddle) / halfPaddle, -1, 1) * 0.95;
    const speed = Math.min(440, Math.hypot(ball.vx, ball.vy) + 10);
    ball.y = paddleY - radius;
    ball.vx = speed * Math.sin(angle);
    ball.vy = -speed * Math.cos(angle);
  }
  if (ball.y > height + radius) loseBall();
}

function tick(now) {
  // Cap substeps so a low frame rate cannot skip a letter or the paddle.
  let elapsed = Math.min((now - previousTime) / 1000, 0.05);
  previousTime = now;
  while (elapsed > 0 && mode === 'playing') {
    const step = Math.min(elapsed, 1 / 120);
    update(step);
    elapsed -= step;
  }
  render();
  if (mode === 'playing') raf = requestAnimationFrame(tick);
}

for (const button of [transport, boardTransport]) {
  button.addEventListener('click', () => {
    togglePlay();
    if (mode === 'playing') arena.focus();
  });
}
document.getElementById('restart').addEventListener('click', reset);
for (const button of document.querySelectorAll('[data-move]')) {
  button.addEventListener('click', () => move(paddle + Number(button.dataset.move) * 54));
}

arena.addEventListener('keydown', event => {
  if (event.altKey || event.metaKey || event.ctrlKey) return;
  if (event.code === 'Space') {
    event.preventDefault();
    if (!event.repeat) togglePlay();
  } else if (event.key === 'Escape' && mode === 'playing') {
    togglePlay();
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    if (!event.repeat || mode !== 'playing') move(paddle + (event.key === 'ArrowLeft' ? -24 : 24));
    keys.add(event.key);
  }
});
arena.addEventListener('keyup', event => keys.delete(event.key));
arena.addEventListener('blur', () => keys.clear());

function drag(event) {
  if (event.pointerId !== pointer) return;
  const bounds = board.getBoundingClientRect();
  move((event.clientX - bounds.left) * width / bounds.width);
}
zone.addEventListener('pointerdown', event => {
  if (event.button !== 0 || pointer !== null) return;
  pointer = event.pointerId;
  zone.setPointerCapture(pointer);
  drag(event);
});
zone.addEventListener('pointermove', drag);
zone.addEventListener('lostpointercapture', event => {
  if (pointer === event.pointerId) pointer = null;
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && mode === 'playing') setMode('paused', 'Paused while away.');
});