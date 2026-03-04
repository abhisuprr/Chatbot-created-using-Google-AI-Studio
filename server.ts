import express from "express";
import { createServer as createViteServer } from "vite";
import session from "express-session";
import SQLiteStoreFactory from "connect-sqlite3";
import Database from "better-sqlite3";
import bcrypt from "bcryptjs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SQLiteStore = SQLiteStoreFactory(session);
const db = new Database("database.sqlite");

// Initialize Database
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL,
    role TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (conversation_id) REFERENCES conversations(id)
  );
`);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // Session Configuration
  app.use(
    session({
      store: new SQLiteStore({ db: "sessions.sqlite", dir: "." }) as any,
      secret: "nova-secret-key",
      resave: false,
      saveUninitialized: false,
      cookie: {
        secure: true,
        sameSite: "none",
        httpOnly: true,
        maxAge: 1000 * 60 * 60 * 24 * 7, // 1 week
      },
    })
  );

  // Auth Middleware
  const isAuthenticated = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if ((req.session as any).userId) {
      next();
    } else {
      res.status(401).json({ error: "Unauthorized" });
    }
  };

  // Auth Routes
  app.post("/api/auth/signup", async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: "Email and password required" });

    try {
      const hashedPassword = await bcrypt.hash(password, 10);
      const stmt = db.prepare("INSERT INTO users (email, password_hash) VALUES (?, ?)");
      const result = stmt.run(email, hashedPassword);
      (req.session as any).userId = result.lastInsertRowid;
      res.json({ success: true, user: { id: result.lastInsertRowid, email } });
    } catch (error: any) {
      if (error.code === "SQLITE_CONSTRAINT") {
        res.status(400).json({ error: "Email already exists" });
      } else {
        res.status(500).json({ error: "Server error" });
      }
    }
  });

  app.post("/api/auth/login", async (req, res) => {
    const { email, password } = req.body;
    const user: any = db.prepare("SELECT * FROM users WHERE email = ?").get(email);

    if (user && (await bcrypt.compare(password, user.password_hash))) {
      (req.session as any).userId = user.id;
      res.json({ success: true, user: { id: user.id, email: user.email } });
    } else {
      res.status(401).json({ error: "Invalid credentials" });
    }
  });

  app.post("/api/auth/logout", (req, res) => {
    req.session.destroy(() => {
      res.json({ success: true });
    });
  });

  app.get("/api/auth/me", (req, res) => {
    const userId = (req.session as any).userId;
    if (userId) {
      const user: any = db.prepare("SELECT id, email FROM users WHERE id = ?").get(userId);
      res.json({ user });
    } else {
      res.json({ user: null });
    }
  });

  app.post("/api/auth/change-password", isAuthenticated, async (req, res) => {
    const userId = (req.session as any).userId;
    const { newPassword } = req.body;
    if (!newPassword) return res.status(400).json({ error: "New password required" });

    try {
      const hashedPassword = await bcrypt.hash(newPassword, 10);
      db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashedPassword, userId);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Server error" });
    }
  });

  // Conversation Routes
  app.get("/api/conversations", isAuthenticated, (req, res) => {
    const userId = (req.session as any).userId;
    const conversations = db.prepare("SELECT * FROM conversations WHERE user_id = ? ORDER BY created_at DESC").all(userId);
    res.json({ conversations });
  });

  app.get("/api/conversations/:id", isAuthenticated, (req, res) => {
    const userId = (req.session as any).userId;
    const conversation: any = db.prepare("SELECT * FROM conversations WHERE id = ? AND user_id = ?").get(req.params.id, userId);
    
    if (!conversation) return res.status(404).json({ error: "Not found" });

    const messages = db.prepare("SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC").all(req.params.id);
    res.json({ conversation, messages });
  });

  app.post("/api/conversations", isAuthenticated, (req, res) => {
    const userId = (req.session as any).userId;
    const { id, title } = req.body;
    db.prepare("INSERT INTO conversations (id, user_id, title) VALUES (?, ?, ?)").run(id, userId, title);
    res.json({ success: true });
  });

  app.post("/api/conversations/:id/messages", isAuthenticated, (req, res) => {
    const userId = (req.session as any).userId;
    const conversation: any = db.prepare("SELECT * FROM conversations WHERE id = ? AND user_id = ?").get(req.params.id, userId);
    
    if (!conversation) return res.status(404).json({ error: "Not found" });

    const { id, role, text } = req.body;
    db.prepare("INSERT INTO messages (id, conversation_id, role, text) VALUES (?, ?, ?, ?)").run(id, req.params.id, role, text);
    res.json({ success: true });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
