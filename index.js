import express from "express";
import fs from "fs";
import cors from "cors";
import bodyParser from "body-parser";
import xlsx from "xlsx";
import fetch from "node-fetch";
import path from "path";
import { fileURLToPath } from "url";
import pkg from "whatsapp-web.js";
const { Client, LocalAuth } = pkg;
import qrcode from "qrcode-terminal";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = process.env.PORT || 3000;

// ✅ Handle all unexpected errors
process.on("uncaughtException", (err) => console.error("❌ Uncaught Exception:", err));
process.on("unhandledRejection", (err) => console.error("❌ Unhandled Rejection:", err));

// 🔑 YOUR GEMINI API KEY
const GEMINI_API_KEY = "AIzaSyCYwzzgTY6F5ShdJqZSbKCe2KlYO9pu8to";

// 👤 BUSINESS DETAILS
const BUSINESS_INFO = {
  ownerName: "Zeeshan",
  businessName: "Zeek Community",
  phone: "8104758776",
  services: "We help businesses get online in any field - from websites to digital marketing and complete online presence.",
  greeting: "Hello! 👋 Thank you for contacting Zeek Community!"
};

app.use(cors());
app.use(bodyParser.json());
app.use(express.static("public"));

let leads = [];
let qrCode = "";
let isWhatsAppReady = false;

// 🤖 Initialize WhatsApp Client (optimized for Railway)
const client = new Client({
  authStrategy: new LocalAuth({
    dataPath: ".wwebjs_auth",
  }),
  puppeteer: {
    headless: true,
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--disable-software-rasterizer",
      "--no-zygote",
      "--single-process",
    ],
  },
});

// ⚠️ Handle client events
client.on("auth_failure", (msg) => console.error("❌ Authentication failure:", msg));
client.on("disconnected", (reason) => console.log("⚠️ Client disconnected:", reason));

client.on("qr", (qr) => {
  qrCode = qr;
  console.log("📲 Scan this QR code to connect WhatsApp!");
});

client.on("ready", () => {
  console.log("✅ WhatsApp Bot is READY!");
  console.log(`📱 Business: ${BUSINESS_INFO.businessName}`);
  console.log(`👤 Owner: ${BUSINESS_INFO.ownerName}`);
  isWhatsAppReady = true;
});

// 📨 Handle incoming WhatsApp messages
client.on("message", async (message) => {
  console.log("\n📩 New Message Received!");
  console.log("From:", message.from);
  console.log("Message:", message.body);

  try {
    const contact = await message.getContact();
    const name = contact.pushname || contact.name || "Unknown";
    const number = message.from;
    const reply = await generateReply(message.body, name);

    const newLead = {
      id: leads.length + 1,
      name,
      number,
      message: message.body,
      reply,
      time: new Date().toLocaleString(),
      status: "new",
    };

    leads.push(newLead);
    saveLeadsToExcel();

    await message.reply(reply);
    console.log(`✅ Auto-reply sent to ${name}`);
  } catch (err) {
    console.error("❌ Message handling error:", err);
  }
});

// 🚀 Start WhatsApp Client
client.initialize();

// 💾 Save Leads to Excel
function saveLeadsToExcel() {
  try {
    const ws = xlsx.utils.json_to_sheet(leads);
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, ws, "Leads");
    xlsx.writeFile(wb, "leads.xlsx");
  } catch (error) {
    console.error("Excel save error:", error);
  }
}

// 🤖 Generate AI Reply (Gemini)
async function generateReply(message, customerName = "there") {
  try {
    const prompt = `You are ${BUSINESS_INFO.ownerName}, owner of ${BUSINESS_INFO.businessName}.

BUSINESS INFO:
- Company: ${BUSINESS_INFO.businessName}
- Services: ${BUSINESS_INFO.services}
- Contact: ${BUSINESS_INFO.phone}

INSTRUCTIONS:
1. Start with: "${BUSINESS_INFO.greeting}"
2. Address the customer as "${customerName}"
3. Answer their question professionally and warmly
4. Keep response under 100 words
5. End with: "Feel free to call me at ${BUSINESS_INFO.phone} - ${BUSINESS_INFO.ownerName}"

CUSTOMER MESSAGE: ${message}

Reply:`;

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
        }),
      }
    );

    const data = await response.json();
    const aiReply = data.candidates?.[0]?.content?.parts?.[0]?.text;

    if (aiReply) return aiReply;

    return `${BUSINESS_INFO.greeting}

Thank you for reaching out, ${customerName}!

I'm ${BUSINESS_INFO.ownerName} from ${BUSINESS_INFO.businessName}. ${BUSINESS_INFO.services}

Feel free to call me directly at ${BUSINESS_INFO.phone} - ${BUSINESS_INFO.ownerName}`;
  } catch (error) {
    console.error("Gemini API error:", error);
    return `${BUSINESS_INFO.greeting}

Hi ${customerName}, I’m ${BUSINESS_INFO.ownerName} from ${BUSINESS_INFO.businessName}. We specialize in helping businesses get online. ${BUSINESS_INFO.services}

You can call me at ${BUSINESS_INFO.phone}.`;
  }
}

// 🧾 API ROUTES
app.get("/api/qr", (req, res) => {
  res.json({ qr: qrCode, ready: isWhatsAppReady, business: BUSINESS_INFO });
});

app.post("/api/new-lead", async (req, res) => {
  const { name, number, message } = req.body;
  if (!number || !message) return res.status(400).json({ success: false, error: "Missing data" });

  const reply = await generateReply(message, name);
  const newLead = {
    id: leads.length + 1,
    name: name || "Unknown",
    number,
    message,
    reply,
    time: new Date().toLocaleString(),
    status: "new",
  };

  leads.push(newLead);
  saveLeadsToExcel();
  res.json({ success: true, reply, lead: newLead });
});

app.get("/api/leads", (req, res) => res.json(leads));

app.put("/api/leads/:id/status", (req, res) => {
  const id = parseInt(req.params.id);
  const { status } = req.body;
  const lead = leads.find((l) => l.id === id);
  if (lead) {
    lead.status = status;
    saveLeadsToExcel();
    return res.json({ success: true, lead });
  }
  res.status(404).json({ success: false });
});

app.get("/api/stats", (req, res) => {
  const total = leads.length;
  const contacted = leads.filter((l) => l.status === "contacted").length;
  const closed = leads.filter((l) => l.status === "closed").length;
  res.json({
    totalLeads: total,
    contacted,
    closed,
    active: total - (contacted + closed),
  });
});

app.get("/api/download", (req, res) => {
  try {
    saveLeadsToExcel();
    res.download("leads.xlsx");
  } catch {
    res.status(500).json({ error: "Download failed" });
  }
});

// 🌐 Serve Dashboard
app.get("/mobile", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});
app.get("/", (req, res) => res.redirect("/mobile"));

// 🧩 Create manifest.json + sw.js (for PWA)
const publicPath = path.join(__dirname, "public");
if (!fs.existsSync(publicPath)) fs.mkdirSync(publicPath);

fs.writeFileSync(
  path.join(publicPath, "manifest.json"),
  JSON.stringify(
    {
      name: `${BUSINESS_INFO.businessName} Dashboard`,
      short_name: "Leads",
      start_url: "/mobile",
      display: "standalone",
      background_color: "#ffffff",
      theme_color: "#2563eb",
      icons: [
        {
          src: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect fill='%232563eb' width='100' height='100'/%3E%3Ctext y='75' font-size='70' text-anchor='middle' x='50' fill='white'%3E📊%3C/text%3E%3C/svg%3E",
          sizes: "512x512",
          type: "image/svg+xml",
        },
      ],
    },
    null,
    2
  )
);

fs.writeFileSync(
  path.join(publicPath, "sw.js"),
  `self.addEventListener('install', e => e.waitUntil(caches.open('v1').then(c => c.addAll(['/mobile']))));
self.addEventListener('fetch', e => e.respondWith(caches.match(e.request).then(r => r || fetch(e.request))));`
);

// 🏥 Health Check Endpoint
app.get("/health", (req, res) => {
  res.json({
    status: "alive",
    whatsapp: isWhatsAppReady,
    business: BUSINESS_INFO.businessName,
    timestamp: new Date().toISOString(),
  });
});

// 🚀 Start Server (Railway Compatible)
app.listen(PORT, "0.0.0.0", () => {
  console.log("\n" + "=".repeat(50));
  console.log("🎉 ZEEK COMMUNITY BOT DEPLOYED SUCCESSFULLY 🎉");
  console.log("=".repeat(50));
  console.log(`👤 Owner: ${BUSINESS_INFO.ownerName}`);
  console.log(`📱 Business: ${BUSINESS_INFO.businessName}`);
  console.log(`☎️ Phone: ${BUSINESS_INFO.phone}`);
  console.log(`📊 Dashboard: /mobile`);
  console.log(`🏥 Health Check: /health`);
  console.log("=".repeat(50) + "\n");
});
