/* ==========================================================
   FinDesk - services.js
   Used by: services.html
   Everyone can view services. Only administrators can add,
   edit, activate/deactivate or delete (Auth.can('manage_services')).
   ========================================================== */

'use strict';

document.addEventListener('DOMContentLoaded', () => {
  if (!Auth.isLoggedIn()) return;

  bindServiceEvents();
  renderServices();
});

function bindServiceEvents() {
  document.getElementById('add-service-btn').addEventListener('click', () => openServiceForm());
  document.getElementById('service-form').addEventListener('submit', handleServiceSubmit);

  ['service-search', 'service-filter-status'].forEach((id) => {
    document.getElementById(id).addEventListener('input', renderServices);
  });

  // One listener for every row button (event delegation)
  document.getElementById('services-table-body').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;

    const serviceId = button.dataset.id;
    if (button.dataset.action === 'edit') openServiceForm(Store.getById('services', serviceId));
    if (button.dataset.action === 'toggle') toggleServiceStatus(serviceId);
    if (button.dataset.action === 'delete') confirmServiceDelete(serviceId);
  });
}

/* ---------- Table ---------- */
function getVisibleServices() {
  const searchTerm = document.getElementById('service-search').value.trim().toLowerCase();
  const status = document.getElementById('service-filter-status').value;

  return Store.getAll('services').filter((service) => {
    const matchesSearch = searchTerm === '' ||
      service.name.toLowerCase().includes(searchTerm) ||
      service.description.toLowerCase().includes(searchTerm);
    const matchesStatus = status === 'all' ||
      (status === 'active' && service.active) ||
      (status === 'inactive' && !service.active);
    return matchesSearch && matchesStatus;
  });
}

function renderServices() {
  const tableBody = document.getElementById('services-table-body');
  const emptyMessage = document.getElementById('services-empty');
  const services = getVisibleServices();
  const canManage = Auth.can('manage_services');

  tableBody.innerHTML = services.map((service) => {
    const id = Utils.escapeHtml(service.id);
    const actions = canManage ? `
      <div class="table__actions">
        <button type="button" class="btn btn--sm btn--outline" data-action="edit" data-id="${id}">Edit</button>
        <button type="button" class="btn btn--sm btn--outline" data-action="toggle" data-id="${id}">${service.active ? 'Deactivate' : 'Activate'}</button>
        <button type="button" class="btn btn--sm btn--danger" data-action="delete" data-id="${id}">Delete</button>
      </div>` : '<span class="text-muted">View only</span>';

    return `
      <tr>
        <td>${id}</td>
        <td><strong>${Utils.escapeHtml(service.name)}</strong></td>
        <td>${Utils.escapeHtml(service.description)}</td>
        <td>${service.price.toLocaleString('en-US')}</td>
        <td>${UI.statusBadge(service.active ? 'active' : 'inactive')}</td>
        <td>${actions}</td>
      </tr>`;
  }).join('');

  emptyMessage.classList.toggle('hidden', services.length > 0);
}

/* ---------- Add / edit form ---------- */
function openServiceForm(service = null) {
  if (!Auth.can('manage_services')) {
    UI.toast('Only administrators can manage services.', 'error');
    return;
  }

  const form = document.getElementById('service-form');
  UI.clearErrors(form);
  form.reset();

  document.getElementById('service-modal-title').textContent = service ? 'Edit service' : 'Add service';
  document.getElementById('service-id').value = service ? service.id : '';
  document.getElementById('service-name').value = service ? service.name : '';
  document.getElementById('service-description').value = service ? service.description : '';
  document.getElementById('service-price').value = service ? service.price : '';
  document.getElementById('service-status').value = service && !service.active ? 'inactive' : 'active';

  UI.openModal('service-modal');
  document.getElementById('service-name').focus();
}

function validateService(values) {
  let isValid = true;

  if (values.name === '') {
    UI.setError('service-name', 'Service name is required.');
    isValid = false;
  } else if (values.name.length < 2 || values.name.length > 60) {
    UI.setError('service-name', 'Name must be 2 to 60 characters.');
    isValid = false;
  } else {
    const duplicate = Store.getAll('services').some((service) =>
      service.name.toLowerCase() === values.name.toLowerCase() && service.id !== values.id
    );
    if (duplicate) {
      UI.setError('service-name', 'A service with this name already exists.');
      isValid = false;
    }
  }

  if (values.description === '') {
    UI.setError('service-description', 'Description is required.');
    isValid = false;
  } else if (values.description.length < 5 || values.description.length > 200) {
    UI.setError('service-description', 'Description must be 5 to 200 characters.');
    isValid = false;
  }

  if (values.priceText === '') {
    UI.setError('service-price', 'Price is required.');
    isValid = false;
  } else if (Number.isNaN(values.price) || values.price <= 0) {
    UI.setError('service-price', 'Price must be a number greater than 0.');
    isValid = false;
  } else if (values.price > 10000000) {
    UI.setError('service-price', 'Price cannot be more than 10,000,000.');
    isValid = false;
  }

  return isValid;
}

function handleServiceSubmit(event) {
  event.preventDefault();

  if (!Auth.can('manage_services')) return;

  const form = event.target;
  UI.clearErrors(form);

  const priceText = document.getElementById('service-price').value.trim();
  const values = {
    id: document.getElementById('service-id').value,
    name: document.getElementById('service-name').value.trim(),
    description: document.getElementById('service-description').value.trim(),
    priceText,
    price: Number(priceText),
    active: document.getElementById('service-status').value === 'active'
  };

  if (!validateService(values)) return;

  const details = {
    name: values.name,
    description: values.description,
    price: Math.round(values.price),
    active: values.active
  };

  if (values.id) {
    Store.update('services', values.id, details);
    Activity.log('service_updated', `Service ${details.name} updated`);
    UI.toast('Service updated.');
  } else {
    const newService = { id: Utils.nextId('SV', Store.getAll('services')), ...details };
    Store.add('services', newService);
    Activity.log('service_added', `Service ${newService.name} added`);
    UI.toast('Service added.');
  }

  UI.closeModal('service-modal');
  renderServices();
}

/* ---------- Activate / deactivate ---------- */
function toggleServiceStatus(serviceId) {
  if (!Auth.can('manage_services')) return;
  const service = Store.getById('services', serviceId);
  if (!service) return;

  Store.update('services', serviceId, { active: !service.active });
  Activity.log('service_updated', `Service ${service.name} ${service.active ? 'deactivated' : 'activated'}`);
  renderServices();
  UI.toast(`Service ${service.active ? 'deactivated' : 'activated'}.`);
}

/* ---------- Delete ---------- */
function confirmServiceDelete(serviceId) {
  if (!Auth.can('manage_services')) return;
  const service = Store.getById('services', serviceId);
  if (!service) return;

  // Rule: a service used by a request cannot be deleted (same idea as a SQL foreign key).
  const usedBy = Store.getAll('requests').filter((request) => request.serviceIds.includes(serviceId));
  if (usedBy.length > 0) {
    UI.toast(`"${service.name}" is used by ${usedBy.length} request(s). Deactivate it instead.`, 'error');
    return;
  }

  UI.confirmDelete({
    title: 'Delete service?',
    message: `Delete "${service.name}"? This cannot be undone.`,
    onConfirm: () => {
      Store.remove('services', serviceId);
      Activity.log('service_deleted', `Service ${service.name} deleted`);
      renderServices();
      UI.toast('Service deleted.');
    }
  });
}