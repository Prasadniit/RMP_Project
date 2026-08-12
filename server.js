require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const nodemailer = require('nodemailer');

const app = express();
const port = Number(process.env.PORT || 3000);
const secret = process.env.JWT_SECRET || 'development-secret-change-me';
const uploadsDir = path.join(__dirname, 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });
const storage = multer.diskStorage({
  destination: uploadsDir,
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`)
});
const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 }, fileFilter: (_req, file, cb) => cb(null, file.mimetype === 'application/pdf') });
app.use(express.json());
app.use('/uploads', express.static(uploadsDir));

let pool;
const demo = {
  content: { about_text: 'Fuel Portal is committed to delivering dependable fuel information and a trusted station network across Sri Lanka.', contact_address: 'Fuel Portal\nABC Avenue\nColombo, Sri Lanka', contact_email: 'info@fuelportal.lk', contact_phone: '+94 11 234 5678', slider_images: [] },
  reports: [{ id: 1, report_date: '2026-08-01', title: 'August Fuel Price Report', description: 'Latest fuel price update.' }],
  stations: [{ id: 1, city: 'Colombo', station_name: 'Fuel Portal Colombo', address: '123 Galle Road, Colombo 03' }, { id: 2, city: 'Kandy', station_name: 'Fuel Portal Kandy', address: '45 Peradeniya Road, Kandy' }]
};
async function db() {
  if (pool) return pool;
  if (!process.env.DB_NAME) return null;
  pool = mysql.createPool({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME, waitForConnections: true, connectionLimit: 5 });
  await pool.query('SELECT 1');
  return pool;
}
function requireAdmin(req, res, next) { try { req.admin = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), secret); next(); } catch { res.status(401).json({ message: 'Please sign in as an administrator.' }); } }
async function query(sql, values) { const connection = await db(); if (!connection) return null; const [rows] = await connection.query(sql, values); return rows; }
async function sendContactEmail({ name, email, phone, message }) {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) throw new Error('SMTP is not configured. Add SMTP credentials to .env.');
  const transporter = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: process.env.SMTP_SECURE === 'true', auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
  await transporter.sendMail({ from: `Fuel Portal <${process.env.SMTP_USER}>`, to: process.env.CONTACT_TO || 'prasadkm@gmail.com', replyTo: email, subject: `Fuel Portal contact: ${name}`, text: `Name: ${name}\nEmail: ${email}\nTelephone: ${phone || 'Not provided'}\n\nMessage:\n${message}` });
}

app.get('/api/public', async (_req, res) => { try { const connection = await db(); if (!connection) return res.json(demo); const [content] = await connection.query('SELECT * FROM site_content WHERE id = 1'); const [reports] = await connection.query('SELECT * FROM fuel_reports ORDER BY report_date DESC'); const [stations] = await connection.query('SELECT * FROM fuel_stations ORDER BY city, station_name'); res.json({ content: { ...content[0], slider_images: JSON.parse(content[0]?.slider_images || '[]') }, reports, stations }); } catch (error) { res.status(500).json({ message: 'Could not load website data.' }); } });
app.post('/api/contact', async (req, res) => { const { name, email, phone, message } = req.body; if (!name || !email || !message) return res.status(400).json({ message: 'Name, email, and message are required.' }); try { await query('INSERT INTO contact_messages (name, email, phone, message) VALUES (?, ?, ?, ?)', [name, email, phone || null, message]); await sendContactEmail({ name, email, phone, message }); res.status(201).json({ message: 'Thank you. Your message has been sent to our team.' }); } catch (error) { res.status(502).json({ message: error.message || 'Could not send your message.' }); } });
app.post('/api/admin/login', async (req, res) => { const { username, password } = req.body; try { const connection = await db(); let admin; if (connection) { const [rows] = await connection.query('SELECT * FROM admins WHERE username = ?', [username]); admin = rows[0]; if (!admin || !(await bcrypt.compare(password || '', admin.password_hash))) return res.status(401).json({ message: 'Invalid username or password.' }); } else { if (username !== 'admin' || password !== 'admin123') return res.status(401).json({ message: 'Invalid username or password.' }); admin = { id: 1, username }; } res.json({ token: jwt.sign({ id: admin.id, username: admin.username }, secret, { expiresIn: '8h' }) }); } catch { res.status(500).json({ message: 'Login is unavailable.' }); } });
app.get('/api/admin/session', requireAdmin, (req, res) => res.json({ username: req.admin.username }));
app.post('/api/admin/password', requireAdmin, async (req, res) => {
  const { current_password, new_password } = req.body;
  if (!current_password || !new_password || new_password.length < 8) return res.status(400).json({ message: 'Use a new password with at least 8 characters.' });
  try {
    const connection = await db();
    if (!connection) return res.status(501).json({ message: 'Password changes require MariaDB configuration.' });
    const [rows] = await connection.query('SELECT password_hash FROM admins WHERE username = ?', [req.admin.username]);
    if (!rows[0] || !(await bcrypt.compare(current_password, rows[0].password_hash))) return res.status(400).json({ message: 'Your current password is incorrect.' });
    await connection.query('UPDATE admins SET password_hash = ? WHERE username = ?', [await bcrypt.hash(new_password, 12), req.admin.username]);
    res.json({ message: 'Password changed successfully.' });
  } catch { res.status(500).json({ message: 'Could not change password.' }); }
});
app.post('/api/admin/admins', requireAdmin, async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password || password.length < 8) return res.status(400).json({ message: 'Username and a password of at least 8 characters are required.' });
  try {
    const connection = await db();
    if (!connection) return res.status(501).json({ message: 'Creating administrators requires MariaDB configuration.' });
    await connection.query('INSERT INTO admins (username, password_hash) VALUES (?, ?)', [username.trim(), await bcrypt.hash(password, 12)]);
    res.status(201).json({ message: 'New administrator created successfully.' });
  } catch (error) { res.status(error.code === 'ER_DUP_ENTRY' ? 409 : 500).json({ message: error.code === 'ER_DUP_ENTRY' ? 'That username already exists.' : 'Could not create administrator.' }); }
});
app.put('/api/admin/content', requireAdmin, async (req, res) => { const { site_name, about_text, contact_address, contact_email, contact_phone, slider_images } = req.body; try { const result = await query('UPDATE site_content SET site_name=?, about_text=?, contact_address=?, contact_email=?, contact_phone=?, slider_images=? WHERE id=1', [site_name || 'Fuel Portal', about_text, contact_address, contact_email, contact_phone, JSON.stringify(slider_images || [])]); if (!result) Object.assign(demo.content, { site_name, about_text, contact_address, contact_email, contact_phone, slider_images: slider_images || [] }); res.json({ message: 'Website content saved.' }); } catch { res.status(500).json({ message: 'Could not save content.' }); } });
app.post('/api/admin/reports', requireAdmin, upload.single('pdf'), async (req, res) => { const { report_date, title, description } = req.body; if (!report_date || !title) return res.status(400).json({ message: 'Date and title are required.' }); const pdf_path = req.file ? `/uploads/${req.file.filename}` : null; try { const result = await query('INSERT INTO fuel_reports (report_date, title, description, pdf_path, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?)', [report_date, title, description || null, pdf_path, req.admin.id || 1, req.admin.id || 1]); const item = { id: result?.insertId || Date.now(), report_date, title, description, pdf_path, created_by: req.admin.id || 1, updated_by: req.admin.id || 1 }; if (!result) demo.reports.unshift(item); res.status(201).json(item); } catch { res.status(500).json({ message: 'Could not post report.' }); } });
app.post('/api/admin/stations', requireAdmin, upload.single('pdf'), async (req, res) => { const { city, station_name, address } = req.body; if (!city || !station_name || !address) return res.status(400).json({ message: 'City, station name, and address are required.' }); const pdf_path = req.file ? `/uploads/${req.file.filename}` : null; try { const result = await query('INSERT INTO fuel_stations (city, station_name, address, pdf_path, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?)', [city, station_name, address, pdf_path, req.admin.id || 1, req.admin.id || 1]); const item = { id: result?.insertId || Date.now(), city, station_name, address, pdf_path, created_by: req.admin.id || 1, updated_by: req.admin.id || 1 }; if (!result) demo.stations.push(item); res.status(201).json(item); } catch { res.status(500).json({ message: 'Could not post station.' }); } });
app.put('/api/admin/reports/:id', requireAdmin, upload.single('pdf'), async (req, res) => { const { report_date, title, description } = req.body; if (!report_date || !title) return res.status(400).json({ message: 'Date and title are required.' }); try { const existing = await query('SELECT pdf_path FROM fuel_reports WHERE id = ?', [req.params.id]); const pdfPath = req.file ? `/uploads/${req.file.filename}` : existing?.[0]?.pdf_path || null; await query('UPDATE fuel_reports SET report_date=?, title=?, description=?, pdf_path=?, updated_by=? WHERE id=?', [report_date, title, description || null, pdfPath, req.admin.id || 1, req.params.id]); res.json({ message: 'Report updated successfully.' }); } catch { res.status(500).json({ message: 'Could not update report.' }); } });
app.put('/api/admin/stations/:id', requireAdmin, upload.single('pdf'), async (req, res) => { const { city, station_name, address } = req.body; if (!city || !station_name || !address) return res.status(400).json({ message: 'City, station name, and address are required.' }); try { const existing = await query('SELECT pdf_path FROM fuel_stations WHERE id = ?', [req.params.id]); const pdfPath = req.file ? `/uploads/${req.file.filename}` : existing?.[0]?.pdf_path || null; await query('UPDATE fuel_stations SET city=?, station_name=?, address=?, pdf_path=?, updated_by=? WHERE id=?', [city, station_name, address, pdfPath, req.admin.id || 1, req.params.id]); res.json({ message: 'Station updated successfully.' }); } catch { res.status(500).json({ message: 'Could not update station.' }); } });
app.delete('/api/admin/:type/:id', requireAdmin, async (req, res) => { const table = req.params.type === 'reports' ? 'fuel_reports' : req.params.type === 'stations' ? 'fuel_stations' : null; if (!table) return res.status(400).json({ message: 'Unknown record type.' }); try { const result = await query(`DELETE FROM ${table} WHERE id = ?`, [req.params.id]); if (!result) demo[req.params.type] = demo[req.params.type].filter((item) => item.id !== Number(req.params.id)); res.json({ message: 'Record removed.' }); } catch { res.status(500).json({ message: 'Could not delete record.' }); } });

async function start() {
  const dist = path.join(__dirname, 'dist');
  if (fs.existsSync(dist)) { app.use(express.static(dist)); app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html'))); }
  else { const { createServer } = await import('vite'); const vite = await createServer({ root: path.join(__dirname, 'client'), server: { middlewareMode: true } }); app.use(vite.middlewares); }
  const listen = (requestedPort) => {
    const server = app.listen(requestedPort, () => console.log(`Fuel Portal: http://localhost:${requestedPort}`));
    server.on('error', (error) => {
      if (error.code === 'EADDRINUSE') { const nextPort = requestedPort + 1; console.warn(`Port ${requestedPort} is busy. Trying http://localhost:${nextPort}`); listen(nextPort); }
      else { console.error('Server could not start:', error.message); process.exit(1); }
    });
  };
  listen(port);
}
start();
