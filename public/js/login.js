const loginForm = document.getElementById('login-form');
const loginButton = document.getElementById('login-button');
const loginError = document.getElementById('login-error');

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  loginError.hidden = true;
  loginButton.disabled = true;

  const formData = new FormData(loginForm);
  try {
    const response = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        nama: formData.get('nama'),
        password: formData.get('password')
      })
    });
    const result = await response.json();

    if (!response.ok) throw new Error(result.error || 'Login tidak berhasil.');
    window.location.assign('/dashboard');
  } catch (error) {
    loginError.textContent = error.message || 'Tidak dapat terhubung ke server.';
    loginError.hidden = false;
    loginButton.disabled = false;
  }
});
