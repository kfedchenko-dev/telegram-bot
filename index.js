require('dotenv').config();
const https = require('https');
const { Telegraf } = require('telegraf');
const { HttpsProxyAgent } = require('https-proxy-agent');
const { SocksProxyAgent } = require('socks-proxy-agent');
const db = require('./db');

const BOT_TOKEN = process.env.BOT_TOKEN;
if (!BOT_TOKEN) {
  console.error('Установите BOT_TOKEN в переменных окружения!');
  process.exit(1);
}

const proxyUrl = process.env.PROXY_URL || process.env.HTTPS_PROXY || process.env.SOCKS_PROXY;

const net = require('net');

function showProxyHelp(errCode) {
  console.error('\n❌ Telegram API недоступен.\n');
  if (!proxyUrl) {
    console.error('📌 Решения:\n');
    console.error('   1. Добавьте в .env прокси (если есть VPN с SOCKS5):');
    console.error('      PROXY_URL=socks5://127.0.0.1:1080\n');
    console.error('   2. Запустите бота в облаке (бесплатно):');
    console.error('      • Railway.app — подключите GitHub, деплой за 1 мин');
    console.error('      • Render.com — бесплатный tier\n');
  } else {
    console.error('📌 Прокси не работает:', proxyUrl, '\n');
    if (errCode === 'ECONNREFUSED') {
      console.error('   • Порт закрыт — VPN/прокси не запущен или порт другой');
      console.error('   • Типичные порты SOCKS5: 1080, 10808, 7890 (Clash), 10809 (V2Ray)');
      console.error('   • Проверьте настройки VPN — включён ли «локальный SOCKS5»\n');
    } else {
      console.error('   • Убедитесь, что VPN включён и может открывать заблокированные сайты');
      console.error('   • Попробуйте другой порт (см. настройки VPN)');
      console.error('   • Или задеплойте бота в облаке — Railway.app, Render.com\n');
    }
  }
  process.exit(1);
}

// Проверка: доступен ли порт прокси
function isProxyPortOpen(url) {
  let host = '127.0.0.1', port = 1080;
  try {
    const u = new URL(url.replace(/^socks[45]/, 'http'));
    host = u.hostname || host;
    port = parseInt(u.port, 10) || port;
  } catch (_) {}
  return new Promise((resolve) => {
    const s = net.connect(port, host, () => { s.destroy(); resolve(true); });
    s.on('error', () => resolve(false));
    s.setTimeout(3000, () => { s.destroy(); resolve(false); });
  });
}

// Проверка подключения к Telegram
function checkConnection() {
  return new Promise((resolve) => {
    const agent = proxyUrl
      ? (/^socks[45]?:/i.test(proxyUrl) ? new SocksProxyAgent(proxyUrl) : new HttpsProxyAgent(proxyUrl))
      : undefined;
    const timer = setTimeout(() => { req.destroy(); resolve({ ok: false, code: 'ETIMEDOUT' }); }, 12000);
    const req = https.get('https://api.telegram.org', { agent }, (res) => {
      clearTimeout(timer);
      res.resume();
      resolve({ ok: true });
    });
    req.on('error', (e) => {
      clearTimeout(timer);
      resolve({ ok: false, code: e.code || 'UNKNOWN' });
    });
  });
}

// Прокси для Telegraf
const telegramOptions = {};
if (proxyUrl) {
  telegramOptions.telegram = {
    agent: /^socks[45]?:/i.test(proxyUrl)
      ? new SocksProxyAgent(proxyUrl)
      : new HttpsProxyAgent(proxyUrl),
  };
  console.log('Используется прокси:', proxyUrl.replace(/:[^:@]+@/, ':****@'));
}

const bot = new Telegraf(BOT_TOKEN, telegramOptions);

// Проверка доступа
function requireAccess(ctx, next) {
  const id = ctx.from?.id;
  if (!id) return ctx.reply('Ошибка доступа.');
  if (db.hasAccess(id)) return next();
  ctx.reply('⛔ У вас нет доступа к этому боту. Обратитесь к создателю.');
}

// Форматирование даты
function formatDate(str) {
  if (!str) return '';
  const d = new Date(str);
  return d.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// Парсинг: "хлеб 50" или "50 хлеб"
function parseExpense(text) {
  const match = text.match(/(.+?)\s+(\d+(?:[.,]\d+)?)\s*(карман|наличн)?/i) ||
    text.match(/(\d+(?:[.,]\d+)?)\s+(.+?)\s*(карман|наличн)?/i);
  if (!match) return null;
  let desc, amount, fromPocket;
  if (match[1].match(/^\d/)) {
    amount = parseFloat(match[1].replace(',', '.'));
    desc = match[2].trim();
    fromPocket = /карман|наличн/i.test(match[3] || '');
  } else {
    desc = match[1].trim();
    amount = parseFloat(match[2].replace(',', '.'));
    fromPocket = /карман|наличн/i.test(match[3] || '');
  }
  return amount > 0 ? { description: desc, amount, fromPocket } : null;
}

// Парсинг числа
function parseAmount(text) {
  const m = text.match(/(\d+(?:[.,]\d+)?)/);
  return m ? parseFloat(m[1].replace(',', '.')) : null;
}

// === START ===
bot.start((ctx) => {
  const id = ctx.from.id;
  const username = ctx.from.username || ctx.from.first_name || '';

  if (!db.hasAccess(id)) {
    const users = db.getAllowedUsers();
    if (users.length === 0) {
      db.setCreator(id, username);
      return ctx.reply(
        `👋 Добро пожаловать! Вы создатель журнала «Журнал».\n\n` +
        `📝 Добавьте расход: *хлеб 50* или *50 хлеб*\n` +
        `💰 Пополнить банк: *пополнить 1000*\n` +
        `👛 В кармане: *карман 500*\n` +
        `📊 Баланс: /баланс\n` +
        `📋 Журнал: /журнал\n\n` +
        `🔑 Выдать доступ: /invite USER_ID`,
        { parse_mode: 'Markdown' }
      );
    }
    return ctx.reply('⛔ У вас нет доступа. Обратитесь к создателю.');
  }

  ctx.reply(
    `👋 С возвращением!\n\n` +
    `📝 Расход: *хлеб 50* или *50 хлеб*\n` +
    `💰 Пополнить: *пополнить 1000*\n` +
    `👛 Карман: *карман 500*\n` +
    `📊 /баланс | 📋 /журнал`,
    { parse_mode: 'Markdown' }
  );
});

// === INVITE (только создатель) ===
bot.command('invite', requireAccess, (ctx) => {
  if (!db.isCreator(ctx.from.id)) {
    return ctx.reply('⛔ Только создатель может выдавать доступ.');
  }
  const args = ctx.message.text.split(/\s+/).slice(1);
  const userId = parseInt(args[0], 10);
  if (!userId || isNaN(userId)) {
    return ctx.reply('Использование: /invite USER_ID\n\nУзнать ID: @userinfobot');
  }
  db.addUser(userId, '');
  ctx.reply(`✅ Пользователю ${userId} выдан доступ.`);
});

// === УДАЛИТЬ ДОСТУП ===
bot.command('remove', requireAccess, (ctx) => {
  if (!db.isCreator(ctx.from.id)) {
    return ctx.reply('⛔ Только создатель может удалять доступ.');
  }
  const args = ctx.message.text.split(/\s+/).slice(1);
  const userId = parseInt(args[0], 10);
  if (!userId || isNaN(userId)) return ctx.reply('Использование: /remove USER_ID');
  db.removeUser(userId);
  ctx.reply(`✅ Доступ пользователя ${userId} удалён.`);
});

// === БАЛАНС ===
bot.command('баланс', requireAccess, (ctx) => {
  const bank = db.getBalance();
  const pocket = db.getPocket();
  ctx.reply(
    `💰 *Семейный банк:* ${bank.toFixed(2)} ₽\n` +
    `👛 *В кармане:* ${pocket.toFixed(2)} ₽\n` +
    `📊 *Всего:* ${(bank + pocket).toFixed(2)} ₽`,
    { parse_mode: 'Markdown' }
  );
});

// === ЖУРНАЛ ===
bot.command('журнал', requireAccess, (ctx) => {
  const expenses = db.getRecentExpenses(15);
  if (expenses.length === 0) {
    return ctx.reply('📋 Расходов пока нет.');
  }
  let text = '📋 *Последние расходы:*\n\n';
  expenses.forEach((e) => {
    const src = e.source === 'pocket' ? ' 👛' : '';
    text += `• ${e.description}: ${e.amount.toFixed(2)} ₽ — ${e.created_at}${src}\n`;
  });
  ctx.reply(text, { parse_mode: 'Markdown' });
});

// === ПОПОЛНИТЬ ===
bot.hears(/пополнить\s+(\d+(?:[.,]\d+)?)/i, requireAccess, (ctx) => {
  const amount = parseAmount(ctx.message.text);
  if (!amount || amount <= 0) return ctx.reply('Укажите сумму: пополнить 1000');
  db.addTopup(amount);
  ctx.reply(`✅ Пополнено +${amount.toFixed(2)} ₽. Баланс: ${db.getBalance().toFixed(2)} ₽`);
});

// === КАРМАН ===
bot.hears(/карман\s+(\d+(?:[.,]\d+)?)/i, requireAccess, (ctx) => {
  const amount = parseAmount(ctx.message.text);
  if (!amount || amount < 0) return ctx.reply('Укажите сумму: карман 500');
  const bank = db.getBalance();
  const pocket = db.getPocket();
  const diff = amount - pocket;
  if (diff > bank) {
    return ctx.reply(`⛔ Недостаточно в банке. Доступно: ${bank.toFixed(2)} ₽`);
  }
  db.setPocket(amount);
  ctx.reply(`👛 В кармане: ${amount.toFixed(2)} ₽. Банк: ${db.getBalance().toFixed(2)} ₽`);
});

// === РАСХОД (текст) ===
bot.on('text', requireAccess, (ctx, next) => {
  const text = ctx.message.text.trim();
  if (text.startsWith('/')) return next();

  const expense = parseExpense(text);
  if (expense) {
    const source = expense.fromPocket ? 'pocket' : 'bank';
    const balance = source === 'bank' ? db.getBalance() : db.getPocket();
    if (balance < expense.amount) {
      return ctx.reply(
        `⛔ Недостаточно средств. ${source === 'bank' ? 'В банке' : 'В кармане'}: ${balance.toFixed(2)} ₽`
      );
    }
    db.addExpense(expense.description, expense.amount, source);
    const now = formatDate(new Date().toISOString());
    ctx.reply(
      `📝 Записано: ${expense.description} — ${expense.amount.toFixed(2)} ₽\n` +
      `🕐 ${now}\n` +
      `💰 Банк: ${db.getBalance().toFixed(2)} ₽ | 👛 Карман: ${db.getPocket().toFixed(2)} ₽`
    );
    return;
  }
  next();
});

// Облако (Railway, Render) — проверку подключения пропускаем
const isCloud = process.env.RAILWAY_ENVIRONMENT || process.env.RENDER;

// Запуск
(async () => {
  if (!isCloud) {
    if (proxyUrl) {
      const portOk = await isProxyPortOpen(proxyUrl);
      if (!portOk) {
        console.error('\n⚠️  Порт прокси недоступен. Запущен ли VPN? Проверьте порт в настройках.\n');
        showProxyHelp('ECONNREFUSED');
        return;
      }
    }
    const result = await checkConnection();
    if (!result.ok) {
      showProxyHelp(result.code);
      return;
    }
  }
  try {
    await bot.launch();
    console.log('Бот «Журнал» запущен');
  } catch (err) {
    if (isCloud) {
      console.error('Ошибка запуска:', err.message);
    } else {
      showProxyHelp(err.code || err.errno);
    }
    process.exit(1);
  }
})();

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
