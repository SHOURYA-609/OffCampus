require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const { rateLimit } = require('express-rate-limit');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';
const JWT_SECRET = process.env.JWT_SECRET || '';
if (JWT_SECRET.length < 32 || JWT_SECRET.includes('replace-this-with-a-long-random-secret')) {
  console.error('JWT_SECRET must be at least 32 characters. Copy .env.example to .env and set a secure secret.');
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is required. Start PostgreSQL and configure it in .env.');
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  max: Number(process.env.DB_POOL_MAX || 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", 'https://unpkg.com'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'", 'https://api.openai.com'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"]
    }
  },
  crossOriginEmbedderPolicy: false
}));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false });
const chatLimiter = rateLimit({ windowMs: 60 * 1000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false });
const apiLimiter = rateLimit({ windowMs: 60 * 1000, limit: 180, standardHeaders: 'draft-8', legacyHeaders: false });
app.use('/api', apiLimiter);

function cleanText(value, max = 5000) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
function validEmail(value) {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}
function validUuid(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function asyncRoute(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}
function setAuthCookie(res, userId) {
  const token = jwt.sign({ sub: userId }, JWT_SECRET, { expiresIn: '7d', issuer: 'offcampus', audience: 'offcampus-web' });
  res.cookie('offcampus_session', token, {
    httpOnly: true, secure: isProd, sameSite: 'lax', path: '/', maxAge: 7 * 24 * 60 * 60 * 1000
  });
}
function clearAuthCookie(res) {
  res.clearCookie('offcampus_session', { httpOnly: true, secure: isProd, sameSite: 'lax', path: '/' });
}
const auth = asyncRoute(async (req, res, next) => {
  const token = req.cookies.offcampus_session;
  if (!token) return res.status(401).json({ error: 'Please sign in to continue.' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET, { issuer: 'offcampus', audience: 'offcampus-web' });
    const result = await pool.query('SELECT id, name, email, college, department, semester, created_at FROM users WHERE id = $1', [decoded.sub]);
    if (!result.rowCount) return res.status(401).json({ error: 'Your session is no longer valid. Please sign in again.' });
    req.user = result.rows[0];
    next();
  } catch (error) {
    clearAuthCookie(res);
    return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
  }
});

async function seedStudentData(userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const schedule = [
      ['Data Structures', 'Prof. Mehta', 'Room 302', 1, '09:00', '10:00'],
      ['Database Management', 'Prof. Shah', 'Lab 204', 1, '10:30', '11:30'],
      ['Computer Networks', 'Prof. Rao', 'Room 105', 2, '12:00', '13:00'],
      ['Software Engineering', 'Prof. Kulkarni', 'Room 208', 3, '14:00', '15:00'],
      ['Operating Systems', 'Prof. Iyer', 'Room 110', 4, '09:00', '10:00']
    ];
    for (const item of schedule) {
      await client.query('INSERT INTO timetable(user_id,subject,professor,room,day_of_week,start_time,end_time) VALUES($1,$2,$3,$4,$5,$6,$7)', [userId, ...item]);
    }
    const soon = (days) => new Date(Date.now() + days * 86400000).toISOString();
    const tasks = [
      ['DBMS Case Study', 'Database Management', 'Design a relational database for a library management system.', soon(1), 'Urgent', 'In Progress'],
      ['DSA Problem Set', 'Data Structures', 'Solve practice problems on trees and graphs.', soon(3), 'High', 'Not Started'],
      ['Network Design', 'Computer Networks', 'Create a network topology diagram and explain routing.', soon(5), 'Medium', 'Not Started'],
      ['OS Lab Report', 'Operating Systems', 'Document process scheduling algorithms.', soon(8), 'Low', 'Completed']
    ];
    for (const task of tasks) {
      await client.query('INSERT INTO assignments(user_id,title,subject,description,due_at,priority,status) VALUES($1,$2,$3,$4,$5,$6,$7)', [userId, ...task]);
    }
    await client.query('INSERT INTO notes(user_id,title,subject,content) VALUES($1,$2,$3,$4),($1,$5,$6,$7)', [userId, 'Normalisation — Quick Notes', 'DBMS', '1NF: Atomic values. 2NF: No partial dependency. 3NF: No transitive dependency.', 'Tree Traversals', 'DSA', 'Inorder: Left, Root, Right. Preorder: Root, Left, Right. Postorder: Left, Right, Root.']);
    const attendance = [['Data Structures', 32, 29], ['Database Management', 29, 25], ['Computer Networks', 27, 20], ['Operating Systems', 28, 25]];
    for (const row of attendance) await client.query('INSERT INTO attendance(user_id,subject,classes_held,classes_attended) VALUES($1,$2,$3,$4)', [userId, ...row]);
    await client.query('INSERT INTO notifications(user_id,title,message,kind) VALUES($1,$2,$3,$4),($1,$5,$6,$7)', [userId, 'DBMS assignment due soon', 'Your DBMS Case Study is due tomorrow. Check your assignment list.', 'deadline', 'Welcome to OffCampus', 'Your academic workspace is ready. Add your own classes, tasks and notes.', 'success']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

app.get('/api/health', asyncRoute(async (req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok', app: 'OffCampus', database: 'connected' });
}));

app.post('/api/auth/register', authLimiter, asyncRoute(async (req, res) => {
  const name = cleanText(req.body.name, 100);
  const email = cleanText(req.body.email, 254).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (name.length < 2) return res.status(400).json({ error: 'Please enter your full name.' });
  if (!validEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (password.length < 8 || password.length > 72) return res.status(400).json({ error: 'Password must be between 8 and 72 characters.' });
  const passwordHash = await bcrypt.hash(password, 12);
  try {
    const result = await pool.query(
      'INSERT INTO users(name,email,password_hash,college,department,semester) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,name,email,college,department,semester,created_at',
      [name, email, passwordHash, cleanText(req.body.college, 180), cleanText(req.body.department, 120), cleanText(req.body.semester, 40)]
    );
    const user = result.rows[0];
    try { await seedStudentData(user.id); } catch (seedError) { await pool.query('DELETE FROM users WHERE id=$1', [user.id]); throw seedError; }
    setAuthCookie(res, user.id);
    res.status(201).json({ user });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'An account with this email already exists.' });
    throw error;
  }
}));

app.post('/api/auth/login', authLimiter, asyncRoute(async (req, res) => {
  const email = cleanText(req.body.email, 254).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (!validEmail(email) || !password) return res.status(400).json({ error: 'Enter your email and password.' });
  const result = await pool.query('SELECT id,name,email,password_hash,college,department,semester,created_at FROM users WHERE email=$1', [email]);
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) return res.status(401).json({ error: 'Email or password is incorrect.' });
  delete user.password_hash;
  setAuthCookie(res, user.id);
  res.json({ user });
}));
app.post('/api/auth/logout', (req, res) => { clearAuthCookie(res); res.json({ success: true }); });
app.get('/api/auth/me', auth, (req, res) => res.json({ user: req.user }));
app.patch('/api/profile', auth, asyncRoute(async (req, res) => {
  const name = cleanText(req.body.name, 100);
  if (name.length < 2) return res.status(400).json({ error: 'Name must contain at least 2 characters.' });
  const result = await pool.query('UPDATE users SET name=$1,college=$2,department=$3,semester=$4 WHERE id=$5 RETURNING id,name,email,college,department,semester,created_at', [name, cleanText(req.body.college,180), cleanText(req.body.department,120), cleanText(req.body.semester,40), req.user.id]);
  res.json({ user: result.rows[0] });
}));
app.patch('/api/profile/password', auth, asyncRoute(async (req, res) => {
  const current = typeof req.body.currentPassword === 'string' ? req.body.currentPassword : '';
  const next = typeof req.body.newPassword === 'string' ? req.body.newPassword : '';
  const result = await pool.query('SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
  if (!(await bcrypt.compare(current, result.rows[0].password_hash))) return res.status(400).json({ error: 'Your current password is incorrect.' });
  if (next.length < 8 || next.length > 72) return res.status(400).json({ error: 'New password must be between 8 and 72 characters.' });
  await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(next,12), req.user.id]);
  res.json({ success: true });
}));

