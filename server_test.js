// Автотесты сервера. Без зависимостей: node --test tests/server.test.js   (Node 18+).
// Запускают настоящий server.js на временной папке данных и проверяют входы, права, дроп-офф, маршруты, ключ TEUSTAT.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), http = require("node:http");

const PORT = 18000 + Math.floor(Math.random() * 1000), DIR = fs.mkdtempSync(path.join(os.tmpdir(), "evac-test-"));
let proc;
const jar = {};   // логин -> cookie
function call(method, url, body, who, extra) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const h = Object.assign({ "Content-Type": "application/json" }, extra || {}); if (who && jar[who]) h.Cookie = jar[who];
    const rq = http.request({ host: "127.0.0.1", port: PORT, path: url, method, headers: h }, rs => {
      const ch = []; rs.on("data", c => ch.push(c));
      rs.on("end", () => {
        const sc = rs.headers["set-cookie"]; if (sc && who) jar[who] = sc[0].split(";")[0];
        let j = null; const txt = Buffer.concat(ch).toString("utf8"); try { j = JSON.parse(txt); } catch (e) {}
        resolve({ status: rs.statusCode, json: j, text: txt, headers: rs.headers });
      });
    });
    rq.on("error", reject); if (data) rq.write(data); rq.end();
  });
}
const login = (name, dept, pw) => call("POST", "/api/login", { login: name, dept, password: pw }, name);

before(async () => {
  proc = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], { env: Object.assign({}, process.env, { PORT: String(PORT), DATA_DIR: DIR }), stdio: "ignore" });
  for (let i = 0; i < 50; i++) { try { const r = await call("GET", "/api/health"); if (r.status === 200) return; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  throw new Error("сервер не запустился");
});
after(() => { try { proc.kill(); } catch (e) {} fs.rmSync(DIR, { recursive: true, force: true }); });

test("health отвечает без входа", async () => {
  const r = await call("GET", "/api/health"); assert.equal(r.status, 200); assert.equal(r.json.ok, true);
});

test("первый запуск: создаётся администратор, повторно нельзя", async () => {
  const r = await call("POST", "/api/setup", { login: "boss", name: "Босс", password: "secret12" }, "boss");
  assert.equal(r.status, 200); assert.equal(r.json.me.dept, "admin");
  const r2 = await call("POST", "/api/setup", { login: "x", name: "X", password: "secret12" }); assert.equal(r2.status, 403);
});

test("создание сотрудников и вход с правильным департаментом", async () => {
  for (const [l, d] of [["petrov", "expl"], ["sidorov", "export"]]) {
    const r = await call("POST", "/api/users", { login: l, name: l, dept: d, password: "pass1234" }, "boss"); assert.equal(r.status, 200, JSON.stringify(r.json));
  }
  assert.equal((await login("petrov", "expl", "pass1234")).status, 200);
  assert.equal((await login("sidorov", "export", "pass1234")).status, 200);
  assert.equal((await call("POST", "/api/login", { login: "petrov", dept: "export", password: "pass1234" })).status, 401);   // чужой департамент
});

test("права: сотрудник не создаёт пользователей", async () => {
  const r = await call("POST", "/api/users", { login: "hack", name: "h", dept: "admin", password: "pass1234" }, "sidorov"); assert.ok([401, 403].includes(r.status));
});

test("дроп-офф: загружает эксплуатация, экспорт не может", async () => {
  const snap = { snaps: { "2026-12-01": [["Moscow", 40, 1750, ""], ["Kazan", 20, 800, "x"]] } };
  assert.equal((await call("PUT", "/api/drops", snap, "sidorov")).status, 403);
  assert.equal((await call("PUT", "/api/drops", snap, "petrov")).status, 200);
  const g = await call("GET", "/api/drops", undefined, "sidorov"); assert.equal(g.json.snaps["2026-12-01"].length, 2);
});

test("маршруты: таблица общая, доступ только admin/expl", async () => {
  const rows = [{ from: "Москва", to: "Китай", expSt40: -136000, drop40: 207500 }, { from: "Москва", to: "Хабаровск", vnrSt40: -80000, teusZ40: -30000 }];
  assert.equal((await call("PUT", "/api/routes", { rows }, "sidorov")).status, 403);
  assert.equal((await call("PUT", "/api/routes", { rows }, "petrov")).status, 200);
  const g = await call("GET", "/api/routes", undefined, "boss"); assert.equal(g.json.rows.length, 2); assert.equal(g.json.rows[1].teusZ40, -30000);
});

test("маршруты: срок действия ставки TEUSTAT сохраняется, история расчётов общая", async () => {
  await call("PUT", "/api/routes", { rows: [{ from: "Москва", to: "Китай", teus40: -100000, teusTo: "2026-12-25" }, { from: "Москва", to: "Х", teusTo: "мусор" }] }, "petrov");
  const g = await call("GET", "/api/routes", undefined, "boss"); assert.equal(g.json.rows[0].teusTo, "2026-12-25"); assert.equal(g.json.rows[1].teusTo, null);
  assert.equal((await call("POST", "/api/routes/history", { size: 40, items: [{ source: "Москва", route: ["Москва", "Китай"], total: 92500, n: 8 }] }, "petrov")).status, 200);
  assert.equal((await call("POST", "/api/routes/history", { size: 40, items: [{ source: "Москва", route: ["Москва", "Китай"], total: 1, n: 1 }] }, "sidorov")).status, 403);
  const h = await call("GET", "/api/routes/history", undefined, "boss"); assert.equal(h.json.items.length, 1); assert.equal(h.json.items[0].total, 92500); assert.equal(h.json.items[0].by, "petrov");
});

test("ключ TEUSTAT: сохраняет только админ и наружу не отдаётся", async () => {
  assert.equal((await call("PUT", "/api/routes/key", { key: "tsk_testkey_1234567" }, "petrov")).status, 403);
  assert.equal((await call("PUT", "/api/routes/key", { key: "tsk_testkey_1234567" }, "boss")).status, 200);
  const g = await call("GET", "/api/routes", undefined, "petrov"); assert.equal(g.json.hasKey, true);
  assert.ok(!JSON.stringify(g.json).includes("testkey"));
  assert.ok(!fs.existsSync(path.join(DIR, "teustat.key")) || (fs.statSync(path.join(DIR, "teustat.key")).mode & 0o077) === 0, "файл ключа не должен быть доступен другим");
  assert.equal((await call("DELETE", "/api/routes/key", undefined, "boss")).status, 200);
});

test("TEUSTAT без ключа: понятная ошибка", async () => {
  const r = await call("POST", "/api/routes/teustat", { page: 1, type: "rail" }, "petrov"); assert.equal(r.status, 400);
});

test("защита входа: после серии неверных паролей логин блокируется", async () => {
  let last = 0; for (let i = 0; i < 9; i++) last = (await call("POST", "/api/login", { login: "sidorov", dept: "export", password: "bad" + i }, undefined, { "X-Forwarded-For": "10.1.1." + i })).status;
  assert.equal(last, 429);
  assert.equal((await call("POST", "/api/login", { login: "sidorov", dept: "export", password: "pass1234" })).status, 429);   // даже верный пароль, пока блокировка
});

test("заголовки безопасности", async () => {
  const r = await call("GET", "/api/health", undefined, undefined, { "X-Forwarded-Proto": "https" });
  assert.equal(r.headers["x-frame-options"], "SAMEORIGIN"); assert.ok(r.headers["strict-transport-security"]);
});
