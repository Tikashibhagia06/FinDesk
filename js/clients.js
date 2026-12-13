/* ==========================================================
   FinDesk - clients.js
   Used by: clients.html

   Features: list, search, filter, sort, add, edit, view details
   with enquiry history, and delete with confirmation.

   Role rule: staff can add and edit clients. Only administrators
   can delete (Auth.can('delete_records')). This is a demo rule
   in the browser, not real security.
   ========================================================== */

'use strict';

document.addEventListener('DOMContentLoaded', () => {
  if (!Auth.isLoggedIn()) return;

  bindClientEvents();
  renderCompanyFilter();
  renderClients();

  // dashboard.html's "+ Add client" button links to clients.html?action=add
  if (Utils.getParam('action') === 'add') openClientForm();
});

/* ---------- Event listeners ---------- */
function bindClientEvents() {
  document.getElementById('add-client-btn').addEventListener('click', () => openClientForm());
  document.getElementById('client-form').addEventListener('submit', handleClientSubmit);

  // Re-draw the table whenever the search box or a dropdown changes
  ['client-search', 'client-filter-company', 'client-sort'].forEach((id) => {
    document.getElementById(id).addEventListener('input', renderClients);
  });

  // One listener on the table handles every row's buttons (event delegation)
  document.getElementById('clients-table-body').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;

    const clientId = button.dataset.id;
    if (button.dataset.action === 'view') openClientDetails(clientId);
    if (button.dataset.action === 'edit') openClientForm(Store.getById('clients', clientId));
    if (button.dataset.action === 'delete') confirmClientDelete(clientId);
  });
}

/* ---------- Filter dropdown ---------- */
function renderCompanyFilter() {
  const select = document.getElementById('client-filter-company');
  const selected = select.value;

  const companies = [...new Set(Store.getAll('clients').map((client) => client.company))]
    .sort((a, b) => a.localeCompare(b));

  select.innerHTML = '<option value="all">All companies</option>' +
    companies.map((company) =>
      `<option value="${Utils.escapeHtml(company)}">${Utils.escapeHtml(company)}</option>`
    ).join('');

  // Keep the user's choice if that company still exists
  select.value = companies.includes(selected) ? selected : 'all';
}

/* ---------- Search, filter and sort ---------- */
function getVisibleClients() {
  const searchTerm = document.getElementById('client-search').value.trim().toLowerCase();
  const company = document.getElementById('client-filter-company').value;
  const sortBy = document.getElementById('client-sort').value;

  const clients = Store.getAll('clients').filter((client) => {
    const matchesSearch = searchTerm === '' ||
      client.name.toLowerCase().includes(searchTerm) ||
      client.email.toLowerCase().includes(searchTerm);
    const matchesCompany = company === 'all' || client.company === company;
    return matchesSearch && matchesCompany;
  });

  clients.sort((a, b) => {
    if (sortBy === 'name') return a.name.localeCompare(b.name);
    if (sortBy === 'oldest') return a.registeredAt.localeCompare(b.registeredAt) || a.id.localeCompare(b.id);
    return b.registeredAt.localeCompare(a.registeredAt) || b.id.localeCompare(a.id);   // newest
  });

  return clients;
}

/* ---------- Table ---------- */
function renderClients() {
  const tableBody = document.getElementById('clients-table-body');
  const emptyMessage = document.getElementById('clients-empty');
  const clients = getVisibleClients();
  const canDelete = Auth.can('delete_records');

  tableBody.innerHTML = clients.map((client) => `
    <tr>
      <td>${Utils.escapeHtml(client.id)}</td>
      <td><strong>${Utils.escapeHtml(client.name)}</strong></td>
      <td>${Utils.escapeHtml(client.email)}</td>
      <td>${Utils.escapeHtml(client.phone)}</td>
      <td>${Utils.escapeHtml(client.company)}</td>
      <td>${Utils.formatDate(client.registeredAt)}</td>
      <td>
        <div class="table__actions">
          <button type="button" class="btn btn--sm btn--outline" data-action="view" data-id="${Utils.escapeHtml(client.id)}">View</button>
          <button type="button" class="btn btn--sm btn--outline" data-action="edit" data-id="${Utils.escapeHtml(client.id)}">Edit</button>
          ${canDelete ? `<button type="button" class="btn btn--sm btn--danger" data-action="delete" data-id="${Utils.escapeHtml(client.id)}">Delete</button>` : ''}
        </div>
      </td>
    </tr>`).join('');

  // Two different empty messages: no data at all, or no search match
  const hasAnyClients = Store.getAll('clients').length > 0;
  emptyMessage.textContent = hasAnyClients
    ? 'No clients match your search.'
    : 'No clients yet. Click "Add client" to create the first one.';
  emptyMessage.classList.toggle('hidden', clients.length > 0);
}

/* ---------- Add / edit form ---------- */

// Pass a client object to edit it, or nothing to add a new one
function openClientForm(client = null) {
  const form = document.getElementById('client-form');
  UI.clearErrors(form);
  form.reset();

  document.getElementById('client-modal-title').textContent = client ? 'Edit client' : 'Add client';
  document.getElementById('client-id').value = client ? client.id : '';
  document.getElementById('client-name').value = client ? client.name : '';
  document.getElementById('client-email').value = client ? client.email : '';
  document.getElementById('client-phone').value = client ? client.phone : '';
  document.getElementById('client-company').value = client ? client.company : '';
  document.getElementById('client-address').value = client ? client.address : '';

  UI.openModal('client-modal');
  document.getElementById('client-name').focus();
}

function readClientForm() {
  return {
    id: document.getElementById('client-id').value,
    name: document.getElementById('client-name').value.trim(),
    email: document.getElementById('client-email').value.trim(),
    phone: document.getElementById('client-phone').value.trim(),
    company: document.getElementById('client-company').value.trim(),
    address: document.getElementById('client-address').value.trim()
  };
}

// Shows a message under each invalid field. Returns true if everything is valid.
function validateClient(values) {
  let isValid = true;

  // Name: letters, spaces, dots, apostrophes and hyphens only
  if (values.name === '') {
    UI.setError('client-name', 'Full name is required.');
    isValid = false;
  } else if (values.name.length < 2 || values.name.length > 80) {
    UI.setError('client-name', 'Name must be 2 to 80 characters.');
    isValid = false;
  } else if (!/^[\p{L}\s.'-]+$/u.test(values.name)) {
    UI.setError('client-name', 'Name can only contain letters, spaces, dots, apostrophes and hyphens.');
    isValid = false;
  }

  // Email: required, valid format, and not used by another client
  if (values.email === '') {
    UI.setError('client-email', 'Email is required.');
    isValid = false;
  } else if (!Utils.isValidEmail(values.email)) {
    UI.setError('client-email', 'Enter a valid email address.');
    isValid = false;
  } else {
    const duplicate = Store.getAll('clients').some((client) =>
      client.email.toLowerCase() === values.email.toLowerCase() && client.id !== values.id
    );
    if (duplicate) {
      UI.setError('client-email', 'Another client already uses this email.');
      isValid = false;
    }
  }

  if (values.phone === '') {
    UI.setError('client-phone', 'Phone number is required.');
    isValid = false;
  } else if (!Utils.isValidPhone(values.phone)) {
    UI.setError('client-phone', 'Enter a valid phone number (7 to 15 digits).');
    isValid = false;
  }

  if (values.company === '') {
    UI.setError('client-company', 'Company name is required.');
    isValid = false;
  } else if (values.company.length < 2 || values.company.length > 80) {
    UI.setError('client-company', 'Company name must be 2 to 80 characters.');
    isValid = false;
  }

  if (values.address === '') {
    UI.setError('client-address', 'Address is required.');
    isValid = false;
  } else if (values.address.length < 5 || values.address.length > 200) {
    UI.setError('client-address', 'Address must be 5 to 200 characters.');
    isValid = false;
  }

  return isValid;
}

function handleClientSubmit(event) {
  event.preventDefault();   // stop the page from reloading

  const form = event.target;
  UI.clearErrors(form);

  const values = readClientForm();
  if (!validateClient(values)) return;

  const details = {
    name: values.name,
    email: values.email,
    phone: values.phone,
    company: values.company,
    address: values.address
  };

  if (values.id) {
    // Editing an existing client
    Store.update('clients', values.id, details);
    Activity.log('client_updated', `Client ${details.name} updated`, values.id);
    UI.toast('Client updated.');
  } else {
    // Adding a new client
    const newClient = {
      id: Utils.nextId('CL', Store.getAll('clients')),
      ...details,
      registeredAt: Utils.todayISO()
    };
    Store.add('clients', newClient);
    Activity.log('client_added', `Client ${newClient.name} added`, newClient.id);
    UI.toast('Client added.');
  }

  UI.closeModal('client-modal');
  renderCompanyFilter();
  renderClients();
}

/* ---------- Client details and enquiry history ---------- */
function openClientDetails(clientId) {
  const client = Store.getById('clients', clientId);
  if (!client) return;

  const requests = Store.getAll('requests').filter((r) => r.clientId === clientId);
  const quotations = Store.getAll('quotations').filter((q) => q.clientId === clientId);

  document.getElementById('client-detail-title').textContent = client.name;
  document.getElementById('client-detail-body').innerHTML = `
    <dl class="detail-list">
      <dt>Client ID</dt><dd>${Utils.escapeHtml(client.id)}</dd>
      <dt>Email</dt><dd>${Utils.escapeHtml(client.email)}</dd>
      <dt>Phone</dt><dd>${Utils.escapeHtml(client.phone)}</dd>
      <dt>Company</dt><dd>${Utils.escapeHtml(client.company)}</dd>
      <dt>Address</dt><dd>${Utils.escapeHtml(client.address)}</dd>
      <dt>Registered</dt><dd>${Utils.formatDate(client.registeredAt)}</dd>
      <dt>Requests</dt><dd>${requests.length}</dd>
      <dt>Quotations</dt><dd>${quotations.length}</dd>
    </dl>`;

  // Combine requests, quotations and the registration into one timeline
  const history = [
    ...requests.map((r) => ({
      date: r.createdAt,
      text: `Request ${r.id}: ${Business.getServiceNames(r.serviceIds)} (${r.status})`
    })),
    ...quotations.map((q) => ({
      date: q.issueDate,
      text: `Quotation ${q.id}: ${Utils.formatCurrency(q.total)} (${Business.getQuotationStatus(q)})`
    })),
    { date: client.registeredAt, text: 'Registered as a client' }
  ].sort((a, b) => b.date.localeCompare(a.date));   // newest first

  document.getElementById('client-history').innerHTML = history.map((item) => `
    <div class="timeline__item">
      <p class="timeline__text">${Utils.escapeHtml(item.text)}</p>
      <p class="timeline__time">${Utils.formatDate(item.date)}</p>
    </div>`).join('');

  UI.openModal('client-detail-modal');
}

/* ---------- Delete ---------- */
function confirmClientDelete(clientId) {
  const client = Store.getById('clients', clientId);
  if (!client) return;

  // The button is hidden for staff, but we check again in case it is called another way
  if (!Auth.can('delete_records')) {
    UI.toast('Only administrators can delete clients.', 'error');
    return;
  }

  const requestCount = Store.getAll('requests').filter((r) => r.clientId === clientId).length;
  const quotationCount = Store.getAll('quotations').filter((q) => q.clientId === clientId).length;

  let message = `Delete ${client.name}? This cannot be undone.`;
  if (requestCount > 0 || quotationCount > 0) {
    message += ` This will also delete ${requestCount} request(s) and ${quotationCount} quotation(s) linked to this client.`;
  }

  UI.confirmDelete({
    title: 'Delete client?',
    message,
    onConfirm: () => deleteClient(clientId)
  });
}

function deleteClient(clientId) {
  const client = Store.getById('clients', clientId);
  if (!client) return;

  // Remove the client's linked records first, so nothing points to a missing client
  Store.saveAll('requests', Store.getAll('requests').filter((r) => r.clientId !== clientId));
  Store.saveAll('quotations', Store.getAll('quotations').filter((q) => q.clientId !== clientId));
  Store.remove('clients', clientId);

  Activity.log('client_deleted', `Client ${client.name} deleted`);
  UI.refreshSidebar();   // pending count and notifications may have changed
  renderCompanyFilter();
  renderClients();
  UI.toast('Client deleted.');
}