(() => {
  const entry = document.querySelector('.ask-vawn-entry');
  if (!entry) return;
  const form = entry.querySelector('form');
  const input = form.querySelector('input');
  const prompts = entry.querySelector('.ask-entry-prompts');
  const chatUrl = entry.querySelector('a').href;
  function openChat(text) {
    try { sessionStorage.setItem('ask-vawn:handoff', text); } catch { /* Chat still opens. */ }
    window.location.assign(chatUrl);
  }
  input.addEventListener('input', () => input.setCustomValidity(''));
  form.addEventListener('submit', event => {
    event.preventDefault();
    const text = input.value.trim().normalize('NFC');
    if (!text) return input.focus();
    if (Array.from(text).length > 280) {
      input.setCustomValidity('Use 280 characters or fewer.');
      return input.reportValidity();
    }
    openChat(text);
  });
  for (const prompt of prompts.querySelectorAll('button')) {
    prompt.addEventListener('click', () => openChat(prompt.textContent.trim()));
  }
  prompts.hidden = form.hidden = false;
})();
