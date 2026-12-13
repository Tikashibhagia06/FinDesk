/* ==========================================================
   FinDesk - requests.js
   Used by: requests.html

   Features: list, search, filters, create, edit, quick status
   change, delete (admin), and Smart Service Recommendation.
   ========================================================== */

'use strict';

const REQUEST_STATUSES = ['New', 'Under Review', 'Quotation Sent', 'Approved', 'Rejected', 'Completed'];

/* ----------------------------------------------------------
   SMART SERVICE RECOMMENDATION - simple rules.
   Each business need points to one or more service NAMES.
   ---------------------------------------------------------- */
const NEED_RULES = [
  { id: 'online-presence', label: 'Online presence / website', services: ['Website Development', 'Email Hosting'] },
  { id: 'professional-email', label: 'Professional email', services: ['Email Hosting'] },
  { id: 'tech-help', label: 'Ongoing technical help', services: ['IT Support'] },
  { id: 'strategy', label: 'Strategy or process review', services: ['Business Consultation'] },
  { id: 'new-software', label: 'New software to install', services: ['Software Setup'] },
  { id: 'data-safety', label: 'Data safety and backups', services: ['Data Backup Solution', 'IT Support'] }
];

let recommendedServiceIds = [];

document.addEventListener('DOMContentLoaded', () => {
  if (!Auth.isLoggedIn()) return;

  bindRequestEvents();
  renderRequests();

  if (Utils.getParam('action') === 'add') openRequestForm();
});

function bindRequestEvents() {
  document.getElementById('add-request-btn').addEventListener('click', () => openRequestForm());
  document.getElementById('request-form').addEventListener('submit', handleRequestSubmit);

  ['request-search', 'request-filter-status', 'request-filter-priority'].forEach((id) => {
    document.getElementById(id).addEventListener('input', renderRequests);
  });

  // Table: Edit / Delete buttons and the quick status dropdown
  const tableBody = document.getElementById('requests-table-body');
  tableBody.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    if (button.dataset.action === 'edit') openRequestForm(Store.getById('requests', button.dataset.id));
    if (button.dataset.action === 'delete') confirmRequestDelete(button.dataset.id);
  });
  tableBody.addEventListener('change', (event) => {
    const select = event.target.closest('select[data-action="status"]');
    if (select) changeRequestStatus(select.dataset.id, select.value);
  });

  // Recommendation: tick needs -> show suggestions
  document.getElementById('need-options').addEventListener('change', updateRecommendation);
  document.getElementById('recommendation-box').addEventListener('click', (event) => {
    if (event.target.closest('#apply-recommendation-btn')) applyRecommendation();
  });
}

/* ---------- Search and filters ---------- */
function getVisibleRequests() {
  const searchTerm = document.getElementById('request-search').value.trim().toLowerCase();
  const status = document.getElementById('request-filter-status').value;
  const priority = document.getElementById('request-filter-priority').value;

  return Store.getAll('requests')
    .filter((request) => {
      const searchable = [
        request.id,
        request.description,
        Business.getClientName(request.clientId),
        Business.getServiceNames(request.serviceIds)
      ].join(' ').toLowerCase();

      return (searchTerm === '' || searchable.includes(searchTerm)) &&
        (status === 'all' || request.status === status) &&
        (priority === 'all' || request.priority === priority);
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

/* ---------- Table ---------- */
function renderRequests() {
  const tableBody = document.getElementById('requests-table-body');
  const emptyMessage = document.getElementById('requests-empty');
  const requests = getVisibleRequests();
  const canDelete = Auth.can('delete_records');

  tableBody.innerHTML = requests.map((request) => {
    const id = Utils.escapeHtml(request.id);
    const overdue = Business.isOverdueRequest(request)
      ? ' <span class="badge badge--danger">Overdue</span>' : '';
    const statusOptions = REQUEST_STATUSES.map((status) =>
      `<option value="${status}"${status === request.status ? ' selected' : ''}>${status}</option>`
    ).join('');

    return `
      <tr>
        <td>${id}</td>
        <td><strong>${Utils.escapeHtml(Business.getClientName(request.clientId))}</strong></td>
        <td>${Utils.escapeHtml(Business.getServiceNames(request.serviceIds))}</td>
        <td>${UI.statusBadge(request.priority)}</td>
        <td>
          <select class="form-control" data-action="status" data-id="${id}" aria-label="Status of ${id}">${statusOptions}</select>${overdue}
        </td>
        <td>${Utils.formatDate(request.createdAt)}</td>
        <td>
          <div class="table__actions">
            <button type="button" class="btn btn--sm btn--outline" data-action="edit" data-id="${id}">Edit</button>
            <a class="btn btn--sm btn--outline" href="quotations.html?request=${id}">Quote</a>
            ${canDelete ? `<button type="button" class="btn btn--sm btn--danger" data-action="delete" data-id="${id}">Delete</button>` : ''}
          </div>
        </td>
      </tr>`;
  }).join('');

  const hasAny = Store.getAll('requests').length > 0;
  emptyMessage.textContent = hasAny
    ? 'No requests match your filters.'
    : 'No requests yet. Click "New request" to create one.';
  emptyMessage.classList.toggle('hidden', requests.length > 0);
}

/* ---------- Quick status change ---------- */
function changeRequestStatus(requestId, newStatus) {
  const request = Store.getById('requests', requestId);
  if (!request || request.status === newStatus) return;

  Store.update('requests', requestId, { status: newStatus });
  Activity.log('request_status', `Request ${requestId} status changed to ${newStatus}`, request.clientId);
  UI.refreshSidebar();
  renderRequests();
  UI.toast(`Request ${requestId} is now "${newStatus}".`);
}

/* ---------- Form pieces ---------- */
function renderClientSelect(selectedId = '') {
  const select = document.getElementById('request-client');
  const clients = Store.getAll('clients').sort((a, b) => a.name.localeCompare(b.name));

  select.innerHTML = '<option value="">Select a client</option>' + clients.map((client) =>
    `<option value="${Utils.escapeHtml(client.id)}">${Utils.escapeHtml(client.name)} (${Utils.escapeHtml(client.company)})</option>`
  ).join('');
  select.value = selectedId;
}

// Shows active services, plus any inactive service already chosen on this request
function renderServiceChecks(selectedIds = []) {
  const container = document.getElementById('request-services');
  const services = Store.getAll('services').filter((s) => s.active || selectedIds.includes(s.id));

  container.innerHTML = services.map((service) => `
    <label class="check-item">
      <input type="checkbox" value="${Utils.escapeHtml(service.id)}"${selectedIds.includes(service.id) ? ' checked' : ''}>
      ${Utils.escapeHtml(service.name)}
      <span class="check-item__price">${Utils.formatCurrency(service.price)}</span>
    </label>`).join('');
}

function renderNeedOptions() {
  document.getElementById('need-options').innerHTML = NEED_RULES.map((need) => `
    <label class="check-item">
      <input type="checkbox" value="${need.id}"> ${Utils.escapeHtml(need.label)}
    </label>`).join('');
  recommendedServiceIds = [];
  document.getElementById('recommendation-box').classList.add('hidden');
}

function getCheckedValues(containerId) {
  return [...document.querySelectorAll(`#${containerId} input:checked`)].map((input) => input.value);
}

/* ---------- Smart recommendation ---------- */
function updateRecommendation() {
  const box = document.getElementById('recommendation-box');
  const chosenNeeds = getCheckedValues('need-options');

  if (chosenNeeds.length === 0) {
    recommendedServiceIds = [];
    box.classList.add('hidden');
    return;
  }

  // Collect the service names from every chosen need (a Set removes duplicates)
  const names = new Set();
  NEED_RULES.filter((need) => chosenNeeds.includes(need.id))
    .forEach((need) => need.services.forEach((name) => names.add(name)));

  // Only recommend services that exist and are active
  const matches = Store.getAll('services').filter((s) => s.active && names.has(s.name));
  recommendedServiceIds = matches.map((s) => s.id);

  box.classList.remove('hidden');
  box.innerHTML = matches.length === 0
    ? 'No active services match these needs.'
    : `<strong>Recommended:</strong> ${matches.map((s) => Utils.escapeHtml(s.name)).join(', ')}
       <br><button type="button" class="btn btn--sm btn--dark" id="apply-recommendation-btn">Select recommended services</button>`;
}

function applyRecommendation() {
  document.querySelectorAll('#request-services input').forEach((input) => {
    if (recommendedServiceIds.includes(input.value)) input.checked = true;
  });
}

/* ---------- Open the form ---------- */
function openRequestForm(request = null) {
  if (Store.getAll('clients').length === 0) {
    UI.toast('Add a client first, then create a request.', 'error');
    return;
  }

  const form = document.getElementById('request-form');
  UI.clearErrors(form);
  form.reset();

  document.getElementById('request-modal-title').textContent = request ? 'Edit service request' : 'New service request';
  document.getElementById('request-id').value = request ? request.id : '';
  renderClientSelect(request ? request.clientId : '');
  renderNeedOptions();
  renderServiceChecks(request ? request.serviceIds : []);
  document.getElementById('request-description').value = request ? request.description : '';
  document.getElementById('request-priority').value = request ? request.priority : 'Medium';
  document.getElementById('request-status').value = request ? request.status : 'New';

  UI.openModal('request-modal');
}

/* ---------- Validate and save ---------- */
function validateRequest(values) {
  let isValid = true;

  if (values.clientId === '' || !Store.getById('clients', values.clientId)) {
    UI.setError('request-client', 'Please select a client.');
    isValid = false;
  }
  if (values.serviceIds.length === 0) {
    UI.setError('request-services', 'Select at least one service.');
    isValid = false;
  }
  if (values.description === '') {
    UI.setError('request-description', 'Description is required.');
    isValid = false;
  } else if (values.description.length < 10 || values.description.length > 500) {
    UI.setError('request-description', 'Description must be 10 to 500 characters.');
    isValid = false;
  }
  if (!REQUEST_STATUSES.includes(values.status)) {
    isValid = false;
  }
  return isValid;
}

function handleRequestSubmit(event) {
  event.preventDefault();

  const form = event.target;
  UI.clearErrors(form);

  const values = {
    id: document.getElementById('request-id').value,
    clientId: document.getElementById('request-client').value,
    serviceIds: getCheckedValues('request-services'),
    description: document.getElementById('request-description').value.trim(),
    priority: document.getElementById('request-priority').value,
    status: document.getElementById('request-status').value
  };

  if (!validateRequest(values)) return;

  const clientName = Business.getClientName(values.clientId);
  const details = {
    clientId: values.clientId,
    serviceIds: values.serviceIds,
    description: values.description,
    priority: values.priority,
    status: values.status
  };

  if (values.id) {
    const before = Store.getById('requests', values.id);
    Store.update('requests', values.id, details);
    if (before && before.status !== values.status) {
      Activity.log('request_status', `Request ${values.id} status changed to ${values.status}`, values.clientId);
    } else {
      Activity.log('request_updated', `Request ${values.id} updated for ${clientName}`, values.clientId);
    }
    UI.toast('Request updated.');
  } else {
    const newRequest = {
      id: Utils.nextId('RQ', Store.getAll('requests')),
      ...details,
      createdAt: Utils.todayISO()
    };
    Store.add('requests', newRequest);
    Activity.log('request_created', `Service request ${newRequest.id} created for ${clientName}`, values.clientId);
    UI.toast('Request created.');
  }

  UI.closeModal('request-modal');
  UI.refreshSidebar();
  renderRequests();
}

/* ---------- Delete ---------- */
function confirmRequestDelete(requestId) {
  if (!Auth.can('delete_records')) {
    UI.toast('Only administrators can delete requests.', 'error');
    return;
  }
  const request = Store.getById('requests', requestId);
  if (!request) return;

  UI.confirmDelete({
    title: 'Delete request?',
    message: `Delete request ${requestId}? This cannot be undone.`,
    onConfirm: () => {
      Store.remove('requests', requestId);
      Activity.log('request_deleted', `Request ${requestId} deleted`, request.clientId);
      UI.refreshSidebar();
      renderRequests();
      UI.toast('Request deleted.');
    }
  });
}