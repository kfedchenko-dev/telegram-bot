const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'journal.json');

function load() {
  try {
    const data = fs.readFileSync(DB_PATH, 'utf8');
    return JSON.parse(data);
  } catch {
    return {
      access: [],
      balance: 0,
      pocket: 0,
      expenses: [],
      topups: [],
    };
  }
}

function save(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), 'utf8');
}

function now() {
  return new Date().toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// === Доступ ===
function setCreator(telegramId, username) {
  const data = load();
  const idx = data.access.findIndex((u) => u.telegram_id === telegramId);
  if (idx >= 0) {
    data.access[idx].is_creator = true;
    data.access[idx].username = username || '';
  } else {
    data.access.push({ telegram_id: telegramId, username: username || '', is_creator: true });
  }
  save(data);
}

function addUser(telegramId, username) {
  const data = load();
  if (data.access.some((u) => u.telegram_id === telegramId)) return;
  data.access.push({ telegram_id: telegramId, username: username || '', is_creator: false });
  save(data);
}

function hasAccess(telegramId) {
  return load().access.some((u) => u.telegram_id === telegramId);
}

function isCreator(telegramId) {
  const u = load().access.find((a) => a.telegram_id === telegramId);
  return u && u.is_creator;
}

function getAllowedUsers() {
  return load().access;
}

function removeUser(telegramId) {
  const data = load();
  data.access = data.access.filter((u) => u.telegram_id !== telegramId || u.is_creator);
  save(data);
}

// === Балансы ===
function getBalance() {
  return load().balance || 0;
}

function getPocket() {
  return load().pocket || 0;
}

// === Расходы ===
function addExpense(description, amount, source = 'bank') {
  const data = load();
  data.expenses.unshift({
    description,
    amount,
    source,
    created_at: now(),
  });
  if (source === 'bank') {
    data.balance = (data.balance || 0) - amount;
  } else {
    data.pocket = (data.pocket || 0) - amount;
  }
  save(data);
}

// === Пополнение ===
function addTopup(amount) {
  const data = load();
  data.topups.unshift({ amount, created_at: now() });
  data.balance = (data.balance || 0) + amount;
  save(data);
}

// === Карман ===
function setPocket(amount) {
  const data = load();
  const current = data.pocket || 0;
  const diff = amount - current;
  data.balance = (data.balance || 0) - diff;
  data.pocket = amount;
  save(data);
}

// === Журнал ===
function getRecentExpenses(limit = 20) {
  return (load().expenses || []).slice(0, limit);
}

function getRecentTopups(limit = 10) {
  return (load().topups || []).slice(0, limit);
}

module.exports = {
  setCreator,
  addUser,
  hasAccess,
  isCreator,
  getAllowedUsers,
  removeUser,
  getBalance,
  getPocket,
  addExpense,
  addTopup,
  setPocket,
  getRecentExpenses,
  getRecentTopups,
};
