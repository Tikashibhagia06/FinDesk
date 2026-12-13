/* ==========================================================
   FinDesk - quotations.js
   Used by: quotations.html

   Smart Quotation Generator: pick a client and services, apply a
   discount, see a live professional preview, save, and print / save
   as PDF with the browser's print dialog (window.print()).

   Stored statuses: draft, sent, approved, rejected.
   "expired" is calculated (Business.getQuotationStatus).
   ========================================================== */

'use strict';

let editingQuotation = null;   // quotation being edited (null = creating a new one)
let linkedRequestId = null;    // request this quotation was started from (optional)

document.addEventListener('DOMContentLoaded', () => {
  if (!Auth.isLoggedIn()) return;

  renderClientSelect();
  bindQuotationEvents();
  resetBuilder();

  // requests.html "Quote" button links here: quotations.html?request=RQ-001
  const requestId = Utils.getParam('request');
  if (requestId) prefillFromRequest(requestId);

  renderQuotations();
});

function bindQuotationEvents() {
  const form = document.getElementById('quotation-form');
  form.addEventListener('submit', handleQuotationSubmit);

  // Update the preview whenever anything in the builder changes
  form.addEventListener('input', updatePreview);
  form.addEventListener('change', updatePreview);

  // Handle "Clear" ourselves so the hidden fields and preview reset too
  form.addEventListener('reset', (event) => {
    event.preventDefault();
    linkedRequestId = null;
    resetBuilder();
  });

  document.getElementById('print-quotation-btn').addEventListener('click', printQuotation);

  ['quotation-search', 'quotation-filter-status'].forEach((id) => {
    document.getElementById(id).addEventListener('input', renderQuotations);
  });

  document.getElementById('quotations-table-body').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    if (button.dataset.action === 'open') openQuotation(button.dataset.id);
    if (button.dataset.action === 'delete') confirmQuotationDelete(button.dataset.id);
  });
}

/* ---------- Builder form ---------- */
function renderClientSelect(selectedId = '') {
  const select = document.getElementById('quotation-client');
  const clients = Store.getAll('clients').sort((a, b) => a.name.localeCompare(b.name));

  select.innerHTML = '<option value="">Select a client</option>' + clients.map((client) =>
    `<option value="${Utils.escapeHtml(client.id)}">${Utils.escapeHtml(client.name)} (${Utils.escapeHtml(client.company)})</option>`
  ).join('');
  select.value = selectedId;
}

// selectedItems: [{serviceId, name, price}] already on the quotation.
// Shows active services plus any selected one (even if now inactive).
function renderServiceChecks(selectedItems = []) {
  const container = document.getElementById('quotation-services');
  const selectedIds = selectedItems.map((item) => item.serviceId);
  const services = Store.getAll('services').filter((s) => s.active || selectedIds.includes(s.id));

  container.innerHTML = services.map((service) => {
    const saved = selectedItems.find((item) => item.serviceId === service.id);
    const price = saved ? saved.price : service.price;   // keep the quoted price when editing
    return `
      <label class="check-item">
        <input type="checkbox" value="${Utils.escapeHtml(service.id)}"${saved ? ' checked' : ''}>
        ${Utils.escapeHtml(service.name)}
        <span class="check-item__price">${Utils.formatCurrency(price)}</span>
      </label>`;
  }).join('');
}

// Starts a fresh quotation
function resetBuilder() {
  editingQuotation = null;
  UI.clearErrors(document.getElementById('quotation-form'));

  document.getElementById('quotation-id').value = '';
  document.getElementById('quotation-number').value = Business.nextQuotationNumber();
  document.getElementById('quotation-client').value = '';
  document.getElementById('quotation-issue-date').value = Utils.todayISO();
  document.getElementById('quotation-valid-until').value = Utils.addDays(Utils.todayISO(), 30);
  document.getElementById('quotation-discount').value = 0;
  document.getElementById('quotation-status').value = 'draft';
  renderServiceChecks([]);
  updatePreview();
}

// Turns the ticked checkboxes into quotation line items
function getSelectedItems() {
  const ids = [...document.querySelectorAll('#quotation-services input:checked')].map((i) => i.value);

  return ids.map((serviceId) => {
    const saved = editingQuotation && editingQuotation.items.find((item) => item.serviceId === serviceId);
    if (saved) return { ...saved };   // keep the price that was quoted
    const service = Store.getById('services', serviceId);
    return { serviceId, name: service.name, price: service.price };
  });
}

function readBuilder() {
  const discountText = document.getElementById('quotation-discount').value.trim();
  return {
    id: document.getElementById('quotation-number').value,
    clientId: document.getElementById('quotation-client').value,
    items: getSelectedItems(),
    issueDate: document.getElementById('quotation-issue-date').value,
    validUntil: document.getElementById('quotation-valid-until').value,
    discountText,
    discountPercent: discountText === '' ? 0 : Number(discountText),
    status: document.getElementById('quotation-status').value
  };
}

/* ---------- Pre-fill from a service request ---------- */
function prefillFromRequest(requestId) {
  const request = Store.getById('requests', requestId);
  if (!request) {
    UI.toast(`Request ${requestId} was not found.`, 'error');
    return;
  }

  linkedRequestId = request.id;
  const items = request.serviceIds
    .map((id) => Store.getById('services', id))
    .filter(Boolean)
    .map((service) => ({ serviceId: service.id, name: service.name, price: service.price }));

  document.getElementById('quotation-client').value = request.clientId;
  renderServiceChecks(items);
  updatePreview();
  UI.toast(`Pre-filled from request ${request.id}.`);
}

/* ---------- Live preview ---------- */
function updatePreview() {
  const values = readBuilder();
  const client = Store.getById('clients', values.clientId);
  const totals = Business.calculateTotals(values.items.map((i) => i.price), values.discountPercent);

  document.getElementById('preview-number').textContent = values.id || '-';
  document.getElementById('preview-issue').textContent = Utils.formatDate(values.issueDate);
  document.getElementById('preview-valid').textContent = Utils.formatDate(values.validUntil);

  document.getElementById('preview-client').innerHTML = client
    ? `<strong>${Utils.escapeHtml(client.name)}</strong><br>
       ${Utils.escapeHtml(client.company)}<br>
       ${Utils.escapeHtml(client.address)}<br>
       ${Utils.escapeHtml(client.email)}`
    : '<strong>Select a client</strong>';

  document.getElementById('preview-items').innerHTML = values.items.length === 0
    ? '<tr><td colspan="2" class="text-muted">No services selected.</td></tr>'
    : values.items.map((item) => `
        <tr>
          <td>${Utils.escapeHtml(item.name)}</td>
          <td>${item.price.toLocaleString('en-US')}</td>
        </tr>`).join('');

  const percent = Number.isNaN(values.discountPercent) ? 0 : values.discountPercent;
  document.getElementById('preview-subtotal').textContent = totals.subtotal.toLocaleString('en-US');
  document.getElementById('preview-discount').textContent =
    `${percent}% (- ${totals.discountAmount.toLocaleString('en-US')})`;
  document.getElementById('preview-total').textContent = Utils.formatCurrency(totals.total);
}

/* ---------- Validate and save ---------- */
function validateQuotation(values) {
  let isValid = true;

  if (values.clientId === '' || !Store.getById('clients', values.clientId)) {
    UI.setError('quotation-client', 'Please select a client.');
    isValid = false;
  }
  if (values.items.length === 0) {
    UI.setError('quotation-services', 'Select at least one service.');
    isValid = false;
  }
  if (values.issueDate === '') {
    UI.setError('quotation-issue-date', 'Issue date is required.', 'quotation-issue-error');
    isValid = false;
  }
  if (values.validUntil === '') {
    UI.setError('quotation-valid-until', 'Valid until date is required.', 'quotation-valid-error');
    isValid = false;
  } else if (values.issueDate !== '' && values.validUntil < values.issueDate) {
    UI.setError('quotation-valid-until', 'Valid until cannot be before the issue date.', 'quotation-valid-error');
    isValid = false;
  }
  if (Number.isNaN(values.discountPercent) || values.discountPercent < 0 || values.discountPercent > 100) {
    UI.setError('quotation-discount', 'Discount must be between 0 and 100.');
    isValid = false;
  }
  return isValid;
}

function handleQuotationSubmit(event) {
  event.preventDefault();

  UI.clearErrors(event.target);
  const values = readBuilder();
  if (!validateQuotation(values)) return;

  const totals = Business.calculateTotals(values.items.map((i) => i.price), values.discountPercent);
  const clientName = Business.getClientName(values.clientId);

  const quotation = {
    id: values.id,
    clientId: values.clientId,
    requestId: editingQuotation ? editingQuotation.requestId || null : linkedRequestId,
    items: values.items,
    issueDate: values.issueDate,
    validUntil: values.validUntil,
    discountPercent: values.discountPercent,
    subtotal: totals.subtotal,
    discountAmount: totals.discountAmount,
    total: totals.total,
    status: values.status,
    createdAt: editingQuotation ? editingQuotation.createdAt : Utils.todayISO()
  };

  if (editingQuotation) {
    Store.update('quotations', quotation.id, quotation);
    if (editingQuotation.status !== quotation.status) {
      Activity.log('quotation_status', `Quotation ${quotation.id} marked ${quotation.status}`, quotation.clientId);
    } else {
      Activity.log('quotation_updated', `Quotation ${quotation.id} updated for ${clientName}`, quotation.clientId);
    }
    UI.toast('Quotation updated.');
  } else {
    // Make sure the number is unique (another tab may have used it)
    if (Store.getById('quotations', quotation.id)) quotation.id = Business.nextQuotationNumber();
    Store.add('quotations', quotation);
    Activity.log('quotation_generated', `Quotation ${quotation.id} generated for ${clientName}`, quotation.clientId);
    UI.toast(`Quotation ${quotation.id} saved.`);
  }

  syncRequestStatus(quotation);
  linkedRequestId = null;
  resetBuilder();
  renderQuotations();
  UI.refreshSidebar();
}

