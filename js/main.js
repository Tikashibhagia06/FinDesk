/* ==========================================================
   FinDesk - main.js
   Shared code loaded by EVERY page.

   Sections:
   1. Utils         - small helpers (dates, money, safe text)
   2. Business      - shared business rules (status, totals...)
   3. Store         - LocalStorage "database" + demo data
   4. Activity      - activity history log
   5. Auth          - demo session and roles
   6. Notifications - reminders calculated from the data
   7. UI            - toasts, modals, form errors, page layout
   8. Startup

   IMPORTANT: LocalStorage lives inside the browser. It is NOT
   connected to the MySQL database in database/findesk.sql.
   ========================================================== */

'use strict';

/* ----------------------------------------------------------
   1. UTILS
   ---------------------------------------------------------- */
const Utils = {
  // Stops user text from being treated as HTML (prevents script injection)
  escapeHtml(value) {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return String(value ?? '').replace(/[&<>"']/g, (char) => map[char]);
  },

  capitalize(text) {
    const value = String(text ?? '');
    return value.charAt(0).toUpperCase() + value.slice(1);
  },

  formatCurrency(amount) {
    return 'PKR ' + Number(amount || 0).toLocaleString('en-US');
  },

  pad(number, width = 2) {
    return String(number).padStart(width, '0');
  },

  // Date -> "2026-12-13" using the LOCAL date (not UTC)
  toISODate(date) {
    return `${date.getFullYear()}-${Utils.pad(date.getMonth() + 1)}-${Utils.pad(date.getDate())}`;
  },

  todayISO() {
    return Utils.toISODate(new Date());
  },

  // "2026-12-13" -> Date at local midnight
  parseDate(isoDate) {
    const [year, month, day] = isoDate.split('-').map(Number);
    return new Date(year, month - 1, day);
  },

  addDays(isoDate, days) {
    const date = Utils.parseDate(isoDate);
    date.setDate(date.getDate() + days);
    return Utils.toISODate(date);
  },

  // Whole days from one date to another (negative if "to" is earlier)
  daysBetween(fromIso, toIso) {
    const milliseconds = Utils.parseDate(toIso) - Utils.parseDate(fromIso);
    return Math.round(milliseconds / 86400000);
  },

  // "2026-12-13" (or a full timestamp) -> "13 Dec 2026"
  formatDate(value) {
    if (!value) return '-';
    const date = value.length > 10 ? new Date(value) : Utils.parseDate(value);
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  },

  // "3 hours ago" style text for activity timelines
  timeAgo(timestamp) {
    const seconds = Math.floor((Date.now() - new Date(timestamp).getTime()) / 1000);
    if (seconds < 60) return 'Just now';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
    return Utils.formatDate(timestamp);
  },

  // Next ID such as "CL-007": finds the highest number in the list and adds 1
  nextId(prefix, list, width = 3) {
    const highest = list.reduce((max, item) => {
      const number = parseInt(String(item.id).split('-').pop(), 10);
      return Number.isNaN(number) ? max : Math.max(max, number);
    }, 0);
    return `${prefix}-${Utils.pad(highest + 1, width)}`;
  },

  isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  },

  // Allows + digits spaces dashes brackets, with at least 7 digits
  isValidPhone(phone) {
    const digits = phone.replace(/\D/g, '');
    return /^\+?[0-9\s\-()]+$/.test(phone) && digits.length >= 7 && digits.length <= 15;
  },

  // Reads ?name=value from the page address
  getParam(name) {
    return new URLSearchParams(window.location.search).get(name);
  }
};

/* ----------------------------------------------------------
   2. BUSINESS RULES
   Kept in one place so every page uses the same logic.
   ---------------------------------------------------------- */
const Business = {
  PENDING_STATUSES: ['New', 'Under Review'],
  OVERDUE_AFTER_DAYS: 7,     // a pending request older than this is "overdue"
  EXPIRY_WARNING_DAYS: 5,    // warn when a quotation expires within this many days

  isPendingRequest(request) {
    return Business.PENDING_STATUSES.includes(request.status);
  },

  isOverdueRequest(request) {
    return Business.isPendingRequest(request) &&
      Utils.daysBetween(request.createdAt, Utils.todayISO()) > Business.OVERDUE_AFTER_DAYS;
  },

  // Stored statuses: draft, sent, approved, rejected.
  // "expired" is worked out: a draft or sent quotation past its valid-until date.
  getQuotationStatus(quotation) {
    const open = quotation.status === 'draft' || quotation.status === 'sent';
    if (open && quotation.validUntil < Utils.todayISO()) return 'expired';
    return quotation.status;
  },

  isNearingExpiry(quotation) {
    const open = quotation.status === 'draft' || quotation.status === 'sent';
    if (!open) return false;
    const daysLeft = Utils.daysBetween(Utils.todayISO(), quotation.validUntil);
    return daysLeft >= 0 && daysLeft <= Business.EXPIRY_WARNING_DAYS;
  },

  // prices: array of numbers, discountPercent: 0 to 100
  calculateTotals(prices, discountPercent) {
    const subtotal = prices.reduce((sum, price) => sum + Number(price || 0), 0);
    const percent = Math.min(Math.max(Number(discountPercent) || 0, 0), 100);
    const discountAmount = Math.round((subtotal * percent) / 100);
    return { subtotal, discountAmount, total: subtotal - discountAmount };
  },

  // Quotation numbers look like QT-2026-0007
  nextQuotationNumber() {
    const prefix = `QT-${new Date().getFullYear()}-`;
    const thisYear = Store.getAll('quotations').filter((q) => q.id.startsWith(prefix));
    return Utils.nextId(prefix.slice(0, -1), thisYear, 4);
  },

  getClientName(clientId) {
    const client = Store.getById('clients', clientId);
    return client ? client.name : 'Unknown client';
  },

  getServiceNames(serviceIds) {
    return serviceIds
      .map((id) => Store.getById('services', id))
      .filter(Boolean)
      .map((service) => service.name)
      .join(', ');
  }
};

/* ----------------------------------------------------------
   3. STORE - LocalStorage "database"
   Each collection (clients, services...) is saved as a JSON array.
   ---------------------------------------------------------- */

// Builds fictional demo records. Dates are relative to today.
function buildDemoData() {
  const today = Utils.todayISO();
  const day = (offset) => Utils.addDays(today, offset);
  const stamp = (offset, hour, minute) => {
    const date = Utils.parseDate(day(offset));
    date.setHours(hour, minute, 0, 0);
    return date.toISOString();
  };

  const clients = [
    { id: 'CL-001', name: 'Ayesha Khan', email: 'ayesha.khan@brightpath.example', phone: '+92 300 1234501', company: 'BrightPath Traders', address: 'Office 12, Clifton Block 5, Karachi', registeredAt: day(-210) },
    { id: 'CL-002', name: 'Hamza Siddiqui', email: 'hamza@nexora.example', phone: '+92 301 1234502', company: 'Nexora Logistics', address: 'Plot 8, Korangi Industrial Area, Karachi', registeredAt: day(-180) },
    { id: 'CL-003', name: 'Sana Malik', email: 'sana.malik@greenleaf.example', phone: '+92 302 1234503', company: 'GreenLeaf Organics', address: 'Street 14, DHA Phase 6, Karachi', registeredAt: day(-140) },
    { id: 'CL-004', name: 'Bilal Ahmed', email: 'bilal@harborview.example', phone: '+92 303 1234504', company: 'HarborView Clinic', address: 'Block 13-D, Gulshan-e-Iqbal, Karachi', registeredAt: day(-95) },
    { id: 'CL-005', name: 'Fatima Zahra', email: 'fatima@craftnest.example', phone: '+92 304 1234505', company: 'CraftNest Studio', address: 'Shop 5, Saddar, Karachi', registeredAt: day(-60) },
    { id: 'CL-006', name: 'Usman Raza', email: 'usman@riverstone.example', phone: '+92 305 1234506', company: 'Riverstone Builders', address: 'House 21, PECHS Block 2, Karachi', registeredAt: day(-25) }
  ];

  const services = [
    { id: 'SV-001', name: 'Website Development', description: 'Custom responsive business website with contact forms.', price: 85000, active: true },
    { id: 'SV-002', name: 'IT Support', description: 'Monthly on-site and remote IT support.', price: 25000, active: true },
    { id: 'SV-003', name: 'Email Hosting', description: 'Business email with a custom domain, per year.', price: 12000, active: true },
    { id: 'SV-004', name: 'Business Consultation', description: 'Strategy and process review session.', price: 18000, active: true },
    { id: 'SV-005', name: 'Software Setup', description: 'Installation and configuration of business software.', price: 30000, active: true },
    { id: 'SV-006', name: 'Data Backup Solution', description: 'Scheduled cloud backups with monthly restore tests.', price: 15000, active: false }
  ];

  const requests = [
    { id: 'RQ-001', clientId: 'CL-001', serviceIds: ['SV-001', 'SV-003'], description: 'Needs a company website with branded email.', priority: 'High', status: 'Quotation Sent', createdAt: day(-40) },
    { id: 'RQ-002', clientId: 'CL-002', serviceIds: ['SV-002'], description: 'Monthly IT support for the warehouse office.', priority: 'Medium', status: 'Approved', createdAt: day(-35) },
    { id: 'RQ-003', clientId: 'CL-003', serviceIds: ['SV-004', 'SV-005'], description: 'Review the ordering process and set up inventory software.', priority: 'Medium', status: 'Completed', createdAt: day(-28) },
    { id: 'RQ-004', clientId: 'CL-004', serviceIds: ['SV-003', 'SV-002'], description: 'Secure email and support for clinic staff.', priority: 'High', status: 'Under Review', createdAt: day(-12) },
    { id: 'RQ-005', clientId: 'CL-005', serviceIds: ['SV-001'], description: 'Portfolio website for the studio.', priority: 'Medium', status: 'New', createdAt: day(-9) },
    { id: 'RQ-006', clientId: 'CL-006', serviceIds: ['SV-004'], description: 'Consultation on project tracking workflow.', priority: 'Low', status: 'New', createdAt: day(-3) },
    { id: 'RQ-007', clientId: 'CL-001', serviceIds: ['SV-005'], description: 'Accounting software installation.', priority: 'Medium', status: 'Rejected', createdAt: day(-20) },
    { id: 'RQ-008', clientId: 'CL-002', serviceIds: ['SV-001', 'SV-004'], description: 'Customer tracking website plus planning session.', priority: 'High', status: 'Quotation Sent', createdAt: day(-6) }
  ];

  // Quotations are listed oldest first; the order gives each its number.
  const quotationPlan = [
    ['CL-003', ['SV-005', 'SV-004'], -135, 30, 5, 'approved'],
    ['CL-002', ['SV-002'], -100, 30, 0, 'approved'],
    ['CL-004', ['SV-003', 'SV-004'], -75, 30, 10, 'approved'],
    ['CL-004', ['SV-002'], -60, 30, 0, 'sent'],      // becomes "expired"
    ['CL-002', ['SV-002', 'SV-003'], -33, 30, 0, 'approved'],
    ['CL-001', ['SV-001', 'SV-003'], -27, 30, 0, 'sent'],   // expires in about 3 days
    ['CL-001', ['SV-005'], -22, 30, 0, 'rejected'],
    ['CL-002', ['SV-001', 'SV-004'], -5, 30, 5, 'sent'],
    ['CL-006', ['SV-004'], -2, 14, 0, 'draft']
  ];

  const quotations = quotationPlan.map((plan, index) => {
    const [clientId, serviceIds, issueOffset, validDays, discountPercent, status] = plan;
    const items = serviceIds.map((serviceId) => {
      const service = services.find((s) => s.id === serviceId);
      return { serviceId: service.id, name: service.name, price: service.price };
    });
    const totals = Business.calculateTotals(items.map((item) => item.price), discountPercent);
    const issueDate = day(issueOffset);
    return {
      id: `QT-${issueDate.slice(0, 4)}-${Utils.pad(index + 1, 4)}`,
      clientId,
      items,
      issueDate,
      validUntil: Utils.addDays(issueDate, validDays),
      discountPercent,
      subtotal: totals.subtotal,
      discountAmount: totals.discountAmount,
      total: totals.total,
      status,
      createdAt: issueDate
    };
  });

  // Newest first
  const activities = [
    { type: 'quotation_generated', message: `Quotation ${quotations[8].id} generated for Usman Raza`, clientId: 'CL-006', timestamp: stamp(-2, 11, 20) },
    { type: 'request_created', message: 'Service request RQ-006 created for Usman Raza', clientId: 'CL-006', timestamp: stamp(-3, 9, 45) },
    { type: 'quotation_generated', message: `Quotation ${quotations[7].id} generated for Hamza Siddiqui`, clientId: 'CL-002', timestamp: stamp(-5, 15, 10) },
    { type: 'request_created', message: 'Service request RQ-008 created for Hamza Siddiqui', clientId: 'CL-002', timestamp: stamp(-6, 10, 30) },
    { type: 'request_created', message: 'Service request RQ-005 created for Fatima Zahra', clientId: 'CL-005', timestamp: stamp(-9, 14, 0) },
    { type: 'request_status', message: 'Request RQ-004 status changed to Under Review', clientId: 'CL-004', timestamp: stamp(-12, 12, 15) },
    { type: 'client_added', message: 'Client Usman Raza added', clientId: 'CL-006', timestamp: stamp(-25, 16, 40) },
    { type: 'quotation_generated', message: `Quotation ${quotations[5].id} generated for Ayesha Khan`, clientId: 'CL-001', timestamp: stamp(-27, 13, 5) },
    { type: 'request_status', message: 'Request RQ-003 status changed to Completed', clientId: 'CL-003', timestamp: stamp(-28, 17, 20) },
    { type: 'client_added', message: 'Client Fatima Zahra added', clientId: 'CL-005', timestamp: stamp(-60, 10, 0) }
  ].map((entry, index) => ({ id: `AC-${Utils.pad(index + 1, 4)}`, ...entry }));

  return { clients, services, requests, quotations, activities, read_notifications: [] };
}

const Store = {
  PREFIX: 'findesk_',
  memoryFallback: {},   // used only if the browser blocks LocalStorage

  getRaw(key) {
    try {
      return localStorage.getItem(Store.PREFIX + key);
    } catch (error) {
      return Store.memoryFallback[key] ?? null;
    }
  },

  setRaw(key, value) {
    try {
      localStorage.setItem(Store.PREFIX + key, value);
    } catch (error) {
      Store.memoryFallback[key] = value;
    }
  },

  removeRaw(key) {
    try {
      localStorage.removeItem(Store.PREFIX + key);
    } catch (error) {
      delete Store.memoryFallback[key];
    }
  },

  // Returns a fresh array each time, so changing it never edits saved data by accident
  getAll(name) {
    const raw = Store.getRaw(name);
    if (!raw) return [];
    try {
      return JSON.parse(raw);
    } catch (error) {
      console.error(`FinDesk: saved "${name}" data could not be read.`, error);
      return [];
    }
  },

  saveAll(name, list) {
    Store.setRaw(name, JSON.stringify(list));
  },

  getById(name, id) {
    return Store.getAll(name).find((item) => item.id === id) || null;
  },

  add(name, item) {
    const list = Store.getAll(name);
    list.push(item);
    Store.saveAll(name, list);
    return item;
  },

  update(name, id, changes) {
    const list = Store.getAll(name);
    const index = list.findIndex((item) => item.id === id);
    if (index === -1) return null;
    list[index] = { ...list[index], ...changes };
    Store.saveAll(name, list);
    return list[index];
  },

  remove(name, id) {
    const list = Store.getAll(name);
    const remaining = list.filter((item) => item.id !== id);
    Store.saveAll(name, remaining);
    return remaining.length !== list.length;
  },

  // Fills the demo data the first time the app opens
  seedIfEmpty() {
    if (Store.getRaw('seeded')) return;
    const data = buildDemoData();
    Object.keys(data).forEach((name) => Store.saveAll(name, data[name]));
    Store.setRaw('seeded', 'yes');
  },

  // Throws away all changes and restores the original demo data
  resetDemoData() {
    ['clients', 'services', 'requests', 'quotations', 'activities', 'read_notifications', 'seeded']
      .forEach(Store.removeRaw);
    Store.seedIfEmpty();
  }
};

/* ----------------------------------------------------------
   4. ACTIVITY HISTORY
   types: client_added, client_updated, client_deleted,
          request_created, request_status, quotation_generated, ...
   ---------------------------------------------------------- */
const Activity = {
  MAX_ENTRIES: 200,

  log(type, message, clientId = null) {
    const list = Store.getAll('activities');
    list.unshift({
      id: Utils.nextId('AC', list, 4),
      type,
      message,
      clientId,
      timestamp: new Date().toISOString()
    });
    Store.saveAll('activities', list.slice(0, Activity.MAX_ENTRIES));
  },

  getRecent(limit = 8) {
    return Store.getAll('activities').slice(0, limit);
  },

  getForClient(clientId) {
    return Store.getAll('activities').filter((entry) => entry.clientId === clientId);
  },

  // Builds timeline HTML (uses the .timeline classes from components.css)
  renderTimeline(entries) {
    if (entries.length === 0) {
      return '<p class="empty-state">No activity yet.</p>';
    }
    return entries.map((entry) => `
      <div class="timeline__item">
        <p class="timeline__text">${Utils.escapeHtml(entry.message)}</p>
        <p class="timeline__time">${Utils.timeAgo(entry.timestamp)}</p>
      </div>`).join('');
  }
};

/* ----------------------------------------------------------
   5. AUTH - demo session and roles
   SECURITY NOTE: this is front-end only. Anyone can open the
   browser developer tools and bypass it. Real protection needs
   a server (hashed passwords, sessions, permission checks).
   ---------------------------------------------------------- */
const Auth = {
  SESSION_KEY: 'findesk_session',
  PUBLIC_PAGES: ['', 'index.html', 'login.html'],

  // What each role is allowed to do
  PERMISSIONS: {
    admin: ['manage_services', 'delete_records', 'reset_data'],
    staff: []
  },

  currentPage() {
    return window.location.pathname.split('/').pop();
  },

  isPublicPage() {
    return Auth.PUBLIC_PAGES.includes(Auth.currentPage());
  },

  getUser() {
    try {
      return JSON.parse(sessionStorage.getItem(Auth.SESSION_KEY));
    } catch (error) {
      return null;
    }
  },

  isLoggedIn() {
    return Auth.getUser() !== null;
  },

  login(user) {
    // Never store the password in the session
    const session = { name: user.name, email: user.email, role: user.role };
    sessionStorage.setItem(Auth.SESSION_KEY, JSON.stringify(session));
  },

  logout() {
    sessionStorage.removeItem(Auth.SESSION_KEY);
    window.location.href = 'login.html';
  },

  isAdmin() {
    const user = Auth.getUser();
    return Boolean(user) && user.role === 'admin';
  },

  can(permission) {
    const user = Auth.getUser();
    if (!user) return false;
    return (Auth.PERMISSIONS[user.role] || []).includes(permission);
  },

  // Sends visitors to the login page if they are not signed in.
  // Returns true when the page may continue loading.
  requireLogin() {
    if (Auth.isLoggedIn()) return true;
    window.location.replace('login.html');
    return false;
  }
};

/* ----------------------------------------------------------
   6. NOTIFICATIONS
   Calculated from the data. Only the "read" keys are saved.
   ---------------------------------------------------------- */
const Notifications = {
  READ_STORE: 'read_notifications',

  getAll() {
    const today = Utils.todayISO();
    const requests = Store.getAll('requests');
    const quotations = Store.getAll('quotations');
    const list = [];

    // 1. Overdue requests (most urgent)
    requests.filter(Business.isOverdueRequest).forEach((request) => {
      const days = Utils.daysBetween(request.createdAt, today);
      list.push({
        key: `overdue-${request.id}`,
        level: 'danger',
        text: `Overdue: ${request.id} from ${Business.getClientName(request.clientId)} has waited ${days} days.`,
        link: 'requests.html'
      });
    });

    // 2. Quotations that expire soon
    quotations.filter(Business.isNearingExpiry).forEach((quotation) => {
      const days = Utils.daysBetween(today, quotation.validUntil);
      const when = days === 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`;
      list.push({
        key: `expiry-${quotation.id}`,
        level: 'warning',
        text: `Quotation ${quotation.id} expires ${when}.`,
        link: 'quotations.html'
      });
    });

    // 3. One summary line for pending requests
    const pendingCount = requests.filter(Business.isPendingRequest).length;
    if (pendingCount > 0) {
      list.push({
        key: `pending-${pendingCount}`,
        level: 'info',
        text: `${pendingCount} request${pendingCount === 1 ? '' : 's'} awaiting action.`,
        link: 'requests.html'
      });
    }
    return list;
  },

  getReadKeys() {
    return Store.getAll(Notifications.READ_STORE);
  },

  getUnreadCount() {
    const readKeys = Notifications.getReadKeys();
    return Notifications.getAll().filter((item) => !readKeys.includes(item.key)).length;
  },

  markAllRead() {
    const keys = Notifications.getAll().map((item) => item.key);
    Store.saveAll(Notifications.READ_STORE, keys);
  }
};

/* ----------------------------------------------------------
   7. UI - reusable interface helpers
   ---------------------------------------------------------- */
const UI = {
  // Badge colour for each status or priority word
  BADGE_KINDS: {
    'new': 'info', 'under review': 'warning', 'quotation sent': 'gold',
    'approved': 'success', 'rejected': 'danger', 'completed': 'neutral',
    'draft': 'neutral', 'sent': 'gold', 'expired': 'warning',
    'high': 'danger', 'medium': 'warning', 'low': 'neutral',
    'active': 'success', 'inactive': 'neutral'
  },

  // Returns HTML for a coloured status badge
  statusBadge(label) {
    const kind = UI.BADGE_KINDS[String(label).toLowerCase()] || 'neutral';
    return `<span class="badge badge--${kind}">${Utils.escapeHtml(Utils.capitalize(label))}</span>`;
  },

  /* ---------- Toast messages ---------- */
  toast(message, type = 'success') {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = type === 'error' ? 'toast toast--error' : 'toast';
    toast.textContent = message;   // textContent is safe for any text
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 3500);
  },

  /* ---------- Modals ---------- */
  openModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.classList.add('is-open');
  },

  closeModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.classList.remove('is-open');
  },

  // Close buttons, clicking the dark backdrop, and the Escape key
  bindModals() {
    document.addEventListener('click', (event) => {
      const closeButton = event.target.closest('[data-close-modal]');
      if (closeButton) {
        closeButton.closest('.modal').classList.remove('is-open');
        return;
      }
      if (event.target.classList.contains('modal')) {
        event.target.classList.remove('is-open');
      }
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        document.querySelectorAll('.modal.is-open').forEach((modal) => modal.classList.remove('is-open'));
      }
    });
  },

  // Shows the shared #confirm-modal, then runs onConfirm if the user agrees
  confirmDelete({ title, message, onConfirm }) {
    document.getElementById('confirm-title').textContent = title;
    document.getElementById('confirm-message').textContent = message;
    // Using onclick (not addEventListener) replaces the old handler, so it never stacks up
    document.getElementById('confirm-delete-btn').onclick = () => {
      UI.closeModal('confirm-modal');
      onConfirm();
    };
    UI.openModal('confirm-modal');
  },

  /* ---------- Form validation messages ----------
     Error text goes in the element with id "<inputId>-error".
     Pass errorId when the names do not follow that pattern. */
  setError(inputId, message, errorId = `${inputId}-error`) {
    const input = document.getElementById(inputId);
    const errorElement = document.getElementById(errorId);
    if (input) input.classList.add('is-invalid');
    if (errorElement) errorElement.textContent = message;
  },

  clearErrors(formElement) {
    formElement.querySelectorAll('.form-error').forEach((element) => { element.textContent = ''; });
    formElement.querySelectorAll('.is-invalid').forEach((element) => element.classList.remove('is-invalid'));
  },

  /* ---------- Page layout (sidebar, topbar, notifications) ---------- */
  initLayout() {
    const user = Auth.getUser();

    // Who is signed in
    const nameElement = document.getElementById('user-name');
    const roleElement = document.getElementById('user-role');
    const avatarElement = document.getElementById('user-avatar');
    if (nameElement) nameElement.textContent = user.name;
    if (roleElement) roleElement.textContent = user.role;
    if (avatarElement) avatarElement.textContent = user.name.charAt(0).toUpperCase();

    // Hide buttons meant for administrators only
    document.querySelectorAll('[data-role="admin"]').forEach((element) => {
      element.classList.toggle('hidden', !Auth.isAdmin());
    });

    // Log out
    const logoutButton = document.getElementById('logout-btn');
    if (logoutButton) logoutButton.addEventListener('click', Auth.logout);

    // Mobile menu
    const sidebar = document.getElementById('sidebar');
    const menuToggle = document.getElementById('menu-toggle');
    if (menuToggle && sidebar) {
      menuToggle.addEventListener('click', (event) => {
        event.stopPropagation();
        sidebar.classList.toggle('is-open');
      });
      document.addEventListener('click', (event) => {
        if (!sidebar.contains(event.target)) sidebar.classList.remove('is-open');
      });
    }

    // Notification dropdown
    const notificationButton = document.getElementById('notification-btn');
    const notificationPanel = document.getElementById('notification-panel');
    if (notificationButton && notificationPanel) {
      notificationButton.addEventListener('click', (event) => {
        event.stopPropagation();
        notificationPanel.classList.toggle('is-open');
      });
      document.addEventListener('click', (event) => {
        if (!event.target.closest('.dropdown')) notificationPanel.classList.remove('is-open');
      });
    }
    const markReadButton = document.getElementById('mark-read-btn');
    if (markReadButton) {
      markReadButton.addEventListener('click', () => {
        Notifications.markAllRead();
        UI.refreshSidebar();
      });
    }

    UI.refreshSidebar();
  },

  // Re-draws the pending badge and the notification list.
  // Call this after any change to requests or quotations.
  refreshSidebar() {
    // Pending requests badge in the sidebar
    const badge = document.getElementById('pending-badge');
    if (badge) {
      const pending = Store.getAll('requests').filter(Business.isPendingRequest).length;
      badge.textContent = pending;
      badge.classList.toggle('hidden', pending === 0);
    }

    // Notification bell
    const countElement = document.getElementById('notification-count');
    const listElement = document.getElementById('notification-list');
    if (!countElement || !listElement) return;

    const notifications = Notifications.getAll();
    const readKeys = Notifications.getReadKeys();
    const unread = notifications.filter((item) => !readKeys.includes(item.key)).length;

    countElement.textContent = unread;
    countElement.classList.toggle('hidden', unread === 0);

    if (notifications.length === 0) {
      listElement.innerHTML = '<p class="empty-state">You are all caught up.</p>';
      return;
    }
    listElement.innerHTML = notifications.map((item) => {
      const unreadClass = readKeys.includes(item.key) ? '' : ' is-unread';
      const levelClass = item.level === 'info' ? '' : ` notification-item--${item.level}`;
      return `
        <div class="notification-item${unreadClass}${levelClass}">
          <a href="${item.link}">${Utils.escapeHtml(item.text)}</a>
        </div>`;
    }).join('');
  }
};

/* ----------------------------------------------------------
   8. STARTUP
   main.js runs first, so its DOMContentLoaded handler also runs
   before the page scripts' handlers.
   ---------------------------------------------------------- */
Store.seedIfEmpty();

document.addEventListener('DOMContentLoaded', () => {
  UI.bindModals();
  if (!Auth.isPublicPage() && Auth.requireLogin()) {
    UI.initLayout();
  }
});