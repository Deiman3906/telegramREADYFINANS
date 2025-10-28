require('dotenv').config();
const { Telegraf, Markup, session } = require('telegraf');
const db = require('./db');

const botToken = process.env.BOT_TOKEN;
if (!botToken) {
  console.log('Укажи BOT_TOKEN в .env');
  process.exit(1);
}
const bot = new Telegraf(botToken);

// Добавляем middleware для сессий
bot.use(session());

// helpers
const getOrCreateUser = (ctx) => {
  try {
  const user = ctx.from;
  db.prepare(`
    INSERT OR IGNORE INTO users (user_id, first_name, username)
    VALUES (@id, @first_name, @username)
  `).run({
    id: user.id,
    first_name: user.first_name || '',
    username: user.username || ''
  });
  } catch (error) {
    console.error('Ошибка при создании пользователя:', error);
    ctx.reply('Произошла ошибка. Попробуйте снова.', { reply_markup: mainMenu() });
    ctx.session = {};
  }
};

const getUserLanguage = (userId) => {
  const settings = db.prepare('SELECT language FROM user_settings WHERE user_id = ?').get(userId);
  return settings?.language || 'ru';
};

const setUserLanguage = (userId, language) => {
  db.prepare(`
    INSERT OR REPLACE INTO user_settings (user_id, language) 
    VALUES (?, ?)
  `).run(userId, language);
};

const mainMenu = () => ({
  keyboard: [
    [{ text: '🚀 Старт' }]
  ],
  resize_keyboard: true
});


const getCategoryButtons = (type) => {
  const categories = db.prepare(`
    SELECT id, name FROM categories 
    WHERE type = ? 
    ORDER BY name
  `).all(type);
  
  const buttons = [];
  for (let i = 0; i < categories.length; i += 2) {
    const row = [categories[i].name];
    if (categories[i + 1]) {
      row.push(categories[i + 1].name);
    }
    buttons.push(row);
  }
  buttons.push(['❌ Отмена']);
  
  return Markup.keyboard(buttons).resize();
};

const getCategoryInlineButtons = (type) => {
  const categories = db.prepare(`
    SELECT id, name FROM categories 
    WHERE type = ? 
    ORDER BY name
  `).all(type);
  
  const buttons = [];
  for (let i = 0; i < categories.length; i += 2) {
    const row = [
      { text: categories[i].name, callback_data: `category_${categories[i].id}` }
    ];
    if (categories[i + 1]) {
      row.push({ text: categories[i + 1].name, callback_data: `category_${categories[i + 1].id}` });
    }
    buttons.push(row);
  }
  buttons.push([{ text: '❌ Отмена', callback_data: 'cancel_operation' }]);
  
  return {
    inline_keyboard: buttons
  };
};

bot.start((ctx) => {
  getOrCreateUser(ctx);
  ctx.session = {};
  
  // Проверяем, есть ли параметр приглашения
  const startPayload = ctx.startPayload;
  
  if (startPayload && startPayload.startsWith('invite_')) {
    const inviteCode = startPayload.replace('invite_', '');
    
    // Проверяем, существует ли приглашение
    const invitation = db.prepare(`
      SELECT * FROM invitations 
      WHERE invite_code = ? AND is_active = 1
    `).get(inviteCode);
    
    if (invitation) {
      ctx.replyWithPhoto(
        { url: 'https://images.unsplash.com/photo-1554224155-6726b3ff858f?w=800&h=600&fit=crop&crop=center' },
        {
          caption: `🎉 <b>✨ Добро пожаловать в FinansBot! ✨</b>\n\n💫 Вы были приглашены в финансовый помощник.\n\n🌟 Теперь вы можете:\n• 💰 Добавлять доходы и расходы\n• 📊 Просматривать общий отчет\n• 👀 Видеть все операции\n\n🎯 Выберите действие:`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '💰 Добавить доход', callback_data: 'add_income' }],
              [{ text: '💸 Добавить расход', callback_data: 'add_expense' }],
              [{ text: '📊 Посмотреть отчет', callback_data: 'view_report' }],
              [{ text: '📁 Категории', callback_data: 'view_categories' }]
            ]
          }
        }
      );
    } else {
      ctx.reply([
        `❌ Приглашение недействительно или истекло.`,
        ``,
        `Обратитесь к администратору за новой ссылкой.`
      ].join('\n'), { reply_markup: mainMenu() });
    }
  } else {
    ctx.replyWithPhoto(
      { url: 'https://images.unsplash.com/photo-1554224155-6726b3ff858f?w=800&h=600&fit=crop&crop=center' },
      {
        caption: `💰 <b>✨ Добро пожаловать в FinansBot! ✨</b>\n\n💫 Здесь вы можете вести учёт доходов и расходов 📊\n\n🎯 Выберите, с чего начнём:`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '💰 Добавить доход', callback_data: 'add_income' }],
            [{ text: '💸 Добавить расход', callback_data: 'add_expense' }],
            [{ text: '📊 Посмотреть отчет', callback_data: 'view_report' }],
            [{ text: '📁 Категории', callback_data: 'view_categories' }],
            [{ text: '👥 Пригласить пользователя', callback_data: 'invite_user' }]
          ]
        }
      }
    );
  }
});

// Обработчики inline кнопок
bot.action('add_income', (ctx) => {
  ctx.session = { step: 'choose_currency', type: 'income', isShared: false };
  ctx.reply('💎 <b>Выбери валюту для дохода:</b>', {
    reply_markup: {
      inline_keyboard: [
        [{ text: '🇺🇦 ₴', callback_data: 'currency_UAH_income' }],
        [{ text: '🇺🇸 $', callback_data: 'currency_USD_income' }],
        [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
      ]
    },
    parse_mode: 'HTML'
  });
});

bot.action('add_expense', (ctx) => {
  ctx.session = { step: 'choose_category', type: 'expense', currency: 'UAH', isShared: false };
  ctx.reply('🇺🇦 <b>Выбери категорию расхода ₴:</b>', { 
    reply_markup: getCategoryInlineButtons('expense'),
    parse_mode: 'HTML' 
  });
});

// Обработчики выбора валюты
bot.action('currency_UAH_income', (ctx) => {
  ctx.session.currency = 'UAH';
  ctx.session.step = 'choose_category';
  ctx.reply('🇺🇦 <b>Выбери категорию дохода ₴:</b>', { 
    reply_markup: getCategoryInlineButtons('income'),
    parse_mode: 'HTML' 
  });
});

bot.action('currency_USD_income', (ctx) => {
  ctx.session.currency = 'USD';
  ctx.session.step = 'choose_category';
  ctx.reply('🇺🇸 <b>Выбери категорию дохода $:</b>', { 
    reply_markup: getCategoryInlineButtons('income'),
    parse_mode: 'HTML' 
  });
});

bot.action('currency_UAH_expense', (ctx) => {
  ctx.session.currency = 'UAH';
  ctx.session.step = 'choose_category';
  ctx.reply('🇺🇦 <b>Выбери категорию расхода ₴:</b>', { 
    reply_markup: getCategoryInlineButtons('expense'),
    parse_mode: 'HTML' 
  });
});

bot.action('currency_USD_expense', (ctx) => {
  ctx.session.currency = 'USD';
    ctx.session.step = 'choose_category';
  ctx.reply('🇺🇸 <b>Выбери категорию расхода $:</b>', { 
    reply_markup: getCategoryInlineButtons('expense'),
    parse_mode: 'HTML' 
  });
});

// Обработчики выбора категорий через inline кнопки
bot.action(/^category_(\d+)$/, (ctx) => {
  const categoryId = parseInt(ctx.match[1]);
  const category = db.prepare('SELECT name FROM categories WHERE id = ?').get(categoryId);
  
  if (!category) {
    ctx.reply('Категория не найдена. Попробуйте снова.', { reply_markup: mainMenu() });
    return;
  }
  
  ctx.session.categoryId = categoryId;
  ctx.session.categoryName = category.name;
  ctx.session.step = 'enter_amount';
  
  const currency = ctx.session.currency === 'USD' ? '$' : '₴';
  const currencyFlag = ctx.session.currency === 'USD' ? '🇺🇸' : '🇺🇦';
  ctx.reply(`${currencyFlag} <b>${category.name}</b>\n\n💰 <b>Введи сумму в ${currency}:</b>`, {
    reply_markup: {
      inline_keyboard: [
        [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
      ]
    },
    parse_mode: 'HTML'
  });
});

bot.action('view_report', (ctx) => {
  // Получаем доходы и расходы по валютам
  const incomeUAH = db.prepare(`
    SELECT ROUND(SUM(amount), 2) AS total
    FROM transactions
    WHERE type = 'income' AND currency = 'UAH' AND date(created_at) = date('now')
  `).get()?.total || 0;

  const expenseUAH = db.prepare(`
    SELECT ROUND(SUM(amount), 2) AS total
    FROM transactions
    WHERE type = 'expense' AND currency = 'UAH' AND date(created_at) = date('now')
  `).get()?.total || 0;

  const incomeUSD = db.prepare(`
    SELECT ROUND(SUM(amount), 2) AS total
    FROM transactions
    WHERE type = 'income' AND currency = 'USD' AND date(created_at) = date('now')
  `).get()?.total || 0;

  const expenseUSD = db.prepare(`
    SELECT ROUND(SUM(amount), 2) AS total
    FROM transactions
    WHERE type = 'expense' AND currency = 'USD' AND date(created_at) = date('now')
  `).get()?.total || 0;


  // Вычисляем балансы
  const balanceUAH = incomeUAH - expenseUAH;
  const balanceUSD = incomeUSD - expenseUSD;

  const balanceIconUAH = balanceUAH > 0 ? '💚' : balanceUAH < 0 ? '❤️' : '⚪';
  const balanceIconUSD = balanceUSD > 0 ? '💚' : balanceUSD < 0 ? '❤️' : '⚪';

  // Получаем последние 5 транзакций
  const recentTransactions = db.prepare(`
    SELECT t.amount, t.type, t.note, t.created_at, u.first_name, t.is_shared, t.currency
    FROM transactions t
    LEFT JOIN users u ON u.user_id = t.user_id
    ORDER BY t.created_at DESC
    LIMIT 5
  `).all();

  const recentLines = recentTransactions.map(t => {
    const user = t.first_name || 'Неизвестный';
    const shared = t.is_shared ? '👥' : '👤';
    const type = t.type === 'income' ? '+' : '-';
    const date = new Date(t.created_at).toLocaleDateString('ru-RU');
    const currency = t.currency === 'USD' ? '$' : '₴';
    
    return `${shared} ${user}: ${type}${t.amount}${currency} ${t.note ? `(${t.note})` : ''} - ${date}`;
  }).join('\n');

  ctx.reply([
    `💰 <b>📊 Отчет на сегодня 📊</b>`,
    ``,
    `🇺🇦 <b>Гривны (UAH):</b>`,
    `💚 Доходы: <b>${incomeUAH}₴</b>`,
    `❤️ Расходы: <b>${expenseUAH}₴</b>`,
    `  ${balanceIconUAH} Баланс: <b>${balanceUAH}₴</b>`,
    ``,
    `🇺🇸 <b>Доллары (USD):</b>`,
    `💚 Доходы: <b>${incomeUSD}$</b>`,
    `❤️ Расходы: <b>${expenseUSD}$</b>`,
    `  ${balanceIconUSD} Баланс: <b>${balanceUSD}$</b>`,
    ``,
    `💳 <b>Общий баланс:</b>`,
    `  🇺🇦 Гривны: <b>${balanceUAH}₴</b>`,
    `  🇺🇸 Доллары: <b>${balanceUSD}$</b>`,
    ``,
    `📋 <b>Последние операции:</b>`,
    recentLines || 'Операций пока нет'
  ].join('\n'), { parse_mode: 'HTML', reply_markup: mainMenu() });
});

bot.action('view_categories', (ctx) => {
  const rows = db.prepare(`SELECT id, type, name FROM categories ORDER BY type, name`).all();
  const text = rows.map(r => `${r.type === 'income' ? 'Доход' : 'Расход'} • ${r.name}`).join('\n') || 'Категорий пока нет';
  ctx.reply(text);
});

bot.action('invite_user', (ctx) => {
  const userId = ctx.from.id;
  
  // Генерируем уникальный код приглашения
  const inviteCode = Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
  
  // Сохраняем приглашение в базу данных
  db.prepare(`
    INSERT INTO invitations (invite_code, created_by)
    VALUES (?, ?)
  `).run(inviteCode, userId);
  
  // Получаем информацию о боте
  const botInfo = ctx.botInfo;
  const botUsername = botInfo.username;
  
  // Формируем пригласительную ссылку
  const inviteLink = `https://t.me/${botUsername}?start=invite_${inviteCode}`;
  
  ctx.replyWithPhoto(
    { url: 'https://images.unsplash.com/photo-1554224155-6726b3ff858f?w=800&h=600&fit=crop&crop=center' },
    {
      caption: `🎉 <b>✨ Пригласительная ссылка создана! ✨</b>\n\n📋 Отправьте эту ссылку другу:\n\n🔗 <code>${inviteLink}</code>\n\n👤 По этой ссылке человек сможет:\n• 💰 Добавлять доходы и расходы\n• 📊 Просматривать общий отчет\n• 👀 Видеть все операции\n\n⚠️ Ссылка действительна до отзыва`,
      parse_mode: 'HTML'
    }
  );
});

// Дополнительные обработчики для главного меню
bot.action('manage_invites', (ctx) => {
  ctx.reply('⚙️ <b>Управление</b>\n\nВыберите действие:', {
    reply_markup: {
      inline_keyboard: [
        [{ text: '👥 Мои приглашения', callback_data: 'view_my_invites' }],
        [{ text: '🌐 Сменить язык', callback_data: 'change_language' }],
        [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
      ]
    },
    parse_mode: 'HTML'
  });
});

bot.action('view_my_invites', (ctx) => {
  const userId = ctx.from.id;
  
  // Получаем активные приглашения пользователя
  const invitations = db.prepare(`
    SELECT invite_code, created_at 
    FROM invitations 
    WHERE created_by = ? AND is_active = 1
    ORDER BY created_at DESC
  `).all(userId);
  
  if (invitations.length === 0) {
    ctx.reply('У вас нет активных приглашений.', { reply_markup: mainMenu() });
    return;
  }
  
  const botInfo = ctx.botInfo;
  const botUsername = botInfo.username;
  
  let message = '📋 <b>Ваши активные приглашения:</b>\n\n';
  
  invitations.forEach((invite, index) => {
    const inviteLink = `https://t.me/${botUsername}?start=invite_${invite.invite_code}`;
    const date = new Date(invite.created_at).toLocaleDateString('ru-RU');
    message += `${index + 1}. <code>${inviteLink}</code>\n   Создано: ${date}\n\n`;
  });
  
  message += '💡 Для отзыва приглашения обратитесь к администратору.';
  
  ctx.reply(message, { parse_mode: 'HTML', reply_markup: mainMenu() });
});

bot.action('change_language', (ctx) => {
  ctx.reply('🌐 <b>Выберите язык:</b>', {
    reply_markup: {
      inline_keyboard: [
        [{ text: '🇷🇺 Русский', callback_data: 'lang_ru' }],
        [{ text: '🇺🇸 English', callback_data: 'lang_en' }],
        [{ text: '🇺🇦 Українська', callback_data: 'lang_uk' }],
        [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
      ]
    },
    parse_mode: 'HTML'
  });
});

bot.action(/^lang_(ru|en|uk)$/, (ctx) => {
  const language = ctx.match[1];
  const userId = ctx.from.id;
  
  setUserLanguage(userId, language);
  
  const languageNames = {
    'ru': '🇷🇺 Русский',
    'en': '🇺🇸 English', 
    'uk': '🇺🇦 Українська'
  };
  
  ctx.reply(`✅ <b>Язык изменен на ${languageNames[language]}</b>`, {
    parse_mode: 'HTML',
    reply_markup: mainMenu()
  });
});

bot.action('clear_history', (ctx) => {
  ctx.session = { step: 'confirm_clear' };
  ctx.reply('⚠️ <b>ВНИМАНИЕ! Это удалит ВСЕ транзакции навсегда!</b>\n\nПодтверди действие:', {
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [{ text: '✅ Да, удалить всё', callback_data: 'confirm_clear' }],
        [{ text: '❌ Отмена', callback_data: 'cancel_clear' }]
      ]
    }
  });
});

bot.action('confirm_clear', (ctx) => {
  if (ctx.session?.step === 'confirm_clear') {
    // Удаляем все транзакции
    const result = db.prepare('DELETE FROM transactions').run();
    
    ctx.reply(`🗑️ <b>История очищена! Удалено ${result.changes} записей.</b>`, { 
      parse_mode: 'HTML',
      reply_markup: mainMenu() 
    });
    ctx.session = {};
  } else {
    ctx.reply('Операция отменена.', { reply_markup: mainMenu() });
  }
});

bot.action('cancel_clear', (ctx) => {
  ctx.session = {};
  ctx.reply('Операция отменена.', { reply_markup: mainMenu() });
});

// Обработчики для комментариев
bot.action('skip_comment', (ctx) => {
  if (ctx.session?.step === 'enter_comment') {
    const comment = null;
    
    const userId = ctx.from.id;
    const type = ctx.session.type;
    const categoryId = ctx.session.categoryId;
    const categoryName = ctx.session.categoryName;
    const amount = ctx.session.amount;
    const isShared = ctx.session.isShared || false;
    
    // Формируем заметку
    const finalNote = comment || null;
    
    db.prepare(`
      INSERT INTO transactions (user_id, type, category_id, amount, currency, note, is_shared)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(userId, type, categoryId, amount, ctx.session.currency || 'UAH', finalNote, isShared ? 1 : 0);

    const userName = ctx.from.first_name || 'Пользователь';
    const sharedText = isShared ? ' 👥' : ' 👤';
    const currency = ctx.session.currency === 'USD' ? '$' : '₴';
    
    
    // Красивое уведомление о внесении транзакции
    if (type === 'income') {
      ctx.reply(`🎉 <b>💰 Доход внесен на баланс!</b>\n\n💎 Сумма: <b>${amount}${currency}</b>\n📁 Категория: <b>${categoryName}</b>`, { 
        parse_mode: 'HTML',
        reply_markup: mainMenu() 
      });
  } else {
      ctx.reply(`💸 <b>Расход зафиксирован!</b>\n\n💎 Сумма: <b>${amount}${currency}</b>\n📁 Категория: <b>${categoryName}</b>`, { 
        parse_mode: 'HTML',
        reply_markup: mainMenu() 
      });
    }
    
    ctx.session = {};
  }
});

bot.action('cancel_operation', (ctx) => {
  ctx.session = {};
  ctx.reply('🎯 <b>Выберите действие:</b>', {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '💰 Доход', callback_data: 'add_income' },
          { text: '💸 Расход', callback_data: 'add_expense' }
        ],
        [
          { text: '📊 Отчет', callback_data: 'view_report' },
          { text: '📁 Категории', callback_data: 'view_categories' }
        ],
        [
          { text: '💱 Конвертация валют', callback_data: 'currency_conversion' }
        ],
        [
          { text: '👥 Пригласить пользователя', callback_data: 'invite_user' },
          { text: '⚙️ Управление', callback_data: 'manage_invites' }
        ],
        [
          { text: '🗑️ Очистить историю', callback_data: 'clear_history' }
        ]
      ]
    },
    parse_mode: 'HTML'
  });
});

// Обработчик конвертации валют
bot.action('currency_conversion', (ctx) => {
  ctx.reply('💱 <b>Конвертация валют</b>\n\nВыберите направление конвертации:', {
    reply_markup: {
      inline_keyboard: [
        [{ text: '🇺🇦 ₴ → 🇺🇸 $', callback_data: 'convert_UAH_to_USD' }],
        [{ text: '🇺🇸 $ → 🇺🇦 ₴', callback_data: 'convert_USD_to_UAH' }],
        [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
      ]
    },
    parse_mode: 'HTML'
  });
});

bot.action('convert_UAH_to_USD', (ctx) => {
  ctx.session = { step: 'enter_conversion_from', from: 'UAH', to: 'USD' };
  ctx.reply('🇺🇦 <b>Введите сумму ₴, которую отдали:</b>', {
    reply_markup: {
      inline_keyboard: [
        [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
      ]
    },
    parse_mode: 'HTML'
  });
});

bot.action('convert_USD_to_UAH', (ctx) => {
  ctx.session = { step: 'enter_conversion_from', from: 'USD', to: 'UAH' };
  ctx.reply('🇺🇸 <b>Введите сумму $, которую отдали:</b>', {
    reply_markup: {
      inline_keyboard: [
        [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
      ]
    },
    parse_mode: 'HTML'
  });
});

// Кнопка "Старт"
bot.hears('🚀 Старт', (ctx) => {
  ctx.reply('🎯 <b>Выберите действие:</b>', {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '💰 Доход', callback_data: 'add_income' },
          { text: '💸 Расход', callback_data: 'add_expense' }
        ],
        [
          { text: '📊 Отчет', callback_data: 'view_report' },
          { text: '📁 Категории', callback_data: 'view_categories' }
        ],
        [
          { text: '💱 Конвертация валют', callback_data: 'currency_conversion' }
        ],
        [
          { text: '👥 Пригласить пользователя', callback_data: 'invite_user' },
          { text: '⚙️ Управление', callback_data: 'manage_invites' }
        ],
        [
          { text: '🗑️ Очистить историю', callback_data: 'clear_history' }
        ]
      ]
    },
    parse_mode: 'HTML'
  });
});

// Отмена
bot.hears('❌ Отмена', (ctx) => {
  ctx.session = {};
  ctx.reply('Операция отменена.', { reply_markup: mainMenu() });
});

bot.hears('📁 Категории', (ctx) => {
  const rows = db.prepare(`SELECT id, type, name FROM categories ORDER BY type, name`).all();
  const text = rows.map(r => `${r.type === 'income' ? 'Доход' : 'Расход'} • ${r.name}`).join('\n') || 'Категорий пока нет';
  ctx.reply(text, { reply_markup: mainMenu() });
});

bot.hears('📊 Отчет', (ctx) => {
  // Получаем общие доходы и расходы
  const totalIncome = db.prepare(`
    SELECT ROUND(SUM(amount), 2) AS total
    FROM transactions
    WHERE type = 'income' AND date(created_at) = date('now')
  `).get()?.total || 0;

  const totalExpense = db.prepare(`
    SELECT ROUND(SUM(amount), 2) AS total
    FROM transactions
    WHERE type = 'expense' AND date(created_at) = date('now')
  `).get()?.total || 0;

  // Получаем последние 5 транзакций
  const recentTransactions = db.prepare(`
    SELECT t.amount, t.type, t.note, t.created_at, u.first_name, t.is_shared
    FROM transactions t
    LEFT JOIN users u ON u.user_id = t.user_id
    ORDER BY t.created_at DESC
    LIMIT 5
  `).all();
  
  // Вычисляем общий баланс
  const totalBalance = totalIncome - totalExpense;
  const balanceIcon = totalBalance > 0 ? '💚' : totalBalance < 0 ? '❤️' : '⚪';
  
  const recentLines = recentTransactions.map(t => {
    const user = t.first_name || 'Неизвестный';
    const shared = t.is_shared ? '👥' : '👤';
    const type = t.type === 'income' ? '+' : '-';
    const date = new Date(t.created_at).toLocaleDateString('ru-RU');
    
    return `${shared} ${user}: ${type}${t.amount}₴ ${t.note ? `(${t.note})` : ''} - ${date}`;
  }).join('\n');

  ctx.reply([
    `💰 Отчет на сегодня:`,
    ``,
    `Доходы: ${totalIncome}₴`,
    `Расходы: ${totalExpense}₴`,
    ``,
    `💳 Баланс:`,
    `  ${balanceIcon} Общий баланс: ${totalBalance}₴`,
    ``,
    `📋 Последние операции:`,
    recentLines || 'Операций пока нет'
  ].join('\n'), { reply_markup: mainMenu() });
});

bot.hears('👥 Пригласить пользователя', (ctx) => {
  const userId = ctx.from.id;
  
  // Генерируем уникальный код приглашения
  const inviteCode = Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
  
  // Сохраняем приглашение в базу данных
  db.prepare(`
    INSERT INTO invitations (invite_code, created_by)
    VALUES (?, ?)
  `).run(inviteCode, userId);
  
  // Получаем информацию о боте
  const botInfo = ctx.botInfo;
  const botUsername = botInfo.username;
  
  // Формируем пригласительную ссылку
  const inviteLink = `https://t.me/${botUsername}?start=invite_${inviteCode}`;
  
  ctx.reply([
    `🎉 Пригласительная ссылка создана!`,
    ``,
    `📋 Отправьте эту ссылку другу:`,
    ``,
    `${inviteLink}`,
    ``,
    `👤 По этой ссылке человек сможет:`,
    `• Добавлять доходы и расходы`,
    `• Просматривать общий отчет`,
    `• Видеть все операции`,
    ``,
    `⚠️ Ссылка действительна до отзыва`
  ].join('\n'), { reply_markup: mainMenu() });
});

bot.hears('⚙️ Управление', (ctx) => {
  const userId = ctx.from.id;
  
  // Получаем активные приглашения пользователя
  const invitations = db.prepare(`
    SELECT invite_code, created_at 
    FROM invitations 
    WHERE created_by = ? AND is_active = 1
    ORDER BY created_at DESC
  `).all(userId);
  
  if (invitations.length === 0) {
    ctx.reply('У вас нет активных приглашений.', mainMenu());
    return;
  }
  
  const botInfo = ctx.botInfo;
  const botUsername = botInfo.username;
  
  let message = '📋 Ваши активные приглашения:\n\n';
  
  invitations.forEach((invite, index) => {
    const inviteLink = `https://t.me/${botUsername}?start=invite_${invite.invite_code}`;
    const date = new Date(invite.created_at).toLocaleDateString('ru-RU');
    message += `${index + 1}. ${inviteLink}\n   Создано: ${date}\n\n`;
  });
  
  message += '💡 Для отзыва приглашения обратитесь к администратору.';
  
  ctx.reply(message, mainMenu());
});

bot.hears('🗑️ Очистить историю', (ctx) => {
  ctx.session = { step: 'confirm_clear' };
  ctx.reply('⚠️ ВНИМАНИЕ! Это удалит ВСЕ транзакции навсегда!\n\nПодтверди действие:', 
    Markup.keyboard([
      ['✅ Да, удалить всё'],
      ['❌ Отмена']
    ]).resize()
  );
});

bot.hears('✅ Да, удалить всё', (ctx) => {
  if (ctx.session?.step === 'confirm_clear') {
    // Удаляем все транзакции
    const result = db.prepare('DELETE FROM transactions').run();
    
    ctx.reply(`🗑️ История очищена! Удалено ${result.changes} записей.`, mainMenu());
    ctx.session = {};
  } else {
    ctx.reply('Операция отменена.', mainMenu());
  }
});

// Обработка текстовых сообщений
bot.on('text', (ctx) => {
  const text = ctx.message.text.trim();
  
  // Отладочная информация
  console.log('Получено сообщение:', text);
  console.log('Текущая сессия:', ctx.session);
  
  // Если пользователь на шаге выбора категории
  if (ctx.session?.step === 'choose_category') {
    const type = ctx.session.type;
    
    // Проверяем, ввел ли пользователь число (сумму) вместо выбора категории
    const amount = parseFloat(text.replace(',', '.'));
    if (!isNaN(amount) && amount > 0) {
      // Автоматически выбираем первую доступную категорию
      const firstCategory = db.prepare(`
        SELECT id, name FROM categories 
        WHERE type = ? 
        ORDER BY name 
        LIMIT 1
      `).get(type);
      
      if (!firstCategory) {
        ctx.reply('Нет доступных категорий. Обратитесь к администратору.');
        return;
      }
      
      ctx.session.categoryId = firstCategory.id;
      ctx.session.categoryName = firstCategory.name;
      ctx.session.amount = amount;
      ctx.session.step = 'enter_comment';
      
      const currency = ctx.session.currency === 'USD' ? '$' : '₴';
      ctx.reply(`💬 <b>Добавь комментарий к операции (${amount}${currency} - ${firstCategory.name}):</b>`, { 
        reply_markup: {
          inline_keyboard: [
            [{ text: '⏭️ Пропустить', callback_data: 'skip_comment' }],
            [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
          ]
        },
        parse_mode: 'HTML' 
      });
      return;
    }
    
    // Обычная логика выбора категории по имени
    const category = db.prepare(`
      SELECT id, name FROM categories 
      WHERE name = ? AND type = ?
    `).get(text, type);
    
    if (category) {
      ctx.session.categoryId = category.id;
      ctx.session.categoryName = category.name;
      ctx.session.step = 'enter_amount';
      
      const currency = ctx.session.currency === 'USD' ? '$' : '₴';
      ctx.reply(`💰 <b>Введи сумму в ${currency}:</b>`, { 
        reply_markup: {
          inline_keyboard: [
            [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
          ]
        },
        parse_mode: 'HTML' 
      });
    } else {
      ctx.reply('Пожалуйста, выбери категорию из списка выше.');
    }
    return;
  }
  
  // Если пользователь на шаге ввода суммы
  if (ctx.session?.step === 'enter_amount') {
    const amount = parseFloat(text.replace(',', '.'));
    
    if (isNaN(amount) || amount <= 0) {
      ctx.reply('Пожалуйста, введи корректную сумму (только цифры):');
      return;
    }
    
    ctx.session.amount = amount;
    ctx.session.step = 'enter_comment';
    ctx.reply('💬 <b>Добавь комментарий к операции:</b>', { 
      reply_markup: {
        inline_keyboard: [
          [{ text: '⏭️ Пропустить', callback_data: 'skip_comment' }],
          [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
        ]
      },
      parse_mode: 'HTML' 
    });
    return;
  }
  
  // Если пользователь на шаге ввода суммы, которую отдали при конвертации
  if (ctx.session?.step === 'enter_conversion_from') {
    const amount = parseFloat(text.replace(',', '.'));
    
    if (isNaN(amount) || amount <= 0) {
      ctx.reply('Пожалуйста, введи корректную сумму (только цифры):');
      return;
    }
    
    ctx.session.fromAmount = amount;
    ctx.session.step = 'enter_conversion_to';
    
    const toSymbol = ctx.session.to === 'USD' ? '$' : '₴';
    const toFlag = ctx.session.to === 'USD' ? '🇺🇸' : '🇺🇦';
    ctx.reply(`${toFlag} <b>Введите сумму ${toSymbol}, которую получили:</b>`, {
      reply_markup: {
        inline_keyboard: [
          [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
        ]
      },
      parse_mode: 'HTML'
    });
    return;
  }
  
  // Если пользователь на шаге ввода суммы, которую получили при конвертации
  if (ctx.session?.step === 'enter_conversion_to') {
    const amount = parseFloat(text.replace(',', '.'));
    
    if (isNaN(amount) || amount <= 0) {
      ctx.reply('Пожалуйста, введи корректную сумму (только цифры):');
      return;
    }
    
    const fromAmount = ctx.session.fromAmount;
    const fromSymbol = ctx.session.from === 'USD' ? '$' : '₴';
    const toSymbol = ctx.session.to === 'USD' ? '$' : '₴';
    
    // Создаем транзакции для конвертации
    const userId = ctx.from.id;
    const note = `Конвертация ${fromAmount}${fromSymbol} → ${amount}${toSymbol}`;
    
    // Расход в исходной валюте
    db.prepare(`
      INSERT INTO transactions (user_id, type, category_id, amount, currency, note, is_shared)
      VALUES (?, 'expense', NULL, ?, ?, ?, 0)
    `).run(userId, fromAmount, ctx.session.from, note);
    
    // Доход в целевой валюте
    db.prepare(`
      INSERT INTO transactions (user_id, type, category_id, amount, currency, note, is_shared)
      VALUES (?, 'income', NULL, ?, ?, ?, 0)
    `).run(userId, amount, ctx.session.to, note);
    
    ctx.reply(`✅ <b>Конвертация выполнена!</b>\n\n💸 Отдали: <b>${fromAmount}${fromSymbol}</b>\n💰 Получили: <b>${amount}${toSymbol}</b>`, { 
      parse_mode: 'HTML',
      reply_markup: mainMenu() 
    });
    
    ctx.session = {};
    return;
  }
  
  // Если пользователь на шаге ввода комментария
  if (ctx.session?.step === 'enter_comment') {
    const comment = text;
    
    const userId = ctx.from.id;
    const type = ctx.session.type;
    const categoryId = ctx.session.categoryId;
    const categoryName = ctx.session.categoryName;
    const amount = ctx.session.amount;
    const isShared = ctx.session.isShared || false;
    
    // Формируем заметку
    const finalNote = comment || null;
    
    db.prepare(`
      INSERT INTO transactions (user_id, type, category_id, amount, currency, note, is_shared)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(userId, type, categoryId, amount, ctx.session.currency || 'UAH', finalNote, isShared ? 1 : 0);
    
    const userName = ctx.from.first_name || 'Пользователь';
    const typeText = type === 'income' ? 'доход' : 'расход';
    const sharedText = isShared ? ' 👥 (совместный)' : ' 👤';
    const commentText = comment ? ` - ${comment}` : '';
    
    ctx.reply(`✅ ${userName} добавил ${typeText}: ${amount}₴ (${categoryName})${commentText}${sharedText}`, mainMenu());
    
    if (isShared) {
      ctx.reply(`💕 Совместная операция! Оба видите эту запись в общем отчете.`);
    } else {
      ctx.reply(`📊 Все операции видны обоим в общем отчете!`);
    }
    
    ctx.session = {};
    return;
  }
  
  // Быстрый ввод: "+1200 зарплата" or "-350 кафе"
  const m = text.match(/^([+\-])\s*(\d+(?:[.,]\d{1,2})?)(?:\s+(.+))?$/);
  if (m) {
    const sign = m[1] === '+' ? 1 : -1;
    const amount = Math.abs(parseFloat(m[2].replace(',', '.')));
    const note = m[3]?.trim() || null;

    const type = sign > 0 ? 'income' : 'expense';
    const userId = ctx.from.id;
    
    // check if it's a shared expense
    const isShared = note && (
      note.toLowerCase().includes('на двоих') || 
      note.toLowerCase().includes('свидание') ||
      note.toLowerCase().includes('подарки')
    );

    // try map note to category by name (optional)
    let categoryId = null;
    if (note) {
      const cat = db.prepare(`
        SELECT id FROM categories
        WHERE lower(name) = lower(?)
        AND type = ?
        LIMIT 1
      `).get(note, type);
      if (cat) categoryId = cat.id;
    }

    db.prepare(`
      INSERT INTO transactions (user_id, type, category_id, amount, note, is_shared)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(userId, type, categoryId, amount, note, isShared ? 1 : 0);

    const userName = ctx.from.first_name || 'Пользователь';
    const sharedText = isShared ? ' 👥' : ' 👤';
    
    
    // Красивое уведомление о внесении транзакции
    if (type === 'income') {
      ctx.reply(`🎉 <b>💰 Доход внесен на баланс!</b>\n\n💎 Сумма: <b>${amount}${currency}</b>\n📁 Категория: <b>${categoryName}</b>`, { 
        parse_mode: 'HTML',
        reply_markup: mainMenu() 
      });
    } else {
      ctx.reply(`💸 <b>Расход зафиксирован!</b>\n\n💎 Сумма: <b>${amount}${currency}</b>\n📁 Категория: <b>${categoryName}</b>`, { 
        parse_mode: 'HTML',
        reply_markup: mainMenu() 
      });
    }
  }
});

bot.launch().then(() => {
  console.log('Bot is running (long polling)…');
});

// graceful stop
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