// If a "sent" quotation came from a pending request, move that request to "Quotation Sent"
function syncRequestStatus(quotation) {
  if (!quotation.requestId || quotation.status !== 'sent') return;
  const request = Store.getById('requests', quotation.requestId);
  if (request && Business.isPendingRequest(request)) {
    Store.update('requests', request.id, { status: 'Quotation Sent' });
    Activity.log('request_status', `Request ${request.id} status changed to Quotation Sent`, request.clientId);
  }
}

/* ---------- Open an existing quotation in the builder ---------- */
function openQuotation(quotationId) {
  const quotation = Store.getById('quotations', quotationId);
  if (!quotation) return;

  editingQuotation = quotation;
  UI.clearErrors(document.getElementById('quotation-form'));

  document.getElementById('quotation-id').value = quotation.id;
  document.getElementById('quotation-number').value = quotation.id;
  document.getElementById('quotation-client').value = quotation.clientId;
  document.getElementById('quotation-issue-date').value = quotation.issueDate;
  document.getElementById('quotation-valid-until').value = quotation.validUntil;
  document.getElementById('quotation-discount').value = quotation.discountPercent;
  document.getElementById('quotation-status').value = quotation.status;
  renderServiceChecks(quotation.items);
  updatePreview();

  window.scrollTo({ top: 0, behavior: 'smooth' });
  UI.toast(`Editing ${quotation.id}.`);
}

/* ---------- Print / save as PDF ---------- */
function printQuotation() {
  const values = readBuilder();
  if (values.clientId === '' || values.items.length === 0) {
    UI.toast('Choose a client and at least one service before printing.', 'error');
    return;
  }

  // The browser uses the page title as the default PDF file name
  const originalTitle = document.title;
  document.title = values.id;
  window.addEventListener('afterprint', () => { document.title = originalTitle; }, { once: true });
  window.print();
}

/* ---------- Quotations table ---------- */
function getVisibleQuotations() {
  const searchTerm = document.getElementById('quotation-search').value.trim().toLowerCase();
  const status = document.getElementById('quotation-filter-status').value;

  return Store.getAll('quotations')
    .filter((quotation) => {
      const searchable = `${quotation.id} ${Business.getClientName(quotation.clientId)}`.toLowerCase();
      return (searchTerm === '' || searchable.includes(searchTerm)) &&
        (status === 'all' || Business.getQuotationStatus(quotation) === status);
    })
    .sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.id.localeCompare(a.id));
}

function renderQuotations() {
  const tableBody = document.getElementById('quotations-table-body');
  const emptyMessage = document.getElementById('quotations-empty');
  const quotations = getVisibleQuotations();
  const canDelete = Auth.can('delete_records');

  tableBody.innerHTML = quotations.map((quotation) => {
    const id = Utils.escapeHtml(quotation.id);
    const expiring = Business.isNearingExpiry(quotation)
      ? ' <span class="badge badge--warning">Expiring soon</span>' : '';

    return `
      <tr>
        <td><strong>${id}</strong></td>
        <td>${Utils.escapeHtml(Business.getClientName(quotation.clientId))}</td>
        <td>${Utils.formatDate(quotation.issueDate)}</td>
        <td>${Utils.formatDate(quotation.validUntil)}${expiring}</td>
        <td>${quotation.total.toLocaleString('en-US')}</td>
        <td>${UI.statusBadge(Business.getQuotationStatus(quotation))}</td>
        <td>
          <div class="table__actions">
            <button type="button" class="btn btn--sm btn--outline" data-action="open" data-id="${id}">Open</button>
            ${canDelete ? `<button type="button" class="btn btn--sm btn--danger" data-action="delete" data-id="${id}">Delete</button>` : ''}
          </div>
        </td>
      </tr>`;
  }).join('');

  const hasAny = Store.getAll('quotations').length > 0;
  emptyMessage.textContent = hasAny
    ? 'No quotations match your filters.'
    : 'No quotations yet. Build one using the form above.';
  emptyMessage.classList.toggle('hidden', quotations.length > 0);
}

/* ---------- Delete ---------- */
function confirmQuotationDelete(quotationId) {
  if (!Auth.can('delete_records')) {
    UI.toast('Only administrators can delete quotations.', 'error');
    return;
  }
  const quotation = Store.getById('quotations', quotationId);
  if (!quotation) return;

  UI.confirmDelete({
    title: 'Delete quotation?',
    message: `Delete quotation ${quotationId}? This cannot be undone.`,
    onConfirm: () => {
      Store.remove('quotations', quotationId);
      Activity.log('quotation_deleted', `Quotation ${quotationId} deleted`, quotation.clientId);
      if (editingQuotation && editingQuotation.id === quotationId) resetBuilder();
      renderQuotations();
      UI.refreshSidebar();
      UI.toast('Quotation deleted.');
    }
  });
}