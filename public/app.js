const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const money = n => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
const editor = $('#editor'), form = editor.querySelector('form');
let me, page = 1, rows = [], editing = null, request = 0;

async function api(url, method = 'GET', body) {
  const res = await fetch(`api/${url}`, { method, headers: body && { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const data = res.status === 204 ? null : await res.json();
  if (!res.ok) {
    if (res.status === 401 && url !== 'login') show(false);
    throw new Error(data.error);
  }
  return data;
}
const show = signedIn => { $('#app').hidden = !signedIn; $('#login').hidden = signedIn; if (!signedIn) editor.close(); };
const options = (list, first) => (first ? `<option value="">${first}</option>` : '') + list.map(x => `<option>${esc(x)}</option>`).join('');
const query = () => new URLSearchParams({ search: $('#search').value, department: $('#department').value, status: $('#status').value, sort: $('#sort').value, page });

async function load() {
  const current = ++request;
  try {
    const [stats, list] = await Promise.all([api('stats'), api(`employees?${query()}`)]);
    if (current !== request) return;
    rows = list.rows; page = list.page;
    const admin = me.role === 'admin';
    const figures = [['People', stats.total], ['Active', stats.active], ['On leave', stats.leave]];
    if (admin) figures.push(['Annual payroll', money(stats.payroll)]);
    $('#stats').innerHTML = figures.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    $('#band').innerHTML = stats.byDepartment.map(d => `<button data-dept="${esc(d.department)}" aria-pressed="${$('#department').value === d.department}">${esc(d.department)} <b>${d.count}</b></button>`).join('');
    [...$('#band').children].forEach((el, i) => el.style.flexGrow = stats.byDepartment[i].count);
    $('#rows').innerHTML = rows.map(e => `<tr>
      <td><strong>${esc(e.name)}</strong><small>${esc(e.title)}, ${esc(e.email)}</small></td>
      <td>${esc(e.department)}</td><td>${esc(e.joined)}</td><td>${esc(e.status)}</td>
      ${admin ? `<td>${money(e.salary)}</td><td><button data-edit="${e.id}">Edit</button> <button data-delete="${e.id}">Delete</button></td>` : ''}</tr>`).join('')
      || '<tr><td colspan="6">No employees match. Clear the search or filters.</td></tr>';
    $('#pageinfo').textContent = `Page ${list.page} of ${list.pages} (${list.total} results)`;
    $('#prev').disabled = list.page <= 1; $('#next').disabled = list.page >= list.pages;
    $('#export').href = `api/export.csv?${query()}`;
  } catch (e) { $('#message').textContent = e.message; }
}

async function start() {
  try { me = await api('me'); } catch { return show(false); }
  $('#who').textContent = `${me.email} (${me.role})`;
  $('#department').innerHTML = options(me.departments, 'All departments');
  $('#status').innerHTML = options(me.statuses, 'All statuses');
  form.department.innerHTML = options(me.departments);
  form.status.innerHTML = options(me.statuses);
  document.querySelectorAll('.admin').forEach(el => el.hidden = me.role !== 'admin');
  page = 1; show(true); load();
}

function openEditor(emp) {
  editing = emp?.id ?? null;
  form.reset();
  form.querySelector('h2').textContent = emp ? 'Edit employee' : 'Add employee';
  form.querySelector('.error').textContent = '';
  if (emp) for (const [k, v] of Object.entries(emp)) if (form.elements[k]) form.elements[k].value = v;
  editor.showModal();
}

$('#login').onsubmit = async e => {
  e.preventDefault();
  try { await api('login', 'POST', Object.fromEntries(new FormData(e.target))); e.target.reset(); e.target.querySelector('.error').textContent = ''; start(); }
  catch (err) { e.target.querySelector('.error').textContent = err.message; }
};
form.onsubmit = async e => {
  e.preventDefault();
  try {
    await api(editing ? `employees/${editing}` : 'employees', editing ? 'PUT' : 'POST', Object.fromEntries(new FormData(form)));
    editor.close(); $('#message').textContent = 'Employee saved'; load();
  } catch (err) { form.querySelector('.error').textContent = err.message; }
};
$('#rows').onclick = async e => {
  const { edit, delete: del } = e.target.dataset;
  if (edit) openEditor(rows.find(r => r.id == edit));
  if (del && confirm(`Delete ${rows.find(r => r.id == del).name}? This cannot be undone.`)) {
    try { await api(`employees/${del}`, 'DELETE'); $('#message').textContent = 'Employee deleted'; load(); }
    catch (err) { $('#message').textContent = err.message; }
  }
};
$('#band').onclick = e => {
  const dept = e.target.closest('button')?.dataset.dept;
  if (!dept) return;
  $('#department').value = $('#department').value === dept ? '' : dept;
  page = 1; load();
};
let timer;
$('#search').oninput = () => { clearTimeout(timer); timer = setTimeout(() => { page = 1; load(); }, 250); };
['department', 'status', 'sort'].forEach(id => $(`#${id}`).onchange = () => { page = 1; load(); });
$('#prev').onclick = () => { page--; load(); };
$('#next').onclick = () => { page++; load(); };
$('#add').onclick = () => openEditor();
$('#cancel').onclick = () => editor.close();
$('#logout').onclick = async () => { await api('logout', 'POST'); show(false); };
$('#theme').onclick = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('theme', next);
};
document.documentElement.dataset.theme = localStorage.getItem('theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
start();
