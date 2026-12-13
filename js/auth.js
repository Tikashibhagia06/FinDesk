/* ==========================================================
   FinDesk - auth.js
   Login page logic (used by login.html only).
   Session handling, logout and role checks are in main.js.

   SECURITY WARNING
   These accounts and passwords are written in plain text in a
   file anyone can read. This is a DEMONSTRATION LOGIN only.
   Production systems must verify passwords on a server, store
   them hashed (for example with bcrypt), and use secure sessions.
   ========================================================== */

'use strict';

const DEMO_USERS = [
  { name: 'Admin User', email: 'admin@findesk.demo', password: 'Admin@123', role: 'admin' },
  { name: 'Staff Member', email: 'staff@findesk.demo', password: 'Staff@123', role: 'staff' }
];

document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('login-form');
  if (!form) return;

  // Already signed in? Skip the login page.
  if (Auth.isLoggedIn()) {
    window.location.replace('dashboard.html');
    return;
  }

  form.addEventListener('submit', handleLogin);

  // Remove an error message as soon as the user starts fixing the field
  ['email', 'password'].forEach((fieldId) => {
    document.getElementById(fieldId).addEventListener('input', () => {
      document.getElementById(fieldId).classList.remove('is-invalid');
      document.getElementById(`${fieldId}-error`).textContent = '';
      document.getElementById('login-error').textContent = '';
    });
  });
});

// Checks the fields are filled in correctly. Returns true if valid.
function validateLoginFields(email, password) {
  let isValid = true;

  if (email === '') {
    UI.setError('email', 'Please enter your email address.');
    isValid = false;
  } else if (!Utils.isValidEmail(email)) {
    UI.setError('email', 'Please enter a valid email address.');
    isValid = false;
  }

  if (password === '') {
    UI.setError('password', 'Please enter your password.');
    isValid = false;
  } else if (password.length < 6) {
    UI.setError('password', 'Password must be at least 6 characters.');
    isValid = false;
  }

  return isValid;
}

function handleLogin(event) {
  event.preventDefault();   // stop the browser from reloading the page

  const form = event.target;
  UI.clearErrors(form);

  const email = document.getElementById('email').value.trim().toLowerCase();
  const password = document.getElementById('password').value;

  if (!validateLoginFields(email, password)) return;

  const matchingUser = DEMO_USERS.find(
    (user) => user.email === email && user.password === password
  );

  if (!matchingUser) {
    // One general message, so the page does not reveal which part was wrong
    document.getElementById('login-error').textContent = 'Invalid email or password.';
    return;
  }

  Auth.login(matchingUser);
  window.location.href = 'dashboard.html';
}