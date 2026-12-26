const express = require('express');
const { randomBytes } = require('node:crypto');
const path = require('node:path');
const { openDb, verify } = require('./db');

const DEPARTMENTS = ['Engineering', 'Design', 'Sales', 'Human Resources', 'Finance'];
const STATUSES = ['Active', 'On leave', 'Inactive'];
const SORTS = ['name', 'department', 'joined'];
const TTL = 8 * 3600 * 1000;

function validate(b = {}) {
  const v = {
    name: String(b.name ?? '').trim(), email: String(b.email ?? '').trim().toLowerCase(),
    department: b.department, title: String(b.title ?? '').trim(),
    salary: Number(b.salary), joined: String(b.joined ?? ''), status: b.status,
  };
  const errors = [];
  if (v.name.length < 2 || v.name.length > 80) errors.push('Name must be 2 to 80 characters');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) errors.push('Enter a valid email');
  if (!DEPARTMENTS.includes(v.department)) errors.push('Choose a department');
  if (v.title.length < 2 || v.title.length > 80) errors.push('Job title must be 2 to 80 characters');
  if (b.salary === '' || !(v.salary >= 0 && v.salary <= 1e8)) errors.push('Enter a valid salary');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.joined) || Number.isNaN(Date.parse(v.joined))) errors.push('Choose a joining date');
  if (!STATUSES.includes(v.status)) errors.push('Choose a status');
  return { v, errors };
}

function createApp(dbPath = process.env.DB_PATH || 'ems.db') {
  const db = openDb(dbPath);
  const app = express();
  const attempts = new Map();
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com",
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
    });
    next();
  });
  app.use(express.json({ limit: '10kb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  const token = req => (req.headers.cookie || '').match(/(?:^|; )sid=([a-f0-9]+)/)?.[1] || '';
  const auth = (req, res, next) => {
    req.user = db.prepare('SELECT u.email, u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE token=? AND expires>?')
      .get(token(req), Date.now());
    req.user ? next() : res.status(401).json({ error: 'Sign in to continue' });
  };
  const admin = (req, res, next) =>
    req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Only admins can change records' });
  const cookie = (value, age) =>
    `sid=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`;
  const redact = (req, row) => { if (req.user.role !== 'admin') delete row.salary; return row; };

  app.post('/api/login', (req, res) => {
    const now = Date.now();
    let a = attempts.get(req.ip);
    if (!a || a.reset < now) attempts.set(req.ip, a = { n: 0, reset: now + 15 * 60000 });
    if (a.n >= 10) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes' });
    const user = db.prepare('SELECT * FROM users WHERE email=?').get(String(req.body?.email ?? '').toLowerCase());
    if (!user || !verify(String(req.body?.password ?? ''), user.password)) {
      a.n++;
      return res.status(401).json({ error: 'Email or password is incorrect' });
    }
    attempts.delete(req.ip);
    const t = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(t, user.id, now + TTL);
    res.set('Set-Cookie', cookie(t, TTL / 1000)).json({ email: user.email, role: user.role });
  });
  app.post('/api/logout', (req, res) => {
    db.prepare('DELETE FROM sessions WHERE token=?').run(token(req));
    res.set('Set-Cookie', cookie('', 0)).status(204).end();
  });
  app.get('/api/me', auth, (req, res) => res.json({ ...req.user, departments: DEPARTMENTS, statuses: STATUSES }));

  app.get('/api/stats', auth, (req, res) => {
    const totals = db.prepare("SELECT COUNT(*) total, COALESCE(SUM(status='Active'),0) active, COALESCE(SUM(status='On leave'),0) leave, COALESCE(SUM(CASE WHEN status!='Inactive' THEN salary END),0) payroll FROM employees").get();
    if (req.user.role !== 'admin') delete totals.payroll;
    res.json({ ...totals, byDepartment: db.prepare('SELECT department, COUNT(*) count FROM employees GROUP BY department ORDER BY count DESC').all() });
  });

  const filtered = q => {
    const like = `%${String(q.search ?? '').replace(/[\\%_]/g, '\\$&')}%`;
    const where = ["(name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\')"];
    const args = [like, like, like];
    for (const key of ['department', 'status']) if (q[key]) { where.push(`${key}=?`); args.push(String(q[key])); }
    const sort = SORTS.includes(q.sort) ? q.sort : 'name';
    return { sql: `FROM employees WHERE ${where.join(' AND ')}`, args, order: `ORDER BY ${sort} ${q.sort === 'joined' ? 'DESC' : 'ASC'}, id` };
  };

  app.get('/api/employees', auth, (req, res) => {
    const f = filtered(req.query);
    const total = db.prepare(`SELECT COUNT(*) n ${f.sql}`).get(...f.args).n;
    const pages = Math.max(1, Math.ceil(total / 8));
    const page = Math.min(pages, Math.max(1, parseInt(req.query.page) || 1));
    const rows = db.prepare(`SELECT * ${f.sql} ${f.order} LIMIT 8 OFFSET ?`).all(...f.args, (page - 1) * 8);
    res.json({ rows: rows.map(r => redact(req, r)), total, page, pages });
  });

  app.get('/api/export.csv', auth, admin, (req, res) => {
    const f = filtered(req.query);
    const cols = ['name', 'email', 'department', 'title', 'salary', 'joined', 'status'];
    const cell = x => `"${String(x).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
    const lines = db.prepare(`SELECT * ${f.sql} ${f.order}`).all(...f.args).map(r => cols.map(c => cell(r[c])).join(','));
    res.attachment('employees.csv').send([cols.join(','), ...lines].join('\r\n'));
  });

  const save = (req, res) => {
    const { v, errors } = validate(req.body);
    if (errors.length) return res.status(400).json({ error: errors.join('. ') });
    const values = [v.name, v.email, v.department, v.title, v.salary, v.joined, v.status];
    try {
      const id = req.params.id;
      const result = id
        ? db.prepare('UPDATE employees SET name=?,email=?,department=?,title=?,salary=?,joined=?,status=? WHERE id=?').run(...values, id)
        : db.prepare('INSERT INTO employees(name,email,department,title,salary,joined,status) VALUES(?,?,?,?,?,?,?)').run(...values);
      if (!result.changes) return res.status(404).json({ error: 'Employee not found' });
      res.status(id ? 200 : 201).json({ id: Number(id || result.lastInsertRowid), ...v });
    } catch (e) {
      if (/UNIQUE/.test(e.message)) return res.status(409).json({ error: 'That email is already in use' });
      throw e;
    }
  };
  app.post('/api/employees', auth, admin, save);
  app.put('/api/employees/:id', auth, admin, save);
  app.delete('/api/employees/:id', auth, admin, (req, res) => {
    const { changes } = db.prepare('DELETE FROM employees WHERE id=?').run(req.params.id);
    changes ? res.status(204).end() : res.status(404).json({ error: 'Employee not found' });
  });
  return app;
}

if (require.main === module) {
  const port = process.env.PORT || 3000;
  createApp().listen(port, () => console.log(`Running at http://localhost:${port}`));
}
module.exports = { createApp };
