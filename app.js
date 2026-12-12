const STORAGE_KEY = 'papa_meds_tracker_v1';
const LOW_STOCK_DAYS = 5;

let medicines = [];
let editingId = null;
let restockingId = null;
let deletingId = null;

// --- Date helpers (Temporal when available, with local calendar-date fallback) ---

function getTodayISO() {
  if (typeof Temporal !== 'undefined') {
    return Temporal.Now.plainDateISO().toString();
  }
  const now = new Date();
  const y = String(now.getFullYear()).padStart(4, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function daysBetween(fromISO, toISO) {
  if (!fromISO || !toISO || fromISO === toISO) return 0;
  if (typeof Temporal !== 'undefined') {
    const start = Temporal.PlainDate.from(fromISO);
    const end = Temporal.PlainDate.from(toISO);
    return end.since(start, { largestUnit: 'days' }).days;
  }
  const [fy, fm, fd] = fromISO.split('-').map(Number);
  const [ty, tm, td] = toISO.split('-').map(Number);
  const startMs = Date.UTC(fy, fm - 1, fd);
  const endMs = Date.UTC(ty, tm - 1, td);
  return Math.round((endMs - startMs) / 86_400_000);
}

function formatTodaySubtitle(todayISO) {
  const [y, m, d] = todayISO.split('-').map(Number);
  const label = new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(new Date(y, m - 1, d));
  return `Auto-updated for today (${label})`;
}

// --- Number & storage helpers ---

function roundPills(value) {
  return Math.round(value * 100) / 100;
}

function formatPills(value) {
  const rounded = roundPills(value);
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function loadMedicines() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item) =>
        item &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        typeof item.stock === 'number' &&
        typeof item.pillsPerDay === 'number' &&
        typeof item.lastDeductedDate === 'string',
    );
  } catch {
    return [];
  }
}

function saveMedicines() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(medicines));
  } catch {
    // Ignore storage quota errors
  }
}

function reconcileDailyStock() {
  const todayISO = getTodayISO();
  let changed = false;

  medicines = medicines.map((med) => {
    const elapsed = daysBetween(med.lastDeductedDate, todayISO);
    if (elapsed <= 0) return med;

    changed = true;
    const nextStock = Math.max(0, roundPills(med.stock - elapsed * med.pillsPerDay));
    return {
      ...med,
      stock: nextStock,
      lastDeductedDate: todayISO,
    };
  });

  if (changed) {
    saveMedicines();
  }

  const todayLabel = document.getElementById('today-label');
  if (todayLabel) {
    todayLabel.textContent = formatTodaySubtitle(todayISO);
  }
}

function announce(message) {
  const el = document.getElementById('status-announcer');
  if (el) el.textContent = message;
}

// --- Rendering ---

function createButton(text, className, onClick) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = className;
  btn.textContent = text;
  btn.addEventListener('click', onClick);
  return btn;
}

function renderMedicines() {
  const list = document.getElementById('med-list');
  const emptyState = document.getElementById('empty-state');

  if (medicines.length === 0) {
    list.replaceChildren();
    emptyState.hidden = false;
    return;
  }

  emptyState.hidden = true;

  const cards = medicines.map((med) => {
    const daysLeft = med.pillsPerDay > 0 ? Math.floor(med.stock / med.pillsPerDay) : 0;
    const isEmpty = med.stock <= 0;
    const isLow = !isEmpty && daysLeft <= LOW_STOCK_DAYS;

    const li = document.createElement('li');
    li.className = 'med-card';
    if (isEmpty) li.classList.add('is-empty');
    else if (isLow) li.classList.add('is-low');

    // Top row: Name + Dosage on left, Pills Left badge on right
    const top = document.createElement('div');
    top.className = 'med-top';

    const info = document.createElement('div');
    info.className = 'med-info';

    const nameEl = document.createElement('h2');
    nameEl.className = 'med-name';
    nameEl.textContent = med.name;

    const dosageEl = document.createElement('p');
    dosageEl.className = 'med-dosage';
    const perDayText = med.pillsPerDay === 1 ? '1 pill / day' : `${formatPills(med.pillsPerDay)} pills / day`;
    dosageEl.textContent = perDayText;

    info.append(nameEl, dosageEl);

    const stockBox = document.createElement('div');
    stockBox.className = 'med-stock-box';

    const stockCount = document.createElement('span');
    stockCount.className = 'med-stock-count';
    stockCount.textContent = formatPills(med.stock);

    const stockLabel = document.createElement('span');
    stockLabel.className = 'med-stock-label';
    stockLabel.textContent = med.stock === 1 ? 'pill left' : 'pills left';

    stockBox.append(stockCount, stockLabel);
    top.append(info, stockBox);

    // Bottom row: Status text + Action buttons
    const meta = document.createElement('div');
    meta.className = 'med-meta';

    const statusText = document.createElement('span');
    statusText.className = 'med-status-text';
    if (isEmpty) {
      statusText.textContent = 'Out of stock — restock needed';
    } else if (isLow) {
      statusText.textContent =
        daysLeft === 0
          ? 'Less than 1 day left — running low'
          : `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left — running low`;
    } else {
      statusText.textContent = `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} of supply left`;
    }

    const actions = document.createElement('div');
    actions.className = 'med-actions';
    actions.append(
      createButton('+ Restock', 'btn btn-primary', () => openRestockDialog(med.id)),
      createButton('Edit', 'btn btn-secondary', () => openEditDialog(med.id)),
      createButton('Delete', 'btn btn-danger-outline', () => openDeleteDialog(med.id)),
    );

    meta.append(statusText, actions);
    li.append(top, meta);
    return li;
  });

  list.replaceChildren(...cards);
}

// --- Form validation helpers ---

function setFieldError(input, errorEl, message) {
  if (message) {
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', errorEl.id);
    errorEl.textContent = message;
  } else {
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
    errorEl.textContent = '';
  }
}

function validateMedName(input, errorEl) {
  const val = input.value.trim();
  if (!val) {
    setFieldError(input, errorEl, 'Please enter a medicine name.');
    return false;
  }
  setFieldError(input, errorEl, '');
  return true;
}

function validatePositiveNumber(input, errorEl, { allowZero, label }) {
  const raw = input.value.trim();
  const num = Number(raw);
  if (!raw || Number.isNaN(num)) {
    setFieldError(input, errorEl, `Please enter a valid number for ${label}.`);
    return false;
  }
  if (allowZero ? num < 0 : num <= 0) {
    setFieldError(
      input,
      errorEl,
      allowZero ? `${label} cannot be negative.` : `${label} must be greater than 0.`,
    );
    return false;
  }
  setFieldError(input, errorEl, '');
  return true;
}

function clearFormErrors(form) {
  for (const input of form.querySelectorAll('input')) {
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
  }
  for (const err of form.querySelectorAll('.field-error')) {
    err.textContent = '';
  }
}

// --- Dialogs ---

function openAddDialog() {
  editingId = null;
  const dialog = document.getElementById('med-dialog');
  const form = document.getElementById('med-form');
  document.getElementById('med-dialog-title').textContent = 'Add Medicine';
  document.getElementById('med-submit-btn').textContent = 'Save Medicine';
  form.reset();
  clearFormErrors(form);
  dialog.showModal();
}

function openEditDialog(id) {
  const med = medicines.find((m) => m.id === id);
  if (!med) return;

  editingId = id;
  const dialog = document.getElementById('med-dialog');
  const form = document.getElementById('med-form');
  document.getElementById('med-dialog-title').textContent = 'Edit Medicine';
  document.getElementById('med-submit-btn').textContent = 'Save Changes';

  form.reset();
  clearFormErrors(form);
  document.getElementById('med-name').value = med.name;
  document.getElementById('med-stock').value = formatPills(med.stock);
  document.getElementById('med-daily').value = formatPills(med.pillsPerDay);
  dialog.showModal();
}

function openRestockDialog(id) {
  const med = medicines.find((m) => m.id === id);
  if (!med) return;

  restockingId = id;
  const dialog = document.getElementById('restock-dialog');
  const form = document.getElementById('restock-form');
  form.reset();
  clearFormErrors(form);

  document.getElementById('restock-med-name').textContent = med.name;
  document.getElementById('restock-current-stock').textContent = formatPills(med.stock);
  dialog.showModal();
}

function openDeleteDialog(id) {
  const med = medicines.find((m) => m.id === id);
  if (!med) return;

  deletingId = id;
  document.getElementById('delete-med-name').textContent = med.name;
  document.getElementById('delete-dialog').showModal();
}

function setupDialogs() {
  // Light-dismiss fallback for browsers without closedby support (e.g. Safari)
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const isOutside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = isOutside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutside(e, dialog)) dialog.close();
      });
    }
  }

  for (const btn of document.querySelectorAll('[data-close-dialog]')) {
    btn.addEventListener('click', () => {
      const dialog = document.getElementById(btn.dataset.closeDialog);
      if (dialog) dialog.close();
    });
  }

  // Delete confirmation dialog
  const deleteDialog = document.getElementById('delete-dialog');
  deleteDialog.addEventListener('close', () => {
    const choice = deleteDialog.returnValue;
    deleteDialog.returnValue = '';
    if (choice === 'delete' && deletingId) {
      const med = medicines.find((m) => m.id === deletingId);
      medicines = medicines.filter((m) => m.id !== deletingId);
      saveMedicines();
      renderMedicines();
      if (med) announce(`Deleted ${med.name}.`);
    }
    deletingId = null;
  });

  // Add / Edit form
  const medDialog = document.getElementById('med-dialog');
  const medForm = document.getElementById('med-form');
  const nameInput = document.getElementById('med-name');
  const stockInput = document.getElementById('med-stock');
  const dailyInput = document.getElementById('med-daily');
  const nameErr = document.getElementById('med-name-error');
  const stockErr = document.getElementById('med-stock-error');
  const dailyErr = document.getElementById('med-daily-error');

  nameInput.addEventListener('input', () => setFieldError(nameInput, nameErr, ''));
  stockInput.addEventListener('input', () => setFieldError(stockInput, stockErr, ''));
  dailyInput.addEventListener('input', () => setFieldError(dailyInput, dailyErr, ''));

  nameInput.addEventListener('blur', () => {
    if (nameInput.value.length > 0) validateMedName(nameInput, nameErr);
  });
  stockInput.addEventListener('blur', () => {
    if (stockInput.value.length > 0) {
      validatePositiveNumber(stockInput, stockErr, { allowZero: true, label: 'Total stock' });
    }
  });
  dailyInput.addEventListener('blur', () => {
    if (dailyInput.value.length > 0) {
      validatePositiveNumber(dailyInput, dailyErr, { allowZero: false, label: 'Pills per day' });
    }
  });

  medForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const validName = validateMedName(nameInput, nameErr);
    const validStock = validatePositiveNumber(stockInput, stockErr, {
      allowZero: true,
      label: 'Total stock',
    });
    const validDaily = validatePositiveNumber(dailyInput, dailyErr, {
      allowZero: false,
      label: 'Pills per day',
    });

    if (!validName) {
      nameInput.focus();
      return;
    }
    if (!validStock) {
      stockInput.focus();
      return;
    }
    if (!validDaily) {
      dailyInput.focus();
      return;
    }

    const name = nameInput.value.trim();
    const stock = roundPills(Number(stockInput.value));
    const pillsPerDay = roundPills(Number(dailyInput.value));
    const todayISO = getTodayISO();

    if (editingId) {
      medicines = medicines.map((m) =>
        m.id === editingId
          ? { ...m, name, stock, pillsPerDay, lastDeductedDate: todayISO }
          : m,
      );
      announce(`Updated ${name}.`);
    } else {
      const id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `med-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      medicines = [
        ...medicines,
        { id, name, stock, pillsPerDay, lastDeductedDate: todayISO },
      ];
      announce(`Added ${name} with ${formatPills(stock)} pills.`);
    }

    saveMedicines();
    renderMedicines();
    editingId = null;
    medDialog.close();
  });

  // Restock form
  const restockDialog = document.getElementById('restock-dialog');
  const restockForm = document.getElementById('restock-form');
  const amountInput = document.getElementById('restock-amount');
  const amountErr = document.getElementById('restock-amount-error');

  amountInput.addEventListener('input', () => setFieldError(amountInput, amountErr, ''));
  amountInput.addEventListener('blur', () => {
    if (amountInput.value.length > 0) {
      validatePositiveNumber(amountInput, amountErr, { allowZero: false, label: 'Pills to add' });
    }
  });

  restockForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const valid = validatePositiveNumber(amountInput, amountErr, {
      allowZero: false,
      label: 'Pills to add',
    });
    if (!valid) {
      amountInput.focus();
      return;
    }

    const added = roundPills(Number(amountInput.value));
    const med = medicines.find((m) => m.id === restockingId);
    if (med) {
      const nextStock = roundPills(med.stock + added);
      medicines = medicines.map((m) =>
        m.id === restockingId ? { ...m, stock: nextStock } : m,
      );
      saveMedicines();
      renderMedicines();
      announce(`Restocked ${med.name}. Now ${formatPills(nextStock)} pills left.`);
    }

    restockingId = null;
    restockDialog.close();
  });
}

// --- Initialization ---

function init() {
  medicines = loadMedicines();
  reconcileDailyStock();
  renderMedicines();
  setupDialogs();

  document.getElementById('add-med-btn').addEventListener('click', openAddDialog);
  document.getElementById('empty-add-btn').addEventListener('click', openAddDialog);

  // Re-check daily deduction if the tab stays open across midnight
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      reconcileDailyStock();
      renderMedicines();
    }
  });
  window.addEventListener('focus', () => {
    reconcileDailyStock();
    renderMedicines();
  });
}

init();
