const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const state = {
  user: null, page: 'dashboard', dashboard: null, timetable: [], assignments: [], notes: [], attendance: [],
  plan: null, notifications: [], chat: [], assignmentFilter: 'all', assignmentSearch: '', timetableDay: new Date().getDay()
};
const dayNames = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const dayShort = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

function esc(value = '') {
  return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
function initials(name = 'Student') { return name.trim().split(/\s+/).slice(0,2).map(x => x[0]?.toUpperCase() || '').join('') || 'OC'; }
function dateLabel(value, options = { day:'numeric', month:'short' }) {
  const date = new Date(value); return Number.isNaN(date.getTime()) ? 'No date' : date.toLocaleDateString(undefined, options);
}
function dateTimeLabel(value) {
  const date = new Date(value); return Number.isNaN(date.getTime()) ? 'No date' : `${dateLabel(date, { day:'numeric', month:'short' })} · ${date.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}`;
}
function timeLabel(value) { return String(value || '').slice(0,5); }
function relativeDue(value) {
  const due = new Date(value); const diff = due.getTime() - Date.now();
  if (Number.isNaN(due.getTime())) return 'No due date';
  if (diff < 0) return 'Overdue';
  const days = Math.ceil(diff / 86400000);
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  if (days < 7) return `In ${days} days`;
  return dateLabel(due);
}
function priorityClass(priority) { return priority === 'Urgent' || priority === 'High' ? 'red' : priority === 'Medium' ? 'yellow' : 'blue'; }
function toast(message, type = 'success') {
  const node = document.createElement('div'); node.className = `toast ${type}`; node.textContent = message;
  $('#toast-region').appendChild(node); setTimeout(() => node.remove(), 3400);
}
async function api(url, options = {}) {
  const config = { method: options.method || 'GET', credentials: 'same-origin', headers: { ...(options.body !== undefined ? {'Content-Type':'application/json'} : {}), ...(options.headers || {}) } };
  if (options.body !== undefined) config.body = JSON.stringify(options.body);
  const response = await fetch(url, config);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (${response.status}).`);
    error.status = response.status; throw error;
  }
  return data;
}
function setBusy(form, busy) {
  if (!form) return;
  form.classList.toggle('loading', busy);
  $$('button[type="submit"]', form).forEach(btn => { btn.disabled = busy; if (busy) btn.dataset.oldText = btn.textContent; else if (btn.dataset.oldText) { btn.textContent = btn.dataset.oldText; delete btn.dataset.oldText; } });
}
function showAuth(tab = 'login') {
  $('#auth-screen').hidden = false; $('#app-shell').hidden = true;
  setAuthTab(tab);
}
function setAuthTab(tab) {
  $$('.auth-tab').forEach(button => button.classList.toggle('active', button.dataset.authTab === tab));
  $('#login-panel').hidden = tab !== 'login'; $('#register-panel').hidden = tab !== 'register';
}
function updateIdentity() {
  const user = state.user; if (!user) return;
  $('#sidebar-name').textContent = user.name; $('#sidebar-email').textContent = user.email;
  $('#sidebar-avatar').textContent = initials(user.name); $('#top-avatar').textContent = initials(user.name);
}
async function enterApp(user) {
  state.user = user; updateIdentity(); $('#auth-screen').hidden = true; $('#app-shell').hidden = false;
  $('#header-date').textContent = new Date().toLocaleDateString(undefined, { weekday:'long', month:'long', day:'numeric' });
  await refreshAll(); navigate('dashboard');
}
async function refreshAll() {
  const [dashboard, timetable, assignments, notes, attendance, plan, notifications] = await Promise.all([
    api('/api/dashboard'), api('/api/timetable'), api('/api/assignments'), api('/api/notes'), api('/api/attendance'), api('/api/study-plan/latest'), api('/api/notifications')
  ]);
  state.dashboard = dashboard; state.timetable = timetable.items; state.assignments = assignments.items;
  state.notes = notes.items; state.attendance = attendance.items; state.plan = plan.plan;
  state.notifications = notifications.items; updateAlertIndicators();
}
function updateAlertIndicators() {
  const overdue = state.assignments.filter(a => a.status !== 'Completed' && new Date(a.due_at) < new Date()).length;
  const navCount = $('#urgent-nav-count'); navCount.hidden = overdue === 0; navCount.textContent = overdue;
  const hasUnread = state.notifications.some(n => !n.read_at); $('#notification-dot').hidden = !hasUnread;
}
function navigate(page) {
  state.page = page;
  const names = { dashboard:'Dashboard',timetable:'My timetable',assignments:'Assignments',planner:'Study planner',chat:'Nova AI',calendar:'Academic calendar',progress:'My progress',notes:'Digital notes',attendance:'Attendance',settings:'Profile & settings' };
  $('#breadcrumb-current').textContent = names[page] || 'Dashboard';
  $$('.nav-item').forEach(button => button.classList.toggle('active', button.dataset.page === page));
  $('#sidebar').classList.remove('mobile-open');
  const renderers = { dashboard:renderDashboard,timetable:renderTimetable,assignments:renderAssignments,planner:renderPlanner,chat:renderChat,calendar:renderCalendar,progress:renderProgress,notes:renderNotes,attendance:renderAttendance,settings:renderSettings };
  (renderers[page] || renderDashboard)();
  if (window.lucide) lucide.createIcons();
}
function pageHeading(eyebrow, title, description, action = '') {
  return `<div class="page-heading"><div><span class="eyebrow">${esc(eyebrow)}</span><h1>${esc(title)}</h1><p>${esc(description)}</p></div><div class="heading-actions">${action}</div></div>`;
}
function renderDashboard() {
  const d = state.dashboard || {stats:{}}; const stats = d.stats || {};
  const completion = stats.total ? Math.round(stats.completed / stats.total * 100) : 0;
  const planned = Math.round((stats.studyMinutes || 0) / 60 * 10) / 10;
  const upcoming = (d.upcomingAssignments || []).slice(0,5);
  const today = d.today || [];
  const userName = state.user?.name?.split(' ')[0] || 'there';
  $('#page-content').innerHTML = `
    ${pageHeading('YOUR ACADEMIC OVERVIEW', `Good day, ${userName} ✦`, 'A little progress today goes a long way. Here is your academic snapshot.', '<button class="btn btn-primary" data-action="new-assignment"><i data-lucide="plus"></i> Add assignment</button>')}
    <section class="stat-grid">
      <article class="card stat-card"><div class="stat-top">Assignments completed <span class="stat-icon"><i data-lucide="check-check"></i></span></div><div class="stat-value">${stats.completed || 0}<span style="font-size:13px;color:#92998c"> / ${stats.total || 0}</span></div><div class="stat-foot good">${completion}% completion rate</div></article>
      <article class="card stat-card"><div class="stat-top">Attendance average <span class="stat-icon pistachio"><i data-lucide="graduation-cap"></i></span></div><div class="stat-value">${Number(stats.attendance || 0).toFixed(1)}%</div><div class="stat-foot ${stats.attendance < 75 ? 'alert' : 'good'}">${stats.attendance < 75 ? 'Needs attention' : 'Keep it consistent'}</div></article>
      <article class="card stat-card"><div class="stat-top">Planned study time <span class="stat-icon blue"><i data-lucide="clock-3"></i></span></div><div class="stat-value">${planned}<span style="font-size:13px;color:#92998c"> hrs</span></div><div class="stat-foot">From your latest study plan</div></article>
      <article class="card stat-card"><div class="stat-top">Overdue assignments <span class="stat-icon rose"><i data-lucide="alert-circle"></i></span></div><div class="stat-value">${stats.overdue || 0}</div><div class="stat-foot ${(stats.overdue || 0) ? 'alert' : 'good'}">${(stats.overdue || 0) ? 'Review these deadlines' : 'You are all caught up'}</div></article>
    </section>
    <section class="dashboard-grid">
      <div class="stack">
        <article class="card panel"><div class="panel-head"><div><h2>Today's classes</h2><p>Your timetable for ${dateLabel(new Date(),{weekday:'long',day:'numeric',month:'short'})}</p></div><button class="subtle-link" data-page="timetable">View timetable →</button></div>
          ${today.length ? `<div class="schedule-list">${today.map((item,i)=>`<div class="schedule-row"><div class="schedule-time">${timeLabel(item.start_time)}<br>${timeLabel(item.end_time)}</div><div class="schedule-mark ${i%3===1?'pist':i%3===2?'warm':''}"></div><div><b>${esc(item.subject)}</b><small>${esc(item.professor || 'Professor not added')} · ${esc(item.room || 'Room not added')}</small></div><span class="room-pill">Class</span></div>`).join('')}</div>` : `<div class="empty-state"><i data-lucide="coffee"></i><b>No classes scheduled today</b>Your day is open. Add a class to your timetable when you need to.</div>`}
        </article>
        <article class="card panel"><div class="panel-head"><div><h2>Upcoming assignments</h2><p>Know what needs your attention next</p></div><button class="subtle-link" data-page="assignments">See all →</button></div>
          ${upcoming.length ? `<div class="deadline-list">${upcoming.map(item=>{const urgent=new Date(item.due_at)<new Date() || ['Urgent','High'].includes(item.priority);return `<div class="deadline-row"><span class="deadline-dot ${urgent?'urgent':''}"></span><div class="deadline-info"><b>${esc(item.title)}</b><small>${esc(item.subject || 'General')} · ${esc(item.priority)}</small></div><span class="due-pill ${urgent?'warning':''}">${esc(relativeDue(item.due_at))}</span></div>`}).join('')}</div>` : `<div class="empty-state"><i data-lucide="clipboard-check"></i><b>No pending assignments</b>You have room to focus on learning.</div>`}
        </article>
      </div>
      <div class="stack">
        <article class="card panel"><div class="panel-head"><div><h2>Assignment progress</h2><p>Your completed work so far</p></div></div><div class="progress-flex"><div class="progress-ring" style="--progress:${completion*3.6}deg"><b>${completion}%</b></div><div class="progress-copy"><b>${completion >= 70 ? 'Nice momentum!' : 'Keep moving forward'}</b><p>${stats.completed || 0} of ${stats.total || 0} assignments marked complete. One task at a time.</p><span class="small-metric">${stats.upcoming || 0} due within 7 days</span></div></div></article>
        <article class="card panel"><div class="panel-head"><div><h2>Quick actions</h2><p>Jump straight into your work</p></div></div><div class="quick-actions"><button class="btn btn-light" data-action="new-class"><i data-lucide="calendar-plus"></i> Add a class</button><button class="btn btn-light" data-action="new-note"><i data-lucide="notebook-pen"></i> Write a note</button><button class="btn btn-light" data-page="planner"><i data-lucide="brain-circuit"></i> Plan study time</button><button class="btn btn-light" data-page="chat"><i data-lucide="sparkles"></i> Ask Nova AI</button></div></article>
        <div class="tip-inline"><b>✦ A gentle reminder</b><br>Consistency matters more than a perfect schedule. Choose one meaningful task and start there.</div>
      </div>
    </section>`;
  if (window.lucide) lucide.createIcons();
}
function renderTimetable() {
  const currentDay = state.timetableDay;
  const entries = state.timetable.filter(x => Number(x.day_of_week) === currentDay).sort((a,b)=>String(a.start_time).localeCompare(String(b.start_time)));
  const days = dayNames.map((d,i)=>`<button class="day-tab ${i===currentDay?'active':''}" data-action="select-day" data-day="${i}">${d.slice(0,3)}</button>`).join('');
  $('#page-content').innerHTML = `${pageHeading('YOUR WEEK, IN ORDER','My timetable','Organise your lectures, practicals and free periods.','<button class="btn btn-primary" data-action="new-class"><i data-lucide="plus"></i> Add class</button>')}
    <article class="card panel"><div class="panel-head"><div><h2>Weekly schedule</h2><p>Select a day to see its classes.</p></div><span class="tag">${state.timetable.length} CLASSES</span></div><div class="day-tabs">${days}</div>
    ${entries.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Time</th><th>Subject</th><th>Professor</th><th>Room</th><th></th></tr></thead><tbody>${entries.map(row=>`<tr><td><strong>${timeLabel(row.start_time)} – ${timeLabel(row.end_time)}</strong></td><td>${esc(row.subject)}</td><td>${esc(row.professor || '—')}</td><td>${esc(row.room || '—')}</td><td><button class="text-action delete" data-action="delete-class" data-id="${row.id}">Remove</button></td></tr>`).join('')}</tbody></table></div>` : `<div class="empty-state"><i data-lucide="calendar-plus"></i><b>No classes for ${dayNames[currentDay]}</b>Add a class to start building your timetable.</div>`}</article>
    <div class="tip-inline" style="margin-top:13px"><b>Smart scheduling tip:</b> OffCampus checks for overlapping times when you add a class, so you can avoid timetable clashes.</div>`;
  if (window.lucide) lucide.createIcons();
}
function assignmentCard(item) {
  const overdue = item.status !== 'Completed' && new Date(item.due_at) < new Date();
  const tag = item.status === 'Completed' ? 'tag' : overdue || ['Urgent','High'].includes(item.priority) ? 'tag red' : item.priority === 'Medium' ? 'tag yellow' : 'tag blue';
  const next = item.status === 'Not Started' ? 'In Progress' : item.status === 'In Progress' ? 'Completed' : 'Completed';
  return `<article class="card assignment-card" data-status="${esc(item.status)}"><div class="card-topline"><span class="${tag}">${overdue?'OVERDUE':esc(item.status).toUpperCase()}</span><span class="tag ${priorityClass(item.priority)}">${esc(item.priority).toUpperCase()}</span></div><h3>${esc(item.title)}</h3><p>${esc(item.description || 'No description added.')}</p><div class="assignment-meta"><span><i data-lucide="book-open" style="width:11px;vertical-align:middle"></i> ${esc(item.subject || 'General')}</span><span><i data-lucide="calendar" style="width:11px;vertical-align:middle"></i> ${esc(dateTimeLabel(item.due_at))}</span></div><div class="assignment-footer"><small class="${overdue?'deadline-text':''}">${esc(relativeDue(item.due_at))}</small><div class="button-row">${item.status !== 'Completed' ? `<button class="text-action" data-action="update-assignment" data-id="${item.id}" data-status="${next}">${next==='Completed'?'Mark done':'Start'}</button>` : '<span class="tag">DONE</span>'}<button class="text-action delete" data-action="delete-assignment" data-id="${item.id}">Delete</button></div></div></article>`;
}
function renderAssignments() {
  const q = state.assignmentSearch.toLowerCase();
  const filtered = state.assignments.filter(x => (state.assignmentFilter === 'all' || x.status === state.assignmentFilter) && `${x.title} ${x.subject} ${x.description}`.toLowerCase().includes(q));
  $('#page-content').innerHTML = `${pageHeading('KEEP EVERY DEADLINE IN VIEW','Assignments','Add your work, set priorities and keep submissions on track.','<button class="btn btn-primary" data-action="new-assignment"><i data-lucide="plus"></i> New assignment</button>')}
    <div class="toolbar"><div class="toolbar-left"><input id="assignment-search" class="control search-control" placeholder="Search assignments..." value="${esc(state.assignmentSearch)}"><select id="assignment-filter" class="control"><option value="all" ${state.assignmentFilter==='all'?'selected':''}>All statuses</option><option value="Not Started" ${state.assignmentFilter==='Not Started'?'selected':''}>Not started</option><option value="In Progress" ${state.assignmentFilter==='In Progress'?'selected':''}>In progress</option><option value="Completed" ${state.assignmentFilter==='Completed'?'selected':''}>Completed</option></select></div><span class="muted" style="font-size:10px">${filtered.length} item${filtered.length===1?'':'s'}</span></div>
    ${filtered.length ? `<div class="assignment-grid">${filtered.map(assignmentCard).join('')}</div>` : `<article class="card empty-state"><i data-lucide="clipboard-list"></i><b>No assignments found</b>Add an assignment or adjust your search and filters.</article>`}`;
  if (window.lucide) lucide.createIcons();
}
function renderPlanner() {
  const plan = state.plan?.plan || [];
  let grouped = {};
  plan.forEach(item => { (grouped[item.date] ||= []).push(item); });
  const planMarkup = Object.keys(grouped).length ? Object.entries(grouped).map(([date,items])=>`<div class="plan-day"><h3>${esc(dateLabel(date,{weekday:'long',day:'numeric',month:'short'}))}</h3>${items.map(item=>`<div class="plan-item"><span class="plan-item-time">${esc(item.startTime)}<br>${Number(item.minutes)} min</span><div class="plan-item-main"><b>${esc(item.subject)}</b><small>${esc(item.kind)} · ${esc(item.difficulty)} focus</small></div><span class="tag">${Number(item.minutes)}m</span></div>`).join('')}</div>`).join('') : `<div class="empty-state"><i data-lucide="calendar-heart"></i><b>Your study plan will appear here</b>Add your subjects and available study time to create a weekly plan.</div>`;
  $('#page-content').innerHTML = `${pageHeading('A ROUTINE THAT FITS YOU','Personalised study planner','Create a balanced weekly study routine around your subjects and available time.')}
    <div class="planner-layout"><article class="card planner-result"><div class="panel-head"><div><h2>Your weekly plan</h2><p>${state.plan ? `Created ${dateTimeLabel(state.plan.created_at)}` : 'Your generated study schedule'}</p></div>${state.plan?'<span class="tag">SAVED PLAN</span>':''}</div>${planMarkup}</article>
    <article class="card planner-form"><div class="panel-head"><div><h2>Build your plan</h2><p>Tell OffCampus what you need to study.</p></div><span class="stat-icon"><i data-lucide="sparkles"></i></span></div><form id="planner-form">
      <div class="field"><label>Subjects and difficulty</label><textarea name="subjects" placeholder="Data Structures - Difficult\nDBMS - Moderate\nComputer Networks - Easy" required rows="5">Data Structures - Difficult\nDatabase Management - Moderate\nComputer Networks - Easy</textarea><span class="field-hint">Enter one subject per line, followed by - Easy, Moderate or Difficult.</span></div>
      <div class="field-grid"><div class="field"><label>Study hours per day</label><select name="dailyHours"><option value="1">1 hour</option><option value="2" selected>2 hours</option><option value="3">3 hours</option><option value="4">4 hours</option><option value="5">5 hours</option><option value="6">6 hours</option></select></div><div class="field"><label>Focus session length</label><select name="sessionMinutes"><option value="25">25 minutes</option><option value="45" selected>45 minutes</option><option value="60">60 minutes</option><option value="75">75 minutes</option><option value="90">90 minutes</option></select></div></div>
      <button class="btn btn-primary full" type="submit"><i data-lucide="wand-sparkles"></i> Generate my study plan</button></form><p class="field-hint" style="margin:12px 0 0">The plan is saved to your account and can be regenerated whenever your priorities change.</p></article></div>`;
  if (window.lucide) lucide.createIcons();
}
function renderChat() {
  const messages = state.chat.length ? state.chat : [{ role:'assistant', content:`Hi ${state.user?.name?.split(' ')[0] || 'there'}! I'm Nova, your academic copilot. Ask me to explain a concept, work through a problem, create revision questions or help you prepare for an exam.` }];
  $('#page-content').innerHTML = `${pageHeading('YOUR ACADEMIC COPILOT','Meet Nova AI ✦','Ask questions, understand difficult concepts and make revision more effective.')}
    <article class="card chat-card"><aside class="chat-sidebar"><h3>Try asking Nova</h3><button class="chat-history-button" data-action="chat-prompt" data-prompt="Explain DBMS normalisation with a simple example.">Explain DBMS normalisation</button><button class="chat-history-button" data-action="chat-prompt" data-prompt="Help me understand binary search trees.">Understand binary trees</button><button class="chat-history-button" data-action="chat-prompt" data-prompt="Create five practice questions on computer networks.">Create practice questions</button><button class="chat-history-button" data-action="chat-prompt" data-prompt="Help me make a revision plan for my exams.">Plan exam revision</button><button class="text-action" style="margin-top:17px" data-action="clear-chat">Clear conversation</button></aside>
    <div class="chat-main"><div class="chat-header"><span class="nova-avatar"><i data-lucide="sparkles"></i></span><div><b>Nova AI</b><small>● Academic assistant</small></div></div><div id="chat-messages" class="chat-messages">${messages.map(m=>`<div class="chat-message ${m.role==='user'?'user':''}">${esc(m.content)}</div>`).join('')}</div><form id="chat-form" class="chat-compose"><input name="message" placeholder="Ask Nova anything about your studies..." autocomplete="off" required maxlength="6000"><button type="submit" aria-label="Send message"><i data-lucide="arrow-up"></i></button></form><div class="chat-disclaimer">Nova AI uses an API key configured by the website owner. AI responses can make mistakes — verify important academic information.</div></div></article>`;
  if (window.lucide) lucide.createIcons();
  const box = $('#chat-messages'); if (box) box.scrollTop = box.scrollHeight;
}
function renderCalendar() {
  const now = new Date(); const year = now.getFullYear(), month = now.getMonth(); const first = new Date(year,month,1); const offset = (first.getDay()+6)%7; const days = new Date(year,month+1,0).getDate();
  const assignments = state.assignments.filter(a => a.status !== 'Completed');
  let cells = '';
  for (let i=0;i<offset;i++) cells += '<div class="calendar-day" style="opacity:.25"></div>';
  for (let day=1;day<=days;day++) {
    const iso = `${year}-${String(month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
    const dayItems = assignments.filter(a=>new Date(a.due_at).toLocaleDateString('en-CA')===iso);
    const today = day===now.getDate();
    cells += `<div class="calendar-day ${today?'today':''}"><div class="day-number">${day}</div>${dayItems.slice(0,2).map(a=>`<span class="calendar-event ${new Date(a.due_at)<new Date()?'alert':''}" title="${esc(a.title)}">${esc(a.title)}</span>`).join('')}${dayItems.length>2?`<span class="calendar-event">+${dayItems.length-2} more</span>`:''}</div>`;
  }
  const upcoming = assignments.sort((a,b)=>new Date(a.due_at)-new Date(b.due_at)).slice(0,6);
  $('#page-content').innerHTML = `${pageHeading('PLAN AHEAD','Academic calendar','Keep your assignment deadlines and important dates in view.')}
    <article class="card panel"><div class="panel-head"><div><h2>${esc(now.toLocaleDateString(undefined,{month:'long',year:'numeric'}))}</h2><p>Assignment deadlines are highlighted in red when overdue.</p></div><button class="btn btn-light btn-small" data-page="assignments">Manage assignments</button></div><div class="calendar-grid" style="margin-bottom:7px">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>`<div class="calendar-weekday">${d}</div>`).join('')}</div><div class="calendar-grid">${cells}</div></article>
    <article class="card panel" style="margin-top:14px"><div class="panel-head"><div><h2>Upcoming deadlines</h2><p>Your next due dates</p></div></div>${upcoming.length?`<div class="deadline-list">${upcoming.map(a=>`<div class="deadline-row"><span class="deadline-dot ${new Date(a.due_at)<new Date()?'urgent':''}"></span><div class="deadline-info"><b>${esc(a.title)}</b><small>${esc(a.subject)}</small></div><span class="due-pill ${new Date(a.due_at)<new Date()?'warning':''}">${esc(dateLabel(a.due_at,{day:'numeric',month:'short'}))}</span></div>`).join('')}</div>`:'<div class="empty-state">No upcoming assignment deadlines.</div>'}</article>`;
  if (window.lucide) lucide.createIcons();
}
function renderProgress() {
  const d=state.dashboard?.stats||{}; const total=d.total||0; const completed=d.completed||0; const completion=total?Math.round(completed/total*100):0;
  const minutes=d.studyMinutes||0;
  const bars = [0,1,2,3,4,5,6].map(i=>{const date=new Date();date.setDate(date.getDate()+i);const dateStr=date.toISOString().slice(0,10);const mins=(state.plan?.plan||[]).filter(x=>x.date===dateStr).reduce((s,x)=>s+Number(x.minutes||0),0);return {day:date.toLocaleDateString(undefined,{weekday:'short'}),mins};});
  const max=Math.max(1,...bars.map(x=>x.mins));
  $('#page-content').innerHTML = `${pageHeading('NOTICE YOUR PROGRESS','My progress','A clear picture of your completed work, attendance and planned study time.')}
    <div class="stat-grid"><article class="card stat-card"><div class="stat-top">Tasks completed <span class="stat-icon"><i data-lucide="check-check"></i></span></div><div class="stat-value">${completed}</div><div class="stat-foot">Out of ${total} assignments</div></article><article class="card stat-card"><div class="stat-top">Completion rate <span class="stat-icon pistachio"><i data-lucide="target"></i></span></div><div class="stat-value">${completion}%</div><div class="stat-foot">Based on your assignment tracker</div></article><article class="card stat-card"><div class="stat-top">Planned study time <span class="stat-icon blue"><i data-lucide="clock"></i></span></div><div class="stat-value">${(minutes/60).toFixed(1)} hrs</div><div class="stat-foot">In the current weekly plan</div></article><article class="card stat-card"><div class="stat-top">Attendance average <span class="stat-icon"><i data-lucide="graduation-cap"></i></span></div><div class="stat-value">${Number(d.attendance||0).toFixed(1)}%</div><div class="stat-foot ${d.attendance<75?'alert':'good'}">${d.attendance<75?'Needs attention':'Keep it consistent'}</div></article></div>
    <div class="analytics-grid"><article class="card panel"><div class="panel-head"><div><h2>Planned study time</h2><p>Minutes scheduled per day in your latest plan</p></div></div><div class="bar-chart">${bars.map(b=>`<div class="bar-column"><span style="height:${Math.max(4,b.mins/max*145)}px"></span><small>${esc(b.day)}</small></div>`).join('')}</div></article><article class="card panel"><div class="panel-head"><div><h2>Subject attendance</h2><p>Attendance recorded in your profile</p></div></div><div class="subject-progress">${state.attendance.length?state.attendance.map(a=>{const pct=Number(a.percentage||0);return `<div class="subject-progress-row"><b>${esc(a.subject)}</b><small>${pct.toFixed(1)}%</small><div class="track"><span style="width:${Math.min(100,pct)}%;background:${pct<75?'var(--red)':'var(--moss)'}"></span></div></div>`}).join(''):'<div class="empty-state">Add attendance records to see subject progress.</div>'}</div></article></div>
    <p class="field-hint" style="margin-top:12px">Study time shown here is based on generated study-plan sessions, not automatically measured screen time.</p>`;
  if (window.lucide) lucide.createIcons();
}
function renderNotes() {
  $('#page-content').innerHTML = `${pageHeading('KEEP YOUR LEARNING CLOSE','Digital notes','Create a home for useful explanations, class notes and revision points.','<button class="btn btn-primary" data-action="new-note"><i data-lucide="plus"></i> Create note</button>')}
    ${state.notes.length?`<div class="notes-grid">${state.notes.map(n=>`<article class="card note-card"><div class="card-topline"><span class="tag">${esc(n.subject||'PERSONAL NOTE')}</span><span class="muted" style="font-size:8px">${esc(dateLabel(n.updated_at))}</span></div><h3>${esc(n.title)}</h3><p>${esc(n.content.length>180?n.content.slice(0,180)+'…':n.content)}</p><div class="note-footer"><small>Saved to your account</small><div class="button-row"><button class="text-action" data-action="edit-note" data-id="${n.id}">Edit</button><button class="text-action delete" data-action="delete-note" data-id="${n.id}">Delete</button></div></div></article>`).join('')}</div>`:`<article class="card empty-state"><i data-lucide="notebook-pen"></i><b>Your notes space is ready</b>Create your first note to keep useful study material close.</article>`}`;
  if (window.lucide) lucide.createIcons();
}
function renderAttendance() {
  const average = state.attendance.length ? state.attendance.reduce((n,a)=>n+Number(a.percentage||0),0)/state.attendance.length : 0;
  $('#page-content').innerHTML = `${pageHeading('KEEP AN EYE ON YOUR CLASSES','Attendance tracker','Record classes attended and spot subjects that may need attention.','<button class="btn btn-primary" data-action="new-attendance"><i data-lucide="plus"></i> Add subject</button>')}
    <div class="stat-grid"><article class="card stat-card"><div class="stat-top">Overall average <span class="stat-icon"><i data-lucide="chart-pie"></i></span></div><div class="stat-value">${average.toFixed(1)}%</div><div class="stat-foot ${average<75?'alert':'good'}">${average<75?'Below 75%':'Across recorded subjects'}</div></article><article class="card stat-card"><div class="stat-top">Subjects tracked <span class="stat-icon pistachio"><i data-lucide="book-open"></i></span></div><div class="stat-value">${state.attendance.length}</div><div class="stat-foot">Update records as classes happen</div></article></div>
    ${state.attendance.length?`<div class="attendance-grid">${state.attendance.map(a=>{const pct=Number(a.percentage||0);return `<article class="card attendance-card"><span class="tag ${pct<75?'red':'green'}">${pct<75?'NEEDS ATTENTION':'ON TRACK'}</span><h3>${esc(a.subject)}</h3><div class="attendance-percent">${pct.toFixed(1)}%</div><p>${a.classes_attended} attended out of ${a.classes_held} classes</p><div class="track"><span style="width:${Math.min(100,pct)}%;background:${pct<75?'var(--red)':'var(--moss)'}"></span></div><button class="text-action" data-action="edit-attendance" data-subject="${esc(a.subject)}">Update record</button></article>`}).join('')}</div>`:`<article class="card empty-state"><i data-lucide="chart-pie"></i><b>No attendance records yet</b>Add a subject and enter the total classes held and attended.</article>`}`;
  if (window.lucide) lucide.createIcons();
}
function renderSettings() {
  const u=state.user;
  $('#page-content').innerHTML = `${pageHeading('YOUR ACCOUNT','Profile & settings','Manage your student details and account security.')}
    <div class="settings-layout"><article class="card settings-card"><h2>Student profile</h2><p>Your details help OffCampus organise your academic workspace.</p><form id="profile-form"><div class="field"><label>Full name</label><input name="name" value="${esc(u.name)}" required minlength="2"></div><div class="field"><label>Email address</label><input value="${esc(u.email)}" disabled></div><div class="field"><label>College</label><input name="college" value="${esc(u.college||'')}" placeholder="Your college name"></div><div class="field"><label>Department</label><input name="department" value="${esc(u.department||'')}" placeholder="e.g. Computer Engineering"></div><div class="field"><label>Semester</label><select name="semester"><option value="">Select semester</option>${Array.from({length:8},(_,i)=>`<option ${u.semester===`Semester ${i+1}`?'selected':''}>Semester ${i+1}</option>`).join('')}</select></div><button class="btn btn-primary" type="submit">Save profile</button></form></article>
    <article class="card settings-card"><h2>Change password</h2><p>Use a strong password you do not use on other websites.</p><form id="password-form"><div class="field"><label>Current password</label><input type="password" name="currentPassword" required autocomplete="current-password"></div><div class="field"><label>New password</label><input type="password" name="newPassword" required minlength="8" autocomplete="new-password"></div><div class="field"><label>Confirm new password</label><input type="password" name="confirmPassword" required minlength="8" autocomplete="new-password"></div><button class="btn btn-primary" type="submit">Update password</button></form><hr style="border:0;border-top:1px solid #eeede4;margin:22px 0"><h2>Sign out</h2><p>Sign out of OffCampus on this device.</p><button class="btn btn-light" data-action="logout"><i data-lucide="log-out"></i> Sign out</button></article></div>`;
  if (window.lucide) lucide.createIcons();
}
function openModal(title, html) {
  $('#modal-root').innerHTML = `<div class="modal-backdrop" data-action="close-modal"><section class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="modal-header"><h2>${esc(title)}</h2><button class="modal-close" data-action="close-modal" type="button" aria-label="Close">×</button></div>${html}</section></div>`;
  if (window.lucide) lucide.createIcons();
}
function closeModal() { $('#modal-root').innerHTML=''; }
function openAssignmentModal() {
  const defaultDate=new Date(Date.now()+86400000); defaultDate.setMinutes(0,0,0); const local=new Date(defaultDate.getTime()-defaultDate.getTimezoneOffset()*60000).toISOString().slice(0,16);
  openModal('Add an assignment',`<form id="assignment-form" class="modal-form"><label>Assignment title<input name="title" placeholder="e.g. DBMS Case Study" required maxlength="180"></label><label>Subject<input name="subject" placeholder="e.g. Database Management"></label><label>Description<textarea name="description" rows="3" placeholder="What do you need to complete?"></textarea></label><label>Submission deadline<input type="datetime-local" name="dueAt" value="${local}" required></label><label>Priority<select name="priority"><option>Medium</option><option>Low</option><option>High</option><option>Urgent</option></select></label><div class="modal-actions"><button class="btn btn-light" type="button" data-action="close-modal">Cancel</button><button class="btn btn-primary" type="submit">Save assignment</button></div></form>`);
}
function openClassModal() {
  openModal('Add a class',`<form id="class-form" class="modal-form"><label>Subject<input name="subject" placeholder="e.g. Data Structures" required maxlength="120"></label><div class="field-grid"><label>Day<select name="dayOfWeek">${dayNames.map((d,i)=>`<option value="${i}" ${i===1?'selected':''}>${d}</option>`).join('')}</select></label><label>Room<input name="room" placeholder="Room 302"></label></div><label>Professor<input name="professor" placeholder="Professor name"></label><div class="field-grid"><label>Start time<input type="time" name="startTime" value="09:00" required></label><label>End time<input type="time" name="endTime" value="10:00" required></label></div><div class="modal-actions"><button class="btn btn-light" type="button" data-action="close-modal">Cancel</button><button class="btn btn-primary" type="submit">Add to timetable</button></div></form>`);
}
function openNoteModal(note = null) {
  openModal(note?'Edit note':'Create a note',`<form id="note-form" class="modal-form" data-id="${note?.id||''}"><label>Note title<input name="title" value="${esc(note?.title||'')}" placeholder="e.g. DBMS revision notes" required maxlength="180"></label><label>Subject<input name="subject" value="${esc(note?.subject||'')}" placeholder="e.g. DBMS"></label><label>Content<textarea name="content" rows="7" placeholder="Write your notes here..." required>${esc(note?.content||'')}</textarea></label><div class="modal-actions"><button class="btn btn-light" type="button" data-action="close-modal">Cancel</button><button class="btn btn-primary" type="submit">Save note</button></div></form>`);
}
function openAttendanceModal(item = null) {
  openModal(item?'Update attendance':'Add attendance record',`<form id="attendance-form" class="modal-form"><label>Subject<input name="subject" value="${esc(item?.subject||'')}" placeholder="e.g. Computer Networks" required maxlength="120" ${item?'readonly':''}></label><div class="field-grid"><label>Classes held<input name="classesHeld" type="number" min="0" step="1" value="${item?.classes_held??0}" required></label><label>Classes attended<input name="classesAttended" type="number" min="0" step="1" value="${item?.classes_attended??0}" required></label></div><div class="field-hint">Attended classes cannot be greater than classes held.</div><div class="modal-actions"><button class="btn btn-light" type="button" data-action="close-modal">Cancel</button><button class="btn btn-primary" type="submit">Save attendance</button></div></form>`);
}
async function reloadDashboard() { state.dashboard = await api('/api/dashboard'); updateAlertIndicators(); }
async function reloadAssignments() { state.assignments = (await api('/api/assignments')).items; updateAlertIndicators(); }
async function reloadTimetable() { state.timetable = (await api('/api/timetable')).items; }
async function reloadNotes() { state.notes = (await api('/api/notes')).items; }
async function reloadAttendance() { state.attendance = (await api('/api/attendance')).items; }
async function reloadPlan() { state.plan = (await api('/api/study-plan/latest')).plan; }

async function handleFormSubmit(event) {
  event.preventDefault();
  const form=event.target; if (!(form instanceof HTMLFormElement)) return;
  const fd=new FormData(form); const values=Object.fromEntries(fd.entries());
  try {
    if (form.id==='login-form') {
      setBusy(form,true); const data=await api('/api/auth/login',{method:'POST',body:values}); await enterApp(data.user); toast('Welcome back!');
    } else if (form.id==='register-form') {
      setBusy(form,true); const data=await api('/api/auth/register',{method:'POST',body:values}); await enterApp(data.user); toast('Your OffCampus account is ready!');
    } else if (form.id==='assignment-form') {
      const dueAt=new Date(values.dueAt); if(Number.isNaN(dueAt.getTime())) throw new Error('Choose a valid submission date.');
      await api('/api/assignments',{method:'POST',body:{...values,dueAt:dueAt.toISOString()}}); closeModal(); await Promise.all([reloadAssignments(),reloadDashboard()]); navigate('assignments'); toast('Assignment saved.');
    } else if (form.id==='class-form') {
      await api('/api/timetable',{method:'POST',body:{...values,dayOfWeek:Number(values.dayOfWeek)}}); closeModal(); await Promise.all([reloadTimetable(),reloadDashboard()]); navigate('timetable'); toast('Class added to your timetable.');
    } else if (form.id==='note-form') {
      const id=form.dataset.id;
      await api(id?`/api/notes/${id}`:'/api/notes',{method:id?'PUT':'POST',body:values}); closeModal(); await reloadNotes(); navigate('notes'); toast(id?'Note updated.':'Note saved.');
    } else if (form.id==='attendance-form') {
      await api('/api/attendance',{method:'POST',body:{...values,classesHeld:Number(values.classesHeld),classesAttended:Number(values.classesAttended)}}); closeModal(); await Promise.all([reloadAttendance(),reloadDashboard()]); navigate('attendance'); toast('Attendance record saved.');
    } else if (form.id==='planner-form') {
      const subjects=values.subjects.split('\n').map(line=>{const parts=line.split(/\s+-\s+/);return {name:parts[0]?.trim(),difficulty:parts[1]?.trim()||'Moderate'};}).filter(s=>s.name);
      const data=await api('/api/study-plan/generate',{method:'POST',body:{subjects,dailyHours:Number(values.dailyHours),sessionMinutes:Number(values.sessionMinutes)}}); state.plan=data.plan; await reloadDashboard(); renderPlanner(); toast('Your weekly study plan has been saved.');
    } else if (form.id==='chat-form') {
      const message=values.message.trim(); if(!message)return;
      state.chat.push({role:'user',content:message}); renderChat();
      const box=$('#chat-messages'); const pending=document.createElement('div'); pending.className='chat-message'; pending.textContent='Nova is thinking…'; box.appendChild(pending); box.scrollTop=box.scrollHeight;
      const history=state.chat.slice(0,-1).slice(-8); try { const data=await api('/api/ai/chat',{method:'POST',body:{message,history}}); pending.remove(); state.chat.push({role:'assistant',content:data.answer}); renderChat(); } catch(error) { pending.remove(); state.chat.push({role:'assistant',content:`I could not reach the AI service: ${error.message}`}); renderChat(); throw error; }
    } else if (form.id==='profile-form') {
      const data=await api('/api/profile',{method:'PATCH',body:values}); state.user=data.user; updateIdentity(); toast('Profile updated.');
    } else if (form.id==='password-form') {
      if(values.newPassword!==values.confirmPassword) throw new Error('Your new passwords do not match.');
      await api('/api/profile/password',{method:'PATCH',body:{currentPassword:values.currentPassword,newPassword:values.newPassword}}); form.reset(); toast('Password updated.');
    }
  } catch(error) { toast(error.message,'error'); }
  finally { setBusy(form,false); }
}
async function markNotificationRead(id) {
  try { await api(`/api/notifications/${id}/read`,{method:'PATCH',body:{}}); state.notifications=(await api('/api/notifications')).items; updateAlertIndicators(); renderNotifications(); }
  catch(error){toast(error.message,'error');}
}
function renderNotifications() {
  const panel=$('#notification-popover'); const unread=state.notifications.filter(n=>!n.read_at).length;
  panel.innerHTML=`<div style="display:flex;align-items:center;justify-content:space-between"><h3>Notifications ${unread?`(${unread})`:''}</h3><button class="subtle-link" data-action="read-all">Mark all read</button></div>${state.notifications.length?state.notifications.slice(0,7).map(n=>`<div class="notification-item"><span class="deadline-dot ${n.kind==='deadline'?'urgent':''}" style="margin-top:3px"></span><div style="flex:1"><b>${esc(n.title)}</b><p>${esc(n.message)}</p>${!n.read_at?`<button data-action="read-notification" data-id="${n.id}">Mark read</button>`:'<small class="muted">Read</small>'}</div></div>`).join(''):'<div class="empty-state">You have no notifications.</div>'}`;
}
async function handleClick(event) {
  const pageButton=event.target.closest('[data-page]'); if(pageButton){navigate(pageButton.dataset.page);return;}
  const authTab=event.target.closest('[data-auth-tab]'); if(authTab){setAuthTab(authTab.dataset.authTab);return;}
  const actionButton=event.target.closest('[data-action]'); if(!actionButton)return;
  const action=actionButton.dataset.action; const id=actionButton.dataset.id;
  try {
    if(action==='new-assignment') openAssignmentModal();
    else if(action==='new-class') openClassModal();
    else if(action==='new-note') openNoteModal();
    else if(action==='new-attendance') openAttendanceModal();
    else if(action==='close-modal'){if(event.target===actionButton || actionButton.classList.contains('modal-close'))closeModal();}
    else if(action==='select-day'){state.timetableDay=Number(actionButton.dataset.day);renderTimetable();}
    else if(action==='update-assignment') { await api(`/api/assignments/${id}`,{method:'PATCH',body:{status:actionButton.dataset.status}}); await Promise.all([reloadAssignments(),reloadDashboard()]); navigate('assignments'); toast('Assignment status updated.'); }
    else if(action==='delete-assignment') { if(!confirm('Delete this assignment?'))return; await api(`/api/assignments/${id}`,{method:'DELETE'}); await Promise.all([reloadAssignments(),reloadDashboard()]); renderAssignments(); toast('Assignment deleted.'); }
    else if(action==='delete-class') { if(!confirm('Remove this class from your timetable?'))return; await api(`/api/timetable/${id}`,{method:'DELETE'}); await Promise.all([reloadTimetable(),reloadDashboard()]); renderTimetable(); toast('Class removed.'); }
    else if(action==='edit-note') { const note=state.notes.find(n=>n.id===id); if(note)openNoteModal(note); }
    else if(action==='delete-note') { if(!confirm('Delete this note?'))return; await api(`/api/notes/${id}`,{method:'DELETE'}); await reloadNotes(); renderNotes(); toast('Note deleted.'); }
    else if(action==='edit-attendance') { const item=state.attendance.find(x=>x.subject===actionButton.dataset.subject); if(item)openAttendanceModal(item); }
    else if(action==='logout') { await api('/api/auth/logout',{method:'POST',body:{}}); state.user=null; state.chat=[]; showAuth('login'); toast('You have signed out.'); }
    else if(action==='chat-prompt') { const input=$('#chat-form input[name="message"]'); if(input){input.value=actionButton.dataset.prompt;input.focus();} }
    else if(action==='clear-chat') { state.chat=[]; renderChat(); }
    else if(action==='read-notification') await markNotificationRead(id);
    else if(action==='read-all') { await api('/api/notifications/read-all',{method:'POST',body:{}}); state.notifications=(await api('/api/notifications')).items; updateAlertIndicators(); renderNotifications(); }
  } catch(error) { toast(error.message,'error'); }
}
async function init() {
  if(window.lucide)lucide.createIcons();
  document.addEventListener('click',handleClick);
  document.addEventListener('submit',handleFormSubmit);
  $('#assignment-search')?.addEventListener('input',()=>{});
  document.addEventListener('input',event=>{
    if(event.target.id==='assignment-search'){state.assignmentSearch=event.target.value;const pos=event.target.selectionStart;renderAssignments();const input=$('#assignment-search');input.focus();input.setSelectionRange(pos,pos);}
  });
  document.addEventListener('change',event=>{
    if(event.target.id==='assignment-filter'){state.assignmentFilter=event.target.value;renderAssignments();}
  });
  $('#mobile-menu').addEventListener('click',()=>$('#sidebar').classList.toggle('mobile-open'));
  $('#notification-button').addEventListener('click',async()=>{
    const panel=$('#notification-popover'); panel.hidden=!panel.hidden;
    if(!panel.hidden){try{state.notifications=(await api('/api/notifications')).items;renderNotifications();}catch(error){toast(error.message,'error');}}
  });
  document.addEventListener('click',event=>{
    if(!event.target.closest('.notification-wrap'))$('#notification-popover').hidden=true;
  });
  $('#global-search').addEventListener('keydown',event=>{
    if(event.key!=='Enter')return; const q=event.target.value.trim().toLowerCase();
    if(!q)return;
    const assignmentMatch=state.assignments.some(a=>`${a.title} ${a.subject}`.toLowerCase().includes(q));
    const noteMatch=state.notes.some(n=>`${n.title} ${n.subject} ${n.content}`.toLowerCase().includes(q));
    if(assignmentMatch){state.assignmentSearch=event.target.value;navigate('assignments');}
    else if(noteMatch)navigate('notes');
    else if(q.includes('class')||q.includes('time'))navigate('timetable');
    else if(q.includes('ai')||q.includes('chat'))navigate('chat');
    else toast('No matching assignment or note found.','error');
  });
  $$('.auth-tab').forEach(x=>x.addEventListener('click',()=>setAuthTab(x.dataset.authTab)));
  try { const data=await api('/api/auth/me'); await enterApp(data.user); }
  catch { showAuth('login'); }
}
init();