app.get('/api/dashboard', auth, asyncRoute(async (req, res) => {
  const uid = req.user.id;
  const [assignments, attendance, plans, notifications, timetable] = await Promise.all([
    pool.query("SELECT COUNT(*) FILTER (WHERE status='Completed')::int AS completed, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status<>'Completed' AND due_at < NOW())::int AS overdue, COUNT(*) FILTER (WHERE status<>'Completed' AND due_at >= NOW() AND due_at < NOW()+INTERVAL '7 days')::int AS upcoming FROM assignments WHERE user_id=$1", [uid]),
    pool.query('SELECT COALESCE(ROUND(100.0*SUM(classes_attended)/NULLIF(SUM(classes_held),0),1),0) AS percentage FROM attendance WHERE user_id=$1', [uid]),
    pool.query('SELECT COALESCE(SUM((item->>\'minutes\')::int),0)::int AS minutes FROM study_plans p CROSS JOIN LATERAL jsonb_array_elements(p.plan) item WHERE p.user_id=$1 AND (item->>\'date\')::date >= date_trunc(\'week\', CURRENT_DATE)::date AND (item->>\'date\')::date < (date_trunc(\'week\', CURRENT_DATE)+INTERVAL \'7 days\')::date', [uid]),
    pool.query('SELECT id,title,message,kind,created_at,read_at FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 6', [uid]),
    pool.query('SELECT id,subject,professor,room,day_of_week,start_time,end_time FROM timetable WHERE user_id=$1 AND day_of_week=EXTRACT(DOW FROM CURRENT_DATE)::int ORDER BY start_time', [uid])
  ]);
  const upcoming = await pool.query("SELECT id,title,subject,due_at,priority,status FROM assignments WHERE user_id=$1 AND status<>'Completed' ORDER BY due_at ASC LIMIT 5", [uid]);
  const a = assignments.rows[0];
  res.json({
    stats: { completed: a.completed, total: a.total, overdue: a.overdue, upcoming: a.upcoming, attendance: Number(attendance.rows[0].percentage), studyMinutes: plans.rows[0].minutes, streak: 0 },
    today: timetable.rows, upcomingAssignments: upcoming.rows, notifications: notifications.rows
  });
}));

// Timetable CRUD
app.get('/api/timetable', auth, asyncRoute(async (req, res) => {
  const result = await pool.query('SELECT * FROM timetable WHERE user_id=$1 ORDER BY day_of_week,start_time', [req.user.id]);
  res.json({ items: result.rows });
}));
app.post('/api/timetable', auth, asyncRoute(async (req, res) => {
  const subject = cleanText(req.body.subject, 120), professor = cleanText(req.body.professor, 120), room = cleanText(req.body.room, 80);
  const day = Number(req.body.dayOfWeek), start = cleanText(req.body.startTime, 8), end = cleanText(req.body.endTime, 8);
  if (!subject || !Number.isInteger(day) || day < 0 || day > 6 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end) || end <= start) return res.status(400).json({ error: 'Enter a subject, valid day, and a valid start and end time.' });
  const clash = await pool.query('SELECT subject FROM timetable WHERE user_id=$1 AND day_of_week=$2 AND start_time < $4 AND end_time > $3', [req.user.id,day,start,end]);
  if (clash.rowCount) return res.status(409).json({ error: `This class overlaps with ${clash.rows[0].subject}.` });
  const result = await pool.query('INSERT INTO timetable(user_id,subject,professor,room,day_of_week,start_time,end_time) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *', [req.user.id,subject,professor,room,day,start,end]);
  res.status(201).json({ item: result.rows[0] });
}));
app.delete('/api/timetable/:id', auth, asyncRoute(async (req, res) => {
  if (!validUuid(req.params.id)) return res.status(400).json({ error: 'Invalid class ID.' });
  const result = await pool.query('DELETE FROM timetable WHERE id=$1 AND user_id=$2', [req.params.id,req.user.id]);
  if (!result.rowCount) return res.status(404).json({ error: 'Class not found.' });
  res.json({ success: true });
}));

// Assignment CRUD
app.get('/api/assignments', auth, asyncRoute(async (req, res) => {
  const result = await pool.query('SELECT * FROM assignments WHERE user_id=$1 ORDER BY (status=\'Completed\') ASC,due_at ASC', [req.user.id]);
  res.json({ items: result.rows });
}));
app.post('/api/assignments', auth, asyncRoute(async (req, res) => {
  const title = cleanText(req.body.title, 180), subject = cleanText(req.body.subject, 120), description = cleanText(req.body.description, 5000);
  const dueAt = new Date(req.body.dueAt); const priority = req.body.priority || 'Medium';
  if (!title || Number.isNaN(dueAt.getTime())) return res.status(400).json({ error: 'Enter an assignment title and a valid due date.' });
  if (!['Low','Medium','High','Urgent'].includes(priority)) return res.status(400).json({ error: 'Choose a valid priority.' });
  const result = await pool.query('INSERT INTO assignments(user_id,title,subject,description,due_at,priority) VALUES($1,$2,$3,$4,$5,$6) RETURNING *', [req.user.id,title,subject,description,dueAt.toISOString(),priority]);
  await pool.query('INSERT INTO notifications(user_id,title,message,kind) VALUES($1,$2,$3,$4)', [req.user.id,'Assignment added',`${title} was added to your assignment tracker.`, 'info']);
  res.status(201).json({ item: result.rows[0] });
}));
app.patch('/api/assignments/:id', auth, asyncRoute(async (req, res) => {
  if (!validUuid(req.params.id)) return res.status(400).json({ error: 'Invalid assignment ID.' });
  const status = req.body.status;
  const allowed = ['Not Started','In Progress','Completed'];
  if (!allowed.includes(status)) return res.status(400).json({ error: 'Choose a valid status.' });
  const result = await pool.query('UPDATE assignments SET status=$1,updated_at=NOW() WHERE id=$2 AND user_id=$3 RETURNING *', [status,req.params.id,req.user.id]);
  if (!result.rowCount) return res.status(404).json({ error: 'Assignment not found.' });
  res.json({ item: result.rows[0] });
}));
app.delete('/api/assignments/:id', auth, asyncRoute(async (req, res) => {
  if (!validUuid(req.params.id)) return res.status(400).json({ error: 'Invalid assignment ID.' });
  const result = await pool.query('DELETE FROM assignments WHERE id=$1 AND user_id=$2', [req.params.id,req.user.id]);
  if (!result.rowCount) return res.status(404).json({ error: 'Assignment not found.' });
  res.json({ success: true });
}));

// Notes CRUD
app.get('/api/notes', auth, asyncRoute(async (req, res) => {
  const result = await pool.query('SELECT * FROM notes WHERE user_id=$1 ORDER BY updated_at DESC', [req.user.id]);
  res.json({ items: result.rows });
}));
app.post('/api/notes', auth, asyncRoute(async (req, res) => {
  const title = cleanText(req.body.title,180), subject = cleanText(req.body.subject,120), content = cleanText(req.body.content,20000);
  if (!title || !content) return res.status(400).json({ error: 'A note needs a title and some content.' });
  const result = await pool.query('INSERT INTO notes(user_id,title,subject,content) VALUES($1,$2,$3,$4) RETURNING *', [req.user.id,title,subject,content]);
  res.status(201).json({ item: result.rows[0] });
}));
app.put('/api/notes/:id', auth, asyncRoute(async (req, res) => {
  if (!validUuid(req.params.id)) return res.status(400).json({ error: 'Invalid note ID.' });
  const title = cleanText(req.body.title,180), subject = cleanText(req.body.subject,120), content = cleanText(req.body.content,20000);
  if (!title || !content) return res.status(400).json({ error: 'A note needs a title and some content.' });
  const result = await pool.query('UPDATE notes SET title=$1,subject=$2,content=$3,updated_at=NOW() WHERE id=$4 AND user_id=$5 RETURNING *', [title,subject,content,req.params.id,req.user.id]);
  if (!result.rowCount) return res.status(404).json({ error: 'Note not found.' });
  res.json({ item: result.rows[0] });
}));
app.delete('/api/notes/:id', auth, asyncRoute(async (req, res) => {
  if (!validUuid(req.params.id)) return res.status(400).json({ error: 'Invalid note ID.' });
  const result = await pool.query('DELETE FROM notes WHERE id=$1 AND user_id=$2', [req.params.id,req.user.id]);
  if (!result.rowCount) return res.status(404).json({ error: 'Note not found.' });
  res.json({ success: true });
}));

// Attendance
app.get('/api/attendance', auth, asyncRoute(async (req, res) => {
  const result = await pool.query('SELECT *,CASE WHEN classes_held=0 THEN 0 ELSE ROUND(100.0*classes_attended/classes_held,1) END AS percentage FROM attendance WHERE user_id=$1 ORDER BY subject', [req.user.id]);
  res.json({ items: result.rows });
}));
app.post('/api/attendance', auth, asyncRoute(async (req, res) => {
  const subject = cleanText(req.body.subject,120), held = Number(req.body.classesHeld), attended = Number(req.body.classesAttended);
  if (!subject || !Number.isInteger(held) || !Number.isInteger(attended) || held < 0 || attended < 0 || attended > held) return res.status(400).json({ error: 'Enter valid class totals. Attended classes cannot exceed classes held.' });
  const result = await pool.query('INSERT INTO attendance(user_id,subject,classes_held,classes_attended) VALUES($1,$2,$3,$4) ON CONFLICT(user_id,subject) DO UPDATE SET classes_held=EXCLUDED.classes_held,classes_attended=EXCLUDED.classes_attended,updated_at=NOW() RETURNING *,CASE WHEN classes_held=0 THEN 0 ELSE ROUND(100.0*classes_attended/classes_held,1) END AS percentage', [req.user.id,subject,held,attended]);
  res.json({ item: result.rows[0] });
}));

// Study planner - generates a useful editable plan from student-provided inputs.
app.get('/api/study-plan/latest', auth, asyncRoute(async (req, res) => {
  const result = await pool.query('SELECT id,title,plan,created_at FROM study_plans WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1', [req.user.id]);
  res.json({ plan: result.rows[0] || null });
}));
app.post('/api/study-plan/generate', auth, asyncRoute(async (req, res) => {
  const rawSubjects = Array.isArray(req.body.subjects) ? req.body.subjects.slice(0,10) : [];
  const subjects = rawSubjects.map(s => ({ name: cleanText(s.name,80), difficulty: ['Easy','Moderate','Difficult'].includes(s.difficulty) ? s.difficulty : 'Moderate' })).filter(s => s.name);
  const hours = Math.min(10, Math.max(1, Number(req.body.dailyHours) || 2));
  const focus = Math.min(90, Math.max(25, Number(req.body.sessionMinutes) || 45), hours * 60);
  if (!subjects.length) return res.status(400).json({ error: 'Add at least one subject to build your study plan.' });
  const weights = { Easy: 1, Moderate: 1.35, Difficult: 1.8 };
  const ordered = [...subjects].sort((a,b) => weights[b.difficulty]-weights[a.difficulty]);
  const sessionsPerDay = Math.max(1, Math.floor((hours*60)/(focus+10)));
  const plan = [];
  for (let day = 0; day < 7; day++) {
    const date = new Date(); date.setDate(date.getDate()+day); const dateText = date.toISOString().slice(0,10);
    for (let index = 0; index < sessionsPerDay; index++) {
      const subject = ordered[(day+index)%ordered.length];
      const startMinutes = 9*60 + index*(focus+10);
      const hh = String(Math.floor(startMinutes/60)).padStart(2,'0'); const mm = String(startMinutes%60).padStart(2,'0');
      plan.push({ date: dateText, startTime: `${hh}:${mm}`, subject: subject.name, difficulty: subject.difficulty, minutes: focus, kind: index===0 ? 'Focus session' : 'Practice & revision' });
    }
  }
  const result = await pool.query('INSERT INTO study_plans(user_id,title,plan) VALUES($1,$2,$3::jsonb) RETURNING id,title,plan,created_at', [req.user.id,'Your personalised weekly plan',JSON.stringify(plan)]);
  res.status(201).json({ plan: result.rows[0] });
}));

