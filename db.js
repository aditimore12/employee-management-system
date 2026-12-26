const { DatabaseSync } = require('node:sqlite');
const { scryptSync, randomBytes, timingSafeEqual } = require('node:crypto');

const hash = (pw, salt = randomBytes(16).toString('hex')) =>
  `${salt}:${scryptSync(pw, salt, 64).toString('hex')}`;
const verify = (pw, stored) =>
  timingSafeEqual(Buffer.from(hash(pw, stored.split(':')[0])), Buffer.from(stored));

function openDb(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE, password TEXT, role TEXT);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER, expires INTEGER);
    CREATE TABLE IF NOT EXISTS employees(
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, department TEXT NOT NULL,
      title TEXT NOT NULL, salary REAL NOT NULL, joined TEXT NOT NULL, status TEXT NOT NULL);`);

  if (!db.prepare('SELECT 1 FROM users').get()) {
    const prod = process.env.NODE_ENV === 'production';
    const admin = process.env.ADMIN_PASSWORD || (!prod && 'Admin@123');
    if (!admin) throw new Error('Set ADMIN_PASSWORD before starting in production');
    const add = db.prepare('INSERT INTO users(email,password,role) VALUES(?,?,?)');
    add.run('admin@example.com', hash(admin), 'admin');
    if (!prod) add.run('viewer@example.com', hash('Viewer@123'), 'viewer');

    if (!prod) {
      const emp = db.prepare('INSERT INTO employees(name,email,department,title,salary,joined,status) VALUES(?,?,?,?,?,?,?)');
      [['Asha Kulkarni','Engineering','Backend Developer',85000,'2024-03-11','Active'],
       ['Rohan Patil','Engineering','Frontend Developer',78000,'2025-01-20','Active'],
       ['Meera Shah','Design','UI Designer',70000,'2023-07-03','On leave'],
       ['Imran Shaikh','Sales','Account Executive',62000,'2025-06-16','Active'],
       ['Neha Joshi','Human Resources','HR Manager',90000,'2022-09-05','Active'],
       ['Vikram Rao','Finance','Analyst',68000,'2024-11-25','Inactive']]
        .forEach(([n, d, t, s, j, st]) => emp.run(n, `${n.split(' ')[0].toLowerCase()}@example.com`, d, t, s, j, st));
    }
  }
  return db;
}
module.exports = { openDb, verify };
