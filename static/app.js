"use strict";
const $ = (s) => document.querySelector(s);
const paths = {
  book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  sound: "M3 9h4l5-5v16l-5-5H3z M16 8q4 4 0 8 M19 5q7 7 0 14",
  mute: "M3 9h4l5-5v16l-5-5H3z M16 9l6 6m0-6-6 6",
  arrow: "M4 12h16m-7-7 7 7-7 7",
  plus: "M5 12h14M12 5v14",
  enter: "M3 12h12m-5-5 5 5-5 5 M14 3h6v18h-6",
  exit: "M10 3H4v18h6M9 12h12m-5-5 5 5-5 5",
  user: "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 6 0 0 1 16 0",
  hash: "M10 3 6 21M18 3l-4 18M4 9h17M3 15h17",
  wifi: "M2 8q10-9 20 0M5 12q7-6 14 0M8.5 16q3.5-3 7 0M12 19v.5",
  close: "M5 5l14 14M19 5 5 19",
  shuffle: "M3 6h2q3 0 7 6t7 6h2l-3-3m3 3-3 3M3 18q4 0 6-3m6-6q2-3 6-3l-3-3m3 3-3 3",
  rotate: "M3 11a9 9 0 1 1 3 8M3 4v7h7",
  copy: "M9 9h11v12H9zM15 5V3H4v13h1",
  check: "M3 12l6 6L21 5",
  aim: "M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0M12 1v6m0 10v6M1 12h6m10 0h6",
};
const icon = (name) =>
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
document.querySelectorAll("[data-icon]").forEach((el) => (el.outerHTML = icon(el.dataset.icon)));
const letters = "АБВГДЕЖЗИКЛМ";
const results = { miss: "Мимо", hit: "Попадание", sunk: "Потоплен" };
const coords = (c, n) => letters[c % n] + (1 + Math.floor(c / n));
const safe = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

let audio,
  sound = localStorage.sound !== "off";
function tone(kind) {
  if (!audio || !sound) return;
  const oscillator = audio.createOscillator(),
    gain = audio.createGain(),
    t = audio.currentTime;
  const [start, end, duration] = {
    miss: [460, 130, 0.23],
    hit: [170, 38, 0.3],
    sunk: [200, 22, 0.65],
    click: [760, 600, 0.08],
  }[kind];
  oscillator.type = kind === "sunk" ? "triangle" : "sine";
  oscillator.frequency.setValueAtTime(start, t);
  oscillator.frequency.exponentialRampToValueAtTime(end, t + duration);
  gain.gain.setValueAtTime(0.13, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(t);
  oscillator.stop(t + duration);
}
document.addEventListener(
  "click",
  () => {
    if (window.AudioContext && !audio) audio = new AudioContext();
    if (audio?.state === "suspended") audio.resume();
  },
  true,
);
function audioButton() {
  $("#audio").innerHTML = icon(sound ? "sound" : "mute");
  $("#audio").ariaLabel = $("#audio").title = sound ? "Выключить звук" : "Включить звук";
}
audioButton();
$("#audio").onclick = () => {
  sound = !sound;
  localStorage.sound = sound ? "on" : "off";
  audioButton();
  tone("click");
};
$("#help").onclick = () => $("#rules").showModal();
$("#exit").onclick = () => $("#confirm").showModal();
$(".close").onclick = () => $("#rules").close();
$("#confirm .close").onclick = () => $("#confirm").close();
$("#leave").onclick = () => {
  $("#confirm").close();
  if (ws.readyState === 1) send("leave");
  else reset();
};
let timer;
function notify(message) {
  clearTimeout(timer);
  $("#toast").textContent = message;
  $("#toast").hidden = false;
  timer = setTimeout(() => ($("#toast").hidden = true), 3200);
}

let ws,
  fleets,
  state,
  invite,
  selected = -1,
  size = 10;
const incoming = new URLSearchParams(location.search).get("room")?.toUpperCase();
let joining = Boolean(incoming);
$("#code").value = incoming || "";
$("#name").value = localStorage.captain || "";
if (incoming && incoming !== sessionStorage.code) sessionStorage.removeItem("token");

function mode(join) {
  joining = join;
  $("#create").setAttribute("aria-pressed", !join);
  $("#join").setAttribute("aria-pressed", join);
  $("#settings").hidden = join;
  $("#byCode").hidden = !join;
  $("#submit span").textContent = join ? "Войти в комнату" : "Создать комнату";
}
$("#create").onclick = () => mode(false);
$("#join").onclick = () => mode(true);
mode(joining);

function gridIcon(k) {
  let lines = "";
  for (let i = 1; i < k; i++) lines += `M${(i * 24) / k} 0v24M0 ${(i * 24) / k}h24`;
  return `<svg class="mesh" aria-hidden="true" viewBox="-1 -1 26 26"><rect width="24" height="24" rx="2"/><path d="${lines}"/></svg>`;
}
function vessel(length) {
  const width = 24 + length * 15;
  const middle = width * 0.48;
  return `<svg class="vessel" viewBox="0 0 ${width} 26" width="${width}" aria-hidden="true">
    <path d="M1 17h${width * 0.67}l4-2h${width * 0.33 - 5}l-7 9H7Z"/>
    <path transform="translate(${middle} 0)" d="M-12 18v-6h5V7h4V4h4v5h4v4h5v5ZM-2 7V0h1v7M-5 2h7v1h-7M-11 13V8h2v5M11 17v-5h5v5M14 13l10-3v1l-10 3"/>
    ${length > 1 ? '<path d="M7 18v-5h6v5M1 11l9 2v1l-9-2"/>' : ""}
    ${length > 2 ? `<path d="M${width - 19} 16v-5h6v5m-4-5 11-3v1l-11 3"/>` : ""}
  </svg>`;
}
function choose(n) {
  size = n;
  $("#sizes").innerHTML = Object.keys(fleets)
    .map(
      (s, i) =>
        `<button type="button" data-size="${s}" aria-pressed="${n == s}">${gridIcon(i + 3)}${s}×${s}</button>`,
    )
    .join("");
  const total = fleets[n].length;
  $("#total").textContent = total + " кораблей";
  $("#fleet").innerHTML = [4, 3, 2, 1]
    .map(
      (k) =>
        `<div title="Палуб: ${k}">${vessel(k)}<span>×${fleets[n].filter((v) => v === k).length}</span></div>`,
    )
    .join("");
}
$("#sizes").onclick = (e) => {
  const btn = e.target.closest("button");
  if (btn) choose(Number(btn.dataset.size));
};
$("#lobby").onsubmit = (e) => {
  e.preventDefault();
  const name = $("#name").value.trim(),
    code = $("#code").value.trim().toUpperCase();
  localStorage.captain = name;
  if (joining && code.length !== 5) return notify("Введите 5 символов кода");
  $("#submit").disabled = true;
  send(joining ? "join" : "create", { size, name, code });
};

function reset() {
  state = invite = null;
  sessionStorage.removeItem("token");
  sessionStorage.removeItem("code");
  history.replaceState(null, "", "/");
  document.body.classList.remove("playing");
  $("#room").hidden = $("#exit").hidden = true;
  $("#home").hidden = false;
  $("#confirm").close();
  $("#code").value = "";
  selected = -1;
  mode(false);
}
function send(action, params = {}) {
  if (ws.readyState === 1) ws.send(JSON.stringify({ action, ...params }));
  else notify("Нет связи с сервером");
}
function connect() {
  ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws");
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type === "hello") {
      fleets = msg.fleets;
      choose(size);
      $("#offline").hidden = true;
      $("#network").classList.add("live");
      $("#network span").textContent = "Локальная сеть";
      $("#submit").disabled = false;
      const { code, token } = sessionStorage;
      if (token) send("resume", { code, token });
    } else if (msg.type === "error") {
      if (msg.reset) reset();
      $("#submit").disabled = false;
      notify(msg.text);
    } else if (msg.type === "session") {
      invite = msg;
      sessionStorage.code = msg.code;
      sessionStorage.token = msg.token;
      history.replaceState(null, "", "/");
    } else if (msg.type === "state") {
      const shot = state && msg.history.length > state.history.length && msg.history.at(-1);
      if (state?.phase !== msg.phase) {
        selected = -1;
        window.scrollTo(0, 0);
      }
      state = msg;
      render();
      if (shot) {
        tone(shot.result);
        if (shot.result !== "miss") explode(shot);
      }
    }
  };
  ws.onclose = (e) => {
    if ([4001, 4002, 4003].includes(e.code)) {
      reset();
      if (e.code === 4003) notify("Соперник покинул комнату");
      if (e.code === 4001) notify("Игра открыта в другой вкладке");
    }
    $("#submit").disabled = true;
    $("#network").classList.remove("live");
    $("#network span").textContent = "Нет связи";
    $("#offline").hidden = !state;
    setTimeout(connect, e.code >= 4000 ? 100 : 1200);
  };
}
connect();
window.addEventListener("pageshow", (e) => {
  if (e.persisted && ws.readyState === WebSocket.OPEN && sessionStorage.token) ws.close();
});

// Only animate a fresh server-confirmed hit, never a restored board or a local guess.
function explode({ who, cell, result }) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const board = $(who === state.me ? ".board.enemy" : ".board.own");
  const sunk = state.players[1 - who].board.sunk;
  const cells = result === "sunk" ? sunk.find((ship) => ship.includes(cell)) : [cell];
  const origin = cells.indexOf(cell);
  cells.forEach((pos, i) => {
    const blast = document.createElement("div");
    blast.className = "blast";
    blast.setAttribute("aria-hidden", "true");
    blast.style.animationDelay = Math.abs(i - origin) * 105 + "ms";
    for (let j = 0; j < 12; j++) {
      const particle = document.createElement("i");
      particle.className = j % 2 ? "spark" : "flame";
      particle.style.setProperty("--angle", 30 * j + Math.random() * 20 + "deg");
      particle.style.setProperty("--reach", 0.8 + Math.random() * 0.45);
      blast.append(particle);
    }
    blast.addEventListener("animationend", (event) => {
      if (event.animationName === "impact") blast.remove();
    });
    board.querySelector(`[data-cell="${pos}"]`).append(blast);
  });
}

// Render a slice of a top-down hull in each occupied cell, keeping each cell clickable.
function deck(ship, cell, n) {
  const k = ship.length,
    w = k * 40,
    x = ship.indexOf(cell) * 40;
  const angle = k > 1 && ship[1] - ship[0] === n ? "vertical" : "";
  const turret = (at, dir) => `<g transform="translate(${at},20) scale(${dir},1)">
    <circle r="7" fill="#55758b"/><circle r="5" fill="#acc6d3"/>
    <path d="M2 -2H13M2 2H13" stroke="#334f66" stroke-width="2"/></g>`;
  return `<svg aria-hidden="true" class="deck ${angle}" viewBox="${x} 0 40 40">
    <path fill="currentColor" d="M3 10Q7 7 15 7H${w - 22}Q${w - 9} 9 ${w - 2} 20Q${w - 9} 31 ${w - 22} 33H15Q7 33 3 30Z"/>
    <path d="M6 11H${w - 22}M6 29H${w - 22}" stroke="#46667f" opacity=".5"/>
    ${k > 1 ? turret(17, -1) + turret(w - 21, 1) : turret(18, 1)}
    ${
      k > 1
        ? `<g transform="translate(${w / 2} 20)">
      <rect x="-12" y="-8" width="22" height="16" rx="3" fill="#58778b"/>
      <rect x="-3" y="-10" width="9" height="20" rx="2" fill="#7796a9" stroke="#d0dfe2"/>
      <circle r="3" cx="-7" fill="#233f54"/>
      <path d="M2 -6V6" stroke="#29495e" stroke-width="3"/></g>`
        : ""
    }
    ${k === 4 ? turret(48, -1) + turret(w - 48, 1) : ""}
  </svg>`;
}

function board(data, type, active) {
  const n = state.size,
    last = state.history.at(-1);
  let cells = "<span></span>" + [...letters.slice(0, n)].map((l) => `<span>${l}</span>`).join("");
  for (let c = 0; c < n * n; c++) {
    if (c % n === 0) cells += `<span>${1 + c / n}</span>`;
    const idx = data.ships.findIndex((ship) => ship.includes(c));
    const sunk = data.sunk.some((ship) => ship.includes(c));
    const mark = data.hits.includes(c)
      ? "hit"
      : data.misses.includes(c)
        ? "miss"
        : data.excluded.includes(c)
          ? "water"
          : "";
    const label = sunk
      ? "потоплен"
      : { hit: "попадание", miss: "мимо", water: "вода" }[mark] || (idx >= 0 ? "корабль" : "");
    const isLast = last && last.cell === c && (last.who === state.me) === (type === "enemy");
    const classes = [
      mark,
      idx >= 0 ? "ship" : "",
      sunk ? "sunk" : "",
      isLast ? "latest" : "",
      type === "setup" && idx >= 0 && idx === selected ? "chosen" : "",
    ].join(" ");
    cells += `<button class="cell ${classes}" data-cell="${c}" aria-label="${coords(c, n)} ${label}"
      ${active && !mark ? "" : "disabled"}>${idx >= 0 && !mark ? deck(data.ships[idx], c, n) : ""}</button>`;
  }
  return `<div class="board ${type}" style="--n:${n}">${cells}</div>`;
}

function setup(me, other, online) {
  const status = !other
    ? "Ожидаем соперника"
    : !online
      ? "Связь прервана"
      : other.ready
        ? "Готов к бою"
        : "Расставляет флот";
  const ship = me.board.ships[selected];
  return `<section class="panel setupBoard">
    <div class="row"><h2>Расстановка</h2><span class="muted">${state.size}×${state.size}</span></div>
    ${board(me.board, "setup", !me.ready)}
    <div class="row controls">
      <button data-action="shuffle" ${me.ready ? "disabled" : ""}>${icon("shuffle")}Случайно</button>
      <button data-action="rotate" ${!ship || ship.length === 1 || me.ready ? "disabled" : ""}>${icon("rotate")}Повернуть</button>
    </div>
    <p>${
      me.ready
        ? "Флот готов. Ждём соперника."
        : ship
          ? "Нажмите на пустую клетку, чтобы переместить корабль."
          : "Выберите корабль, чтобы переместить или повернуть его."
    }</p>
  </section>
  <section class="panel prepare">
    <div class="row"><h2>Комната</h2><strong class="code">${state.code}</strong></div>
    ${
      !other
        ? `<div class="invitation">
      <img src="${invite.qr}" alt="QR-код для входа">
      <div><h3>Пригласите друга</h3><p>Отсканируйте QR-код на втором устройстве или отправьте ссылку.</p></div>
    </div>
    <div class="share"><input aria-label="Ссылка для входа" readonly id="link" value="${safe(invite.url).replaceAll('"', "&quot;")}">
      <button data-action="copy" aria-label="Скопировать ссылку">${icon("copy")}</button></div>`
        : ""
    }
    <div class="captain">${icon("user")}<div>${safe(me.name)} (вы)<small>${me.ready ? "Готов к бою" : "Расстановка"}</small></div>${me.ready ? icon("check") : ""}</div>
    <div class="captain">${icon("user")}<div>${other ? safe(other.name) : "Второй игрок"}<small>${status}</small></div>${online && other.ready ? icon("check") : ""}</div>
    <button data-action="ready" class="${me.ready ? "" : "primary"}">${me.ready ? "Отменить готовность" : icon("check") + "Готов к бою"}</button>
  </section>`;
}
function battle(me, other, online) {
  const over = state.phase === "over",
    mine = state.me === state.turn;
  const title = over
    ? mine
      ? "Победа!"
      : "Поражение"
    : !online
      ? "Соперник вне сети"
      : mine
        ? "Ваш ход"
        : "Ход соперника";
  const last = state.history.at(-1);
  const hint = last
    ? `${last.who === state.me ? "Вы" : safe(other.name)} · ${coords(last.cell, state.size)} · ${results[last.result]}`
    : mine
      ? "Выберите цель на поле соперника"
      : "Соперник выбирает цель";
  const panel = (p, enemy) => `<section class="panel ${enemy ? "target" : "defense"}">
    <div class="row"><h3>${enemy ? icon("aim") + safe(p.name) : "Ваш флот"}</h3>
      <small>В строю ${p.board.left} из ${fleets[state.size].length}</small></div>
    ${board(p.board, enemy ? "enemy" : "own", enemy && online && !over && mine)}
  </section>`;
  return `<div class="turn"><h2>${title}</h2><div>${hint}</div>
    ${over ? `<button class="primary" data-action="rematch" ${me.rematch ? "disabled" : ""}>${me.rematch ? "Ждём соперника" : other.rematch ? "Принять реванш" : "Реванш"}</button>` : ""}</div>
    ${panel(me, false)}${panel(other, true)}
    <div class="log"><span>Комната ${state.code}</span><span>Выстрелов: ${state.history.length}</span>
      <span class="legend"><b>×</b> Попадание &nbsp; • &nbsp;Мимо</span></div>`;
}
function render() {
  document.body.classList.add("playing");
  $("#home").hidden = true;
  $("#exit").hidden = $("#room").hidden = false;
  const me = state.players[state.me],
    other = state.players[1 - state.me];
  const online = state.online.includes(1 - state.me);
  $("#room").className = state.phase;
  $("#room").innerHTML = (state.phase === "setup" ? setup : battle)(me, other, online);
}
async function copyLink() {
  const link = $("#link");
  try {
    await navigator.clipboard.writeText(link.value);
  } catch {
    link.select();
    link.setSelectionRange(0, link.value.length);
    if (!document.execCommand("copy")) return notify("Скопируйте выделенную ссылку");
  }
  notify("Ссылка скопирована");
}
$("#room").onclick = (e) => {
  const btn = e.target.closest("button");
  if (!btn || btn.disabled) return;
  const { action } = btn.dataset;
  if (action === "copy") return copyLink();
  if (action === "rotate") return send(action, { index: selected });
  if (action) {
    selected = -1;
    return send(action);
  }
  const cell = Number(btn.dataset.cell);
  if (state.phase === "battle") return send("fire", { cell });
  const ships = state.players[state.me].board.ships;
  const i = ships.findIndex((s) => s.includes(cell));
  if (i >= 0) {
    if (i === selected && ships[i].length > 1) return send("rotate", { index: i });
    selected = i === selected ? -1 : i;
    render();
  } else if (selected >= 0) {
    send("move", { index: selected, cell });
  } else notify("Сначала выберите корабль");
};