// Academic calendar (assignments + classes are fetched separately for a clear, editable UI).
app.get('/api/calendar', auth, asyncRoute(async (req, res) => {
  const result = await pool.query("SELECT id,title,subject,due_at,priority,status FROM assignments WHERE user_id=$1 AND due_at >= NOW()-INTERVAL '30 days' AND due_at < NOW()+INTERVAL '180 days' ORDER BY due_at", [req.user.id]);
  res.json({ assignments: result.rows });
}));

// Notifications
app.get('/api/notifications', auth, asyncRoute(async (req, res) => {
  const result = await pool.query('SELECT * FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 30', [req.user.id]);
  res.json({ items: result.rows, unread: result.rows.filter(n => !n.read_at).length });
}));
app.patch('/api/notifications/:id/read', auth, asyncRoute(async (req, res) => {
  if (!validUuid(req.params.id)) return res.status(400).json({ error: 'Invalid notification ID.' });
  const result = await pool.query('UPDATE notifications SET read_at=NOW() WHERE id=$1 AND user_id=$2 RETURNING *', [req.params.id,req.user.id]);
  if (!result.rowCount) return res.status(404).json({ error: 'Notification not found.' });
  res.json({ item: result.rows[0] });
}));
app.post('/api/notifications/read-all', auth, asyncRoute(async (req, res) => {
  await pool.query('UPDATE notifications SET read_at=NOW() WHERE user_id=$1 AND read_at IS NULL', [req.user.id]);
  res.json({ success: true });
}));

// Nova AI - server-side API key; key is never sent to the browser.
app.post('/api/ai/chat', auth, chatLimiter, asyncRoute(async (req, res) => {
  const message = cleanText(req.body.message, 6000);
  const history = Array.isArray(req.body.history) ? req.body.history.slice(-8).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: cleanText(m.content, 3000) })).filter(m => m.content) : [];
  if (!message) return res.status(400).json({ error: 'Type a question for Nova AI.' });
  if (!process.env.OPENAI_API_KEY) return res.status(503).json({ error: 'Nova AI is not connected yet. Add OPENAI_API_KEY in your server environment to enable live answers.' });
  const input = [...history, { role: 'user', content: message }];
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || 'gpt-6.1-terra',
      instructions: 'You are Nova, the academic assistant inside OffCampus. Help college students learn. Explain concepts clearly, use step-by-step reasoning for educational problems, show examples, and encourage the student to understand rather than merely copy. If a question is unclear, ask one concise follow-up. Do not claim to know the student’s college syllabus unless they provide it.',
      input,
      max_output_tokens: 900
    })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const messageFromProvider = data.error && data.error.message ? data.error.message : 'The AI provider could not complete that request.';
    return res.status(response.status === 429 ? 429 : 502).json({ error: messageFromProvider });
  }
  const answer = data.output_text || (Array.isArray(data.output) ? data.output.flatMap(item => item.content || []).filter(c => c.type === 'output_text').map(c => c.text).join('\n') : 'I could not generate a response. Please try again.');
  res.json({ answer, model: process.env.OPENAI_MODEL || 'gpt-6.1-terra' });
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'API route not found.' }));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  const status = Number(err.status || err.statusCode || 500);
  res.status(status >= 400 && status < 600 ? status : 500).json({ error: status >= 500 ? 'Something went wrong. Please try again.' : err.message });
});

async function start() {
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(schema);
  app.listen(PORT, '0.0.0.0', () => console.log(`OffCampus is running on port ${PORT}`));
}
start().catch(error => { console.error('Could not start OffCampus:', error); process.exit(1); });
process.on('SIGTERM', async () => { await pool.end(); process.exit(0); });
process.on('SIGINT', async () => { await pool.end(); process.exit(0); });
