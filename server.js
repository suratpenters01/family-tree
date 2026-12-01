// Hamara Parivar — chhota server jo site dikhata hai aur naam MongoDB me save karta hai.
const path = require("path");
const express = require("express");
const { MongoClient } = require("mongodb");

const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI;
const DB_NAME = process.env.DB_NAME || "family_tree";

// Sirf yahi IDs save ho sakti hain (page ke cards se match karti hain)
const ALLOWED_IDS = new Set([
  "baba",
  "beta1", "beta2", "beti1", "beti2",
  "pota1", "pota2", "pota3", "pota4", "pota5", "pota6", "pota7",
]);
const MAX_NAME_LEN = 60;

// ---------- Storage: MongoDB, ya MONGODB_URI na ho to memory ----------
let store;

async function connectStore() {
  if (!MONGODB_URI) {
    console.warn("MONGODB_URI set nahi hai — naam sirf memory me rahenge (restart pe mit jayenge).");
    const mem = new Map();
    store = {
      kind: "memory",
      all: async () => Object.fromEntries(mem),
      set: async (id, name) => { mem.set(id, name); },
      clear: async () => { mem.clear(); },
    };
    return;
  }
  const client = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  await client.connect();
  const col = client.db(DB_NAME).collection("names");
  console.log(`MongoDB se jud gaye (db: ${DB_NAME}).`);
  store = {
    kind: "mongodb",
    all: async () => {
      const docs = await col.find({}, { projection: { name: 1 } }).toArray();
      return Object.fromEntries(docs.map(d => [d._id, d.name]));
    },
    set: async (id, name) => {
      await col.updateOne({ _id: id }, { $set: { name, updatedAt: new Date() } }, { upsert: true });
    },
    clear: async () => { await col.deleteMany({}); },
  };
}

// ---------- App ----------
const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "2kb" }));

app.get("/healthz", (req, res) => res.json({ ok: true }));

app.get("/api/status", (req, res) => res.json({ storage: store.kind }));

app.get("/api/names", async (req, res, next) => {
  try { res.json({ names: await store.all() }); } catch (e) { next(e); }
});

app.put("/api/names/:id", async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!ALLOWED_IDS.has(id)) return res.status(404).json({ error: "Ye sadasya nahi mila" });
    const name = typeof req.body?.name === "string" ? req.body.name.replace(/\s+/g, " ").trim() : "";
    if (!name) return res.status(400).json({ error: "Naam khaali nahi ho sakta" });
    if (name.length > MAX_NAME_LEN) return res.status(400).json({ error: `Naam ${MAX_NAME_LEN} akshar se chhota rakho` });
    await store.set(id, name);
    res.json({ id, name });
  } catch (e) { next(e); }
});

app.delete("/api/names", async (req, res, next) => {
  try { await store.clear(); res.json({ ok: true }); } catch (e) { next(e); }
});

app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"] }));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "Server me gadbad hui" });
});

connectStore()
  .then(() => app.listen(PORT, () => console.log(`Server chal raha hai: http://localhost:${PORT} (storage: ${store.kind})`)))
  .catch(err => { console.error("MongoDB se nahi jud paye:", err.message); process.exit(1); });
