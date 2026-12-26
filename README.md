# Staffbook: Employee Management System

A full stack employee directory built with Node.js, Express, SQLite and vanilla JavaScript.

## Features
- Sign-in with admin and viewer roles (salary data is hidden from viewers on the server)
- Add, edit and delete employees with client and server validation
- Search, filter, sort and pagination
- Headcount and payroll summary, clickable department breakdown
- CSV export with spreadsheet formula protection
- Responsive layout with light and dark themes

## Run locally
Requires Node.js 24 or newer.

    npm install
    npm start

Open http://localhost:3000

| Role | Email | Demo password |
|---|---|---|
| Admin | admin@example.com | Admin@123 |
| Viewer | viewer@example.com | Viewer@123 |

Run tests with `npm test`.

## API
| Method | Route | Access |
|---|---|---|
| POST | /api/login, /api/logout | Public |
| GET | /api/me, /api/stats, /api/employees | Signed in |
| POST, PUT, DELETE | /api/employees | Admin |
| GET | /api/export.csv | Admin |

## Security
Passwords are hashed with scrypt, sessions use HttpOnly SameSite cookies, queries are parameterized, output is escaped and a Content Security Policy is set.

## Production
Set `NODE_ENV=production` and `ADMIN_PASSWORD` on first start, and serve over HTTPS. Demo data is not created in production.
