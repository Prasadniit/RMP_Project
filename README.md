# Fuel Portal

## Run locally

1. Install Node.js 20+ and MariaDB 10.6+.
2. Run `npm install`.
3. Import `database.sql` into MariaDB.
4. Copy `.env.example` to `.env` and set the database credentials.
5. Run `node server.js`, then open the URL printed in the terminal (normally `http://localhost:3000`). If that port is already used by another app, the portal automatically tries the next port, such as `http://localhost:3001`.

`node server.js` starts both the backend and the React frontend in one process. For a production static bundle, run `npm run build` once; `node server.js` will then serve that bundle.

## Admin

Open `http://localhost:<printed-port>/admin`. The supplied starter account is `admin` / `admin123`; change this account before production use. In the admin portal, edit public content, post fuel reports/stations, upload PDF attachments, and remove published records.

Uploaded PDFs are stored in `uploads/`; ensure this folder is writable on your server.

## Contact-form email (SMTP)

Add the `SMTP_*` values from `.env.example` to your `.env` file. For Gmail, use an App Password (not your normal Gmail password) and set `CONTACT_TO=prasadkm@gmail.com`. Contact messages are saved in MariaDB and emailed to this address once SMTP is configured.
