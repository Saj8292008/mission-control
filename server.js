const express = require('express');
const cors = require('cors');
const fs = require('fs').promises;
const path = require('path');

const app = express();
const PORT = 4000;

app.use(cors());
app.use(express.json());

const PROJECTS_FILE = path.join(__dirname, 'data', 'projects.json');
const MEMORY_DIR = '/Users/sydneyjackson/clawd/memory';
const MEMORY_FILE = '/Users/sydneyjackson/clawd/MEMORY.md';

async function ensureDataDir() {
  try {
    await fs.mkdir(path.join(__dirname, 'data'), { recursive: true });
  } catch (e) {}
}

async function loadProjects() {
  try {
    const data = await fs.readFile(PROJECTS_FILE, 'utf8');
    return JSON.parse(data);
  } catch (e) {
    return { lastUpdated: new Date().toISOString(), updatedBy: "Jay", projects: [], ideas: [], recentCompletions: [], weeklyGoals: { week: "", goals: [] } };
  }
}

async function saveProjects(data) {
  await ensureDataDir();
  data.lastUpdated = new Date().toISOString();
  await fs.writeFile(PROJECTS_FILE, JSON.stringify(data, null, 2));
  return data;
}

app.get('/api/projects', async (req, res) => {
  res.json(await loadProjects());
});

app.post('/api/projects/completion', async (req, res) => {
  const { project, what } = req.body;
  const data = await loadProjects();
  data.recentCompletions.unshift({ date: new Date().toISOString().split('T')[0], project, what });
  data.recentCompletions = data.recentCompletions.slice(0, 20);
  data.updatedBy = 'Jay';
  await saveProjects(data);
  res.json({ success: true });
});

app.put('/api/projects/goal/:projectId/:goalId', async (req, res) => {
  const { projectId, goalId } = req.params;
  const { status, notes } = req.body;
  const data = await loadProjects();
  const project = data.projects.find(p => p.id === projectId);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const goal = project.goals.find(g => g.id === goalId);
  if (!goal) return res.status(404).json({ error: 'Goal not found' });
  if (status) goal.status = status;
  if (notes) goal.notes = notes;
  await saveProjects(data);
  res.json({ success: true });
});

// ========== MEMORY API ==========

app.get('/api/memory', async (req, res) => {
  try {
    const files = await fs.readdir(MEMORY_DIR);
    const dailyFiles = files
      .filter(f => f.match(/^\d{4}-\d{2}-\d{2}\.md$/))
      .sort()
      .reverse()
      .slice(0, 7);

    const dailyNotes = [];
    for (const file of dailyFiles.slice(0, 5)) {
      const content = await fs.readFile(path.join(MEMORY_DIR, file), 'utf-8');
      const lines = content.split('\n').filter(l => l.trim() && !l.startsWith('#'));
      dailyNotes.push({
        date: file.replace('.md', ''),
        preview: lines.slice(0, 3).join(' ').substring(0, 150),
        content: content
      });
    }

    let mainMemory = '';
    try {
      mainMemory = await fs.readFile(MEMORY_FILE, 'utf-8');
    } catch (e) {
      mainMemory = 'MEMORY.md not found';
    }

    res.json({ dailyNotes, allDays: dailyFiles, mainMemory });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/memory/:date', async (req, res) => {
  try {
    const { date } = req.params;
    const filePath = path.join(MEMORY_DIR, `${date}.md`);
    const content = await fs.readFile(filePath, 'utf-8');
    res.json({ date, content });
  } catch (error) {
    res.status(404).json({ error: `Memory file not found for ${req.params.date}` });
  }
});

app.post('/api/memory/note', async (req, res) => {
  try {
    const { note, category } = req.body;
    if (!note) return res.status(400).json({ error: 'Note content required' });

    const today = new Date().toISOString().split('T')[0];
    const filePath = path.join(MEMORY_DIR, `${today}.md`);

    let existingContent = '';
    try {
      existingContent = await fs.readFile(filePath, 'utf-8');
    } catch (e) {
      existingContent = `# ${today}\n\n`;
    }

    const time = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
    const categoryTag = category ? `[${category}] ` : '';
    const newEntry = `\n### ${time} - ${categoryTag}Note from Mission Control\n${note}\n`;

    await fs.writeFile(filePath, existingContent + newEntry);
    res.json({ success: true, message: 'Note saved!', file: `${today}.md` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ========== WORK QUEUE API ==========

const WORK_QUEUE_FILE = '/Users/sydneyjackson/clawd/tools/work-queue.json';

app.get('/api/queue', async (req, res) => {
  try {
    const data = await fs.readFile(WORK_QUEUE_FILE, 'utf-8');
    res.json(JSON.parse(data));
  } catch (error) {
    res.json({ queue: [], blocked: [], ideas: [], error: 'Queue not found' });
  }
});

app.post('/api/queue/task', async (req, res) => {
  try {
    const { title, description, priority, project, tags } = req.body;
    if (!title) return res.status(400).json({ error: 'Title required' });

    let data;
    try {
      data = JSON.parse(await fs.readFile(WORK_QUEUE_FILE, 'utf-8'));
    } catch (e) {
      data = { queue: [], blocked: [], ideas: [], completed: [] };
    }

    const task = {
      id: Date.now().toString(),
      title,
      description: description || '',
      priority: priority || 'medium',
      status: 'queued',
      project: project || 'general',
      createdAt: new Date().toISOString(),
      tags: tags || []
    };

    data.queue.push(task);
    data.lastUpdated = new Date().toISOString();
    data.updatedBy = 'Mission Control';

    await fs.writeFile(WORK_QUEUE_FILE, JSON.stringify(data, null, 2));
    res.json({ success: true, task });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ========== 2ND BRAIN API ==========

const SECOND_BRAIN_DIR = '/Users/sydneyjackson/second-brain';

app.get('/api/brain/search', async (req, res) => {
  try {
    const { q } = req.query;
    if (!q) return res.json({ results: [] });

    const searchTerm = q.toLowerCase();
    const results = [];

    // Search concepts
    const conceptsDir = path.join(SECOND_BRAIN_DIR, 'concepts');
    try {
      const files = await fs.readdir(conceptsDir);
      for (const file of files) {
        if (!file.endsWith('.md')) continue;
        const content = await fs.readFile(path.join(conceptsDir, file), 'utf-8');
        if (content.toLowerCase().includes(searchTerm)) {
          const title = content.split('\n')[0].replace('#', '').trim();
          results.push({ type: 'concept', file, title, preview: content.substring(0, 200) });
        }
      }
    } catch (e) {}

    // Search research
    const researchDir = path.join(SECOND_BRAIN_DIR, 'research');
    try {
      const files = await fs.readdir(researchDir);
      for (const file of files) {
        if (!file.endsWith('.md')) continue;
        const content = await fs.readFile(path.join(researchDir, file), 'utf-8');
        if (content.toLowerCase().includes(searchTerm)) {
          const title = content.split('\n')[0].replace('#', '').trim();
          results.push({ type: 'research', file, title, preview: content.substring(0, 200) });
        }
      }
    } catch (e) {}

    res.json({ query: q, results });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/', (req, res) => {
  res.send(getHTML());
});

function getHTML() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Mission Control | Jay & Syd</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    body { background: #0a0a1a; }
    .card { background: rgba(30, 30, 50, 0.5); border: 1px solid rgba(255,255,255,0.1); }
    .card:hover { border-color: rgba(255,255,255,0.2); }
  </style>
</head>
<body class="text-white min-h-screen">
  <div class="border-b border-gray-800" style="background:#0d0d20">
    <div class="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
      <div class="flex items-center gap-6">
        <h1 class="text-xl font-bold">🚀 Mission Control</h1>
        <div class="flex gap-1">
          <button onclick="setTab('projects')" id="tab-projects" class="tab px-4 py-2 rounded-lg bg-gray-800">📋 Projects</button>
          <button onclick="setTab('queue')" id="tab-queue" class="tab px-4 py-2 rounded-lg text-gray-400 hover:bg-gray-800/50">🎯 Work Queue</button>
          <button onclick="setTab('memory')" id="tab-memory" class="tab px-4 py-2 rounded-lg text-gray-400 hover:bg-gray-800/50">🧠 Memory</button>
          <button onclick="setTab('brain')" id="tab-brain" class="tab px-4 py-2 rounded-lg text-gray-400 hover:bg-gray-800/50">📚 2nd Brain</button>
        </div>
      </div>
      <div class="flex items-center gap-3">
        <span id="updated" class="text-sm text-gray-500"></span>
        <button onclick="location.reload()" class="px-3 py-1.5 text-gray-400 hover:text-white">🔄</button>
        <button class="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 rounded-lg">🔔 Ping Jay</button>
      </div>
    </div>
  </div>
  <div class="max-w-7xl mx-auto px-6 py-4">
    <input type="text" placeholder="Search projects, tasks..." class="w-full px-4 py-3 bg-gray-900/50 border border-gray-800 rounded-xl placeholder-gray-500 focus:outline-none focus:border-blue-500">
  </div>
  <div class="max-w-7xl mx-auto px-6 pb-8">
    <div id="projects"></div>
    <div id="queue" class="hidden"></div>
    <div id="memory" class="hidden"></div>
    <div id="brain" class="hidden"></div>
  </div>
  <div class="border-t border-gray-800 py-4 text-center text-gray-500 text-sm">Jay & Syd Command Center</div>
  <script>
    let data, memoryData, selectedDay = null;
    async function load() {
      data = await (await fetch('/api/projects')).json();
      render();
    }
    async function loadMemory() {
      memoryData = await (await fetch('/api/memory')).json();
      renderMemory();
    }
    function setTab(t) {
      document.querySelectorAll('.tab').forEach(b => { b.classList.remove('bg-gray-800'); b.classList.add('text-gray-400'); });
      document.getElementById('tab-'+t).classList.add('bg-gray-800');
      document.getElementById('tab-'+t).classList.remove('text-gray-400');
      ['projects','queue','memory','brain'].forEach(x => document.getElementById(x).classList.toggle('hidden', x!==t));
      if(t==='memory' && !memoryData) loadMemory();
      if(t==='queue' && !queueData) loadQueue();
      if(t==='brain') renderBrain();
    }
    let queueData;
    async function loadQueue() {
      queueData = await (await fetch('/api/queue')).json();
      renderQueue();
    }
    function renderQueue() {
      if(!queueData) return;
      let h = '<div class="space-y-6">';
      // Add task form
      h += '<div class="card rounded-xl p-5"><div class="flex items-center gap-2 mb-4"><span class="text-xl">➕</span><span class="font-semibold">Add Task for Jay</span></div>';
      h += '<div class="flex gap-3"><input id="new-task" placeholder="Task title..." class="flex-1 bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm">';
      h += '<select id="task-priority" class="bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm"><option value="high">High</option><option value="medium" selected>Medium</option><option value="low">Low</option></select>';
      h += '<button onclick="addTask()" class="px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded-lg text-sm font-medium">Add</button></div></div>';
      // Current queue
      h += '<div class="card rounded-xl p-5"><div class="flex items-center gap-2 mb-4"><span class="text-xl">🎯</span><span class="font-semibold">Work Queue</span><span class="text-sm text-gray-500 ml-auto">'+queueData.queue.length+' tasks</span></div>';
      h += '<div class="space-y-2">';
      queueData.queue.forEach(t => {
        const pc = {critical:'bg-red-600',high:'bg-orange-600',medium:'bg-yellow-600',low:'bg-gray-600'};
        const sc = {'in-progress':'text-blue-400',queued:'text-gray-400',done:'text-green-400'};
        h += '<div class="flex items-center gap-3 p-3 bg-gray-900 rounded-lg">';
        h += '<span class="px-2 py-0.5 rounded text-xs text-white '+(pc[t.priority]||'bg-gray-600')+'">'+t.priority+'</span>';
        h += '<span class="flex-1 '+(sc[t.status]||'')+'">'+t.title+'</span>';
        h += '<span class="text-xs text-gray-500">'+t.project+'</span>';
        h += '<span class="text-xs px-2 py-0.5 rounded bg-gray-800">'+(t.status||'queued')+'</span>';
        h += '</div>';
      });
      h += '</div></div>';
      // Blocked
      if(queueData.blocked?.length) {
        h += '<div class="card rounded-xl p-5 border-red-900/50"><div class="flex items-center gap-2 mb-4"><span class="text-xl">🚧</span><span class="font-semibold text-red-400">Blocked</span></div>';
        h += '<div class="space-y-2">';
        queueData.blocked.forEach(t => {
          h += '<div class="p-3 bg-red-900/20 rounded-lg"><div class="font-medium">'+t.title+'</div><div class="text-sm text-red-400">'+t.reason+'</div></div>';
        });
        h += '</div></div>';
      }
      // Ideas
      if(queueData.ideas?.length) {
        h += '<div class="card rounded-xl p-5"><div class="flex items-center gap-2 mb-4"><span class="text-xl">💡</span><span class="font-semibold">Ideas</span></div>';
        h += '<div class="grid grid-cols-2 gap-2">';
        queueData.ideas.forEach(i => {
          h += '<div class="p-3 bg-gray-900 rounded-lg"><div class="font-medium text-sm">'+i.title+'</div><div class="text-xs text-gray-500">'+(i.notes||'')+'</div></div>';
        });
        h += '</div></div>';
      }
      h += '</div>';
      document.getElementById('queue').innerHTML = h;
    }
    async function addTask() {
      const title = document.getElementById('new-task').value;
      const priority = document.getElementById('task-priority').value;
      if(!title.trim()) return;
      await fetch('/api/queue/task', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({title,priority}) });
      document.getElementById('new-task').value = '';
      loadQueue();
    }
    function renderBrain() {
      let h = '<div class="space-y-6">';
      h += '<div class="card rounded-xl p-5"><div class="flex items-center gap-2 mb-4"><span class="text-xl">🔍</span><span class="font-semibold">Search 2nd Brain</span></div>';
      h += '<div class="flex gap-3"><input id="brain-search" placeholder="Search knowledge base..." class="flex-1 bg-gray-900 border border-gray-700 rounded-lg px-3 py-2">';
      h += '<button onclick="searchBrain()" class="px-4 py-2 bg-purple-600 hover:bg-purple-500 rounded-lg">Search</button></div>';
      h += '<div id="brain-results" class="mt-4"></div></div>';
      h += '<div class="card rounded-xl p-5"><div class="flex items-center gap-2 mb-4"><span class="text-xl">📂</span><span class="font-semibold">Knowledge Base</span></div>';
      h += '<div class="grid grid-cols-3 gap-4">';
      h += '<div class="p-4 bg-gray-900 rounded-lg text-center"><div class="text-3xl mb-2">💡</div><div class="font-medium">Concepts</div><div class="text-xs text-gray-500">Business frameworks, principles</div></div>';
      h += '<div class="p-4 bg-gray-900 rounded-lg text-center"><div class="text-3xl mb-2">📊</div><div class="font-medium">Research</div><div class="text-xs text-gray-500">Market analysis, competitors</div></div>';
      h += '<div class="p-4 bg-gray-900 rounded-lg text-center"><div class="text-3xl mb-2">👤</div><div class="font-medium">People</div><div class="text-xs text-gray-500">Contacts, relationships</div></div>';
      h += '</div></div></div>';
      document.getElementById('brain').innerHTML = h;
    }
    async function searchBrain() {
      const q = document.getElementById('brain-search').value;
      if(!q.trim()) return;
      const res = await (await fetch('/api/brain/search?q='+encodeURIComponent(q))).json();
      let h = '';
      if(res.results.length === 0) {
        h = '<div class="text-gray-500 text-center py-4">No results found</div>';
      } else {
        res.results.forEach(r => {
          h += '<div class="p-3 bg-gray-900 rounded-lg mb-2"><div class="flex items-center gap-2 mb-1"><span class="text-xs px-2 py-0.5 rounded bg-purple-900/50 text-purple-400">'+r.type+'</span><span class="font-medium">'+r.title+'</span></div><div class="text-xs text-gray-400">'+escapeHtml(r.preview)+'...</div></div>';
        });
      }
      document.getElementById('brain-results').innerHTML = h;
    }
    async function selectDay(date) {
      selectedDay = date;
      const res = await fetch('/api/memory/'+date);
      const d = await res.json();
      document.getElementById('day-content').innerHTML = '<pre class="whitespace-pre-wrap text-sm text-gray-300 font-mono">'+escapeHtml(d.content)+'</pre>';
      document.querySelectorAll('.day-btn').forEach(b => b.classList.remove('border-pink-500','bg-pink-900/20'));
      document.getElementById('day-'+date)?.classList.add('border-pink-500','bg-pink-900/20');
    }
    function escapeHtml(s) { return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
    async function saveNote() {
      const note = document.getElementById('note-input').value;
      const cat = document.getElementById('note-category').value;
      if(!note.trim()) return;
      document.getElementById('save-btn').disabled = true;
      document.getElementById('save-btn').textContent = 'Saving...';
      await fetch('/api/memory/note', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({note,category:cat||undefined}) });
      document.getElementById('note-input').value = '';
      document.getElementById('save-btn').disabled = false;
      document.getElementById('save-btn').textContent = '💾 Save';
      document.getElementById('note-success').classList.remove('hidden');
      setTimeout(()=>document.getElementById('note-success').classList.add('hidden'), 3000);
      loadMemory();
    }
    function renderMemory() {
      if(!memoryData) return;
      let h = '<div class="grid grid-cols-1 lg:grid-cols-3 gap-6">';
      // Quick note input
      h += '<div class="lg:col-span-3 card rounded-xl p-5">';
      h += '<div class="flex items-center gap-2 mb-4"><span class="text-xl">✏️</span><span class="font-semibold">Quick Note for Jay</span></div>';
      h += '<textarea id="note-input" rows="3" placeholder="Type something for Jay to remember..." class="w-full bg-gray-900 border border-gray-700 rounded-lg p-3 text-sm mb-3 focus:outline-none focus:border-pink-500"></textarea>';
      h += '<div class="flex items-center gap-3">';
      h += '<select id="note-category" class="bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm"><option value="">No category</option><option value="business">Business</option><option value="personal">Personal</option><option value="idea">Idea</option><option value="todo">To-Do</option><option value="reminder">Reminder</option></select>';
      h += '<button id="save-btn" onclick="saveNote()" class="px-4 py-2 bg-pink-600 hover:bg-pink-500 rounded-lg text-sm font-medium">💾 Save</button>';
      h += '<span id="note-success" class="hidden text-green-400 text-sm">✅ Saved!</span>';
      h += '</div></div>';
      // Daily notes list
      h += '<div class="card rounded-xl p-5">';
      h += '<div class="flex items-center gap-2 mb-4"><span class="text-xl">📅</span><span class="font-semibold">Recent Days</span></div>';
      h += '<div class="space-y-2">';
      memoryData.dailyNotes.forEach(n => {
        h += '<button id="day-'+n.date+'" onclick="selectDay(\\''+n.date+'\\')\" class="day-btn w-full text-left p-3 rounded-lg border border-gray-700 hover:border-gray-600 transition-colors">';
        h += '<div class="font-medium text-sm mb-1">'+n.date+'</div>';
        h += '<div class="text-xs text-gray-400 line-clamp-2">'+escapeHtml(n.preview)+'</div>';
        h += '</button>';
      });
      h += '</div></div>';
      // Day viewer
      h += '<div class="lg:col-span-2 card rounded-xl p-5">';
      h += '<div class="flex items-center gap-2 mb-4"><span class="text-xl">📄</span><span class="font-semibold">Day Content</span></div>';
      h += '<div id="day-content" class="bg-gray-900 rounded-lg p-4 h-80 overflow-y-auto text-gray-400 text-sm">Select a day to view notes</div>';
      h += '</div>';
      h += '</div>';
      document.getElementById('memory').innerHTML = h;
    }
    function badge(s) {
      const c = {done:'bg-green-500/20 text-green-400',live:'bg-green-500/20 text-green-400','in-progress':'bg-blue-500/20 text-blue-400',active:'bg-blue-500/20 text-blue-400',blocked:'bg-red-500/20 text-red-400'};
      const l = {done:'✓ Complete',live:'✓ Live','in-progress':'● In Progress',active:'● In Progress',blocked:'⚠ Blocked'};
      return '<span class="px-3 py-1 rounded-full text-xs '+(c[s]||'bg-gray-500/20 text-gray-400')+'">'+(l[s]||s)+'</span>';
    }
    function pri(p) { return {high:'bg-red-600',medium:'bg-yellow-600',low:'bg-gray-600'}[p]||'bg-gray-600'; }
    function lastDone(p) { const d=p.goals.filter(g=>g.status==='done'); return d.length?d[d.length-1].name:'No completed tasks yet'; }
    function nextTask(p) { const t=p.goals.filter(g=>g.status!=='done'); return t.length?t[0].name:(p.nextUp?.[0]||'No upcoming tasks'); }
    function render() {
      document.getElementById('updated').textContent='Updated: '+new Date(data.lastUpdated).toLocaleString();
      let h='<div class="grid grid-cols-1 md:grid-cols-2 gap-6">';
      data.projects.forEach(p => {
        const done=p.goals.filter(g=>g.status==='done').length, total=p.goals.length;
        h+='<div class="card rounded-xl overflow-hidden"><div class="p-5">';
        h+='<div class="mb-3">'+badge(p.status)+'</div>';
        h+='<h3 class="text-xl font-semibold mb-2">'+p.emoji+' '+p.name+'</h3>';
        h+='<p class="text-gray-400 text-sm mb-4"><span class="text-gray-500">Vision:</span> '+p.description+'</p>';
        h+='<div class="flex flex-wrap gap-2">';
        h+='<span class="px-2 py-0.5 rounded text-xs text-white '+pri(p.priority)+'">'+p.priority+'</span>';
        if(p.eta) h+='<span class="px-2 py-0.5 rounded text-xs bg-gray-800 text-gray-300">ETA '+p.eta+'</span>';
        h+='<span class="px-2 py-0.5 rounded text-xs bg-gray-800 text-gray-300">'+done+'/'+total+' tasks</span>';
        h+='</div></div>';
        h+='<div class="border-t border-gray-800 bg-black/20 px-5 py-4 space-y-3">';
        h+='<div><div class="text-xs text-gray-500 uppercase mb-1">Last Completed</div><div class="text-sm text-gray-300">'+lastDone(p)+'</div></div>';
        h+='<div><div class="text-xs text-gray-500 uppercase mb-1">Next Task</div><div class="text-sm text-gray-300">'+nextTask(p)+'</div></div>';
        h+='</div></div>';
      });
      h+='</div>';
      if(data.ideas?.length) {
        h+='<h2 class="text-lg font-semibold mt-8 mb-4">💡 Ideas Backlog</h2><div class="grid grid-cols-1 md:grid-cols-3 gap-4">';
        data.ideas.forEach(i => {
          h+='<div class="card rounded-xl p-4"><div class="flex justify-between mb-2"><span class="font-medium text-sm">'+i.name+'</span><span class="px-2 py-0.5 rounded text-xs text-white '+pri(i.priority)+'">'+i.priority+'</span></div><p class="text-xs text-gray-400">'+i.notes+'</p></div>';
        });
        h+='</div>';
      }
      if(data.weeklyGoals?.goals?.length) {
        const wd=data.weeklyGoals.goals.filter(g=>g.done).length;
        h+='<h2 class="text-lg font-semibold mt-8 mb-4">📅 Weekly Goals <span class="text-sm text-gray-500 font-normal ml-2">'+data.weeklyGoals.week+' ('+wd+'/'+data.weeklyGoals.goals.length+')</span></h2>';
        h+='<div class="grid grid-cols-2 md:grid-cols-4 gap-3">';
        data.weeklyGoals.goals.forEach(g => {
          h+='<div class="p-3 rounded-lg border '+(g.done?'bg-green-900/20 border-green-800/50':'card')+'"><div class="flex items-center gap-2"><span>'+(g.done?'✅':'⬜')+'</span><span class="text-sm '+(g.done?'text-gray-400 line-through':'')+'">'+g.name+'</span></div></div>';
        });
        h+='</div>';
      }
      document.getElementById('projects').innerHTML=h;
    }
    load(); setInterval(load,30000);
  </script>
</body>
</html>`;
}

app.listen(PORT, () => {
  console.log('🚀 Mission Control running at http://localhost:' + PORT);
});
