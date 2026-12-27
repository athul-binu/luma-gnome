(() => {
  const form = document.getElementById('signup');
  const input = document.getElementById('signup-email');
  const submit = form.querySelector('button');
  const status = document.getElementById('signup-status');

  function message(state, text) {
    status.dataset.state = state;
    status.textContent = text;
  }

  // A static preview cannot accept personal data.
  if (location.protocol === 'file:') {
    const link = document.createElement('a');
    link.href = 'https://luma.athulbinu.dev/#early-access';
    link.textContent = 'Join on luma.athulbinu.dev ↗';
    status.append(link);
    return;
  }

  form.hidden = false;
  input.addEventListener('input', () => {
    input.removeAttribute('aria-invalid');
    message('', '');
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    input.readOnly = true;
    submit.textContent = 'Joining…';
    message('', '');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        headers: {'Content-Type':'application/json'},
        body: JSON.stringify({email:input.value}),
        credentials: 'omit',
        redirect: 'error',
        signal: controller.signal
      });
      if (response.status === 400) {
        input.setAttribute('aria-invalid', 'true');
        message('error', 'Check your email address and try again.');
        input.focus();
      } else if (response.status === 429) {
        message('error', 'Too many attempts. Try again in a minute.');
      } else if (response.ok && (await response.json()).ok === true) {
        form.reset();
        form.hidden = true;
        message('success', 'You’re on the list. Thanks for joining!');
        status.focus({preventScroll:true});
      } else {
        throw new Error('Signup unavailable');
      }
    } catch {
      message('error', 'We couldn’t confirm your signup. Please try again.');
    } finally {
      clearTimeout(timeout);
      submit.disabled = false;
      input.readOnly = false;
      submit.textContent = 'Join waitlist';
    }
  });
})();
