// 幫 files/*.html 與 links.txt 的每個項目截圖，輸出 thumbs/index.json
import fs from "node:fs";
import crypto from "node:crypto";
import { chromium } from "playwright";

const BASE = "http://127.0.0.1:8000/";
const SKIP_HOSTS = ["claude.ai"];            // 會擋自動截圖的網站，改用手動圖
const hash = s => crypto.createHash("sha1").update(s).digest("hex").slice(0, 12);
const items = [];
const SHOW = /\.(html?|txt|pdf|png|jpe?g|zip)$/i;   // 頁面會列出的檔案類型

if (fs.existsSync("files")) {
  for (const name of fs.readdirSync("files").filter(n => SHOW.test(n))) {
    if (!/\.html?$/i.test(name)) {            // 非 HTML 不截圖；圖片直接當縮圖
      const url = "files/" + encodeURIComponent(name);
      items.push({ url, title: name, file: true, image: /\.(png|jpe?g)$/i.test(name) });
      continue;
    }
    const url = "files/" + encodeURIComponent(name);
    items.push({ url, title: name.replace(/\.html?$/i, ""), open: BASE + url,
                 key: hash(url + fs.readFileSync("files/" + name, "utf8")) });
  }
}
if (fs.existsSync("links.txt")) {
  for (const line of fs.readFileSync("links.txt", "utf8").split("\n")) {
    const m = line.match(/^(.*?)(https?:\/\/\S+)/);
    if (!m) continue;
    const host = m[2].split("/")[2];
    items.push({ url: m[2], title: m[1].trim() || host, open: m[2], host, key: hash(m[2]) });
  }
}

fs.mkdirSync("thumbs/manual", { recursive: true });
// 報告清單：頁面直接讀這個檔，不必呼叫 GitHub API
const reports = fs.existsSync("files") ? fs.readdirSync("files").filter(n => SHOW.test(n)).sort().reverse() : [];
fs.writeFileSync("thumbs/files.json", JSON.stringify(reports, null, 2));
const manual = fs.readdirSync("thumbs/manual");
const map = {};
const browser = await chromium.launch({
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
});

for (const it of items) {
  const own = manual.find(f => f.replace(/\.(png|jpe?g|webp)$/i, "") === it.title && f !== it.title);
  if (own) { map[it.url] = "thumbs/manual/" + encodeURIComponent(own); continue; }
  if (it.file) { if (it.image) map[it.url] = it.url; continue; }
  if (SKIP_HOSTS.includes(it.host)) continue;
  const out = `thumbs/${it.key}.jpg`;
  if (!fs.existsSync(out)) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 0.5 });
    try {
      const res = await page.goto(it.open, { waitUntil: "load", timeout: 45000 });
      await page.waitForTimeout(6000);
      const title = await page.title();
      if ((res && res.status() >= 400) || /just a moment|access denied|attention required/i.test(title))
        throw new Error("被網站擋下：" + title);
      await page.screenshot({ path: out, type: "jpeg", quality: 80, timeout: 60000 });
      console.log("OK  ", it.title);
    } catch (e) {
      console.log("略過", it.title, e.message.split("\n")[0]);
    }
    await page.close();
  }
  if (fs.existsSync(out)) map[it.url] = out;
}
await browser.close();

const used = new Set(Object.values(map));
for (const f of fs.readdirSync("thumbs"))
  if (f.endsWith(".jpg") && !used.has("thumbs/" + f)) fs.unlinkSync("thumbs/" + f);
fs.writeFileSync("thumbs/index.json", JSON.stringify(map, null, 2));
