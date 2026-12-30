// db.js — открывает базу данных SQLite и создаёт таблицы
const Database = require('better-sqlite3');
const path = require('path');

// Путь к файлу базы. На Render можно переопределить через переменную окружения DB_PATH.
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'game.db');

// Открываем базу (если файла нет — создастся автоматически)
const db = new Database(DB_PATH);

// Ускорение записи и целостность
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Создаём таблицы, если их ещё нет
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    pass_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
`);

module.exports = { db };