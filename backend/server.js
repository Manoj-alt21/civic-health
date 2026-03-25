const express = require('express');
const cors = require('cors');
const multer = require('multer');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

const app = express();
const port = 5000;

// Enable CORS and JSON parsing
app.use(cors());
app.use(express.json());

// Serve static files from the uploads directory
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir);
}
app.use('/uploads', express.static(uploadsDir));

// Configure multer for local file storage
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, 'uploads/');
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  }
});
const upload = multer({ storage: storage });

// Initialize SQLite database
const dbPath = path.join(__dirname, 'database.db');
const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('Error opening database', err.message);
  } else {
    console.log('Connected to the SQLite database.');
    
    // Create reports table
    db.run(`CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      type TEXT,
      lat REAL,
      lng REAL,
      status TEXT,
      reporter TEXT,
      desc TEXT,
      sla_mins INTEGER,
      risk TEXT,
      disease TEXT,
      address TEXT,
      photo TEXT,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // Add columns safely if they do not exist
    db.run(`ALTER TABLE reports ADD COLUMN rating INTEGER`, () => {});
    db.run(`ALTER TABLE reports ADD COLUMN flagged_fake INTEGER DEFAULT 0`, () => {});
    db.run(`ALTER TABLE reports ADD COLUMN transcript TEXT`, () => {});
  }
});

// API Routes

// GET all reports
app.get('/api/reports', (req, res) => {
  db.all('SELECT * FROM reports ORDER BY timestamp DESC', [], (err, rows) => {
    if (err) {
      console.error(err);
      res.status(500).json({ error: err.message });
      return;
    }
    // Map SQLite integers (0/1) back to JS booleans for flagged_fake
    const mapped = rows.map(r => ({
      ...r,
      flagged_fake: r.flagged_fake === 1
    }));
    res.json(mapped);
  });
});

// POST new report (with image upload)
app.post('/api/reports', upload.single('photo'), (req, res) => {
  const { id, type, lat, lng, status, reporter, desc, sla_mins, risk, address } = req.body;
  
  // Create photo URL or use default
  let photoUrl = 'https://picsum.photos/seed/edgeai/200/200';
  if (req.file) {
    photoUrl = `http://localhost:${port}/uploads/${req.file.filename}`;
  } else if (req.body.photo) {
    photoUrl = req.body.photo; // Allow passing URL directly for testing
  }

  const sql = `INSERT INTO reports (id, type, lat, lng, status, reporter, desc, sla_mins, risk, address, photo) 
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  
  const params = [
    id || "REQ-" + Date.now(), 
    type, 
    parseFloat(lat) || 0, 
    parseFloat(lng) || 0, 
    status || 'pending', 
    reporter, 
    desc, 
    parseInt(sla_mins) || 1440, 
    risk || 'Calculating...', 
    address, 
    photoUrl
  ];

  db.run(sql, params, function(err) {
    if (err) {
      console.error(err);
      res.status(500).json({ error: err.message });
      return;
    }
    res.status(201).json({ message: 'Report created successfully', id: params[0], photoUrl });
  });
});

// Update report status (for Worker app)
app.patch('/api/reports/:id/status', (req, res) => {
  const { status, transcript } = req.body;
  const { id } = req.params;

  if (transcript !== undefined) {
    db.run('UPDATE reports SET status = ?, transcript = ? where id = ?', [status, transcript, id], function(err) {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ message: 'Status and transcript updated' });
    });
  } else {
    db.run('UPDATE reports SET status = ? where id = ?', [status, id], function(err) {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ message: 'Status updated' });
    });
  }
});

// Update report rating
app.patch('/api/reports/:id/rating', (req, res) => {
  const { rating } = req.body;
  const { id } = req.params;

  db.run('UPDATE reports SET rating = ? where id = ?', [rating, id], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ message: 'Rating updated' });
  });
});

// Update report flag (Fake Resolution)
app.patch('/api/reports/:id/flag', (req, res) => {
  const { flagged_fake, status } = req.body;
  const { id } = req.params;

  db.run('UPDATE reports SET flagged_fake = ?, status = ? where id = ?', [flagged_fake ? 1 : 0, status, id], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ message: 'Flag updated' });
  });
});

// Seed data route (optional, for quick hackathon setup)
app.post('/api/reports/seed', (req, res) => {
  const defaultReports = req.body.reports;
  if (!defaultReports || !Array.isArray(defaultReports)) {
    return res.status(400).json({ error: "Invalid payload" });
  }

  // Clear existing
  db.run('DELETE FROM reports', (err) => {
    if (err) return res.status(500).json({ error: err.message });
    
    const stmt = db.prepare(`INSERT INTO reports (id, type, lat, lng, status, reporter, desc, sla_mins, risk, disease, address, photo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    
    defaultReports.forEach(r => {
      stmt.run(r.id, r.type, r.lat, r.lng, r.status, r.reporter, r.desc, r.sla_mins, r.risk, r.disease, r.address, r.photo || 'https://picsum.photos/seed/default/200/200');
    });
    
    stmt.finalize();
    res.json({ message: 'Seed data planted.' });
  });
});

app.listen(port, () => {
  console.log(`Backend API running at http://localhost:${port}`);
});
