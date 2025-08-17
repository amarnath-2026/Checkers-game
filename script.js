/* ======================================================================
  Nova Checkers — Single JS for all pages
  - Local auth with localStorage
  - Simple router via data-page attribute on <html>
  - Checkers engine with basic rules, captures, multi-jump, kings
  - Responsive UI with highlights and animations
====================================================================== */

// ---------------- Utilities ----------------
const $ = (sel, ctx=document) => ctx.querySelector(sel);
const $$ = (sel, ctx=document) => Array.from(ctx.querySelectorAll(sel));
const store = {
  get(key, fallback){ try{ return JSON.parse(localStorage.getItem(key)) ?? fallback } catch{ return fallback } },
  set(key, val){ localStorage.setItem(key, JSON.stringify(val)) },
  del(key){ localStorage.removeItem(key) }
};

const USERS_KEY = "nc_users";
const SESSION_KEY = "nc_session";
const MOVES_KEY = "nc_moves"; // optional per-session

// Year footer
(() => { const y = $("#year"); if(y) y.textContent = new Date().getFullYear() })();

// Dynamic nav state
function setNavAuthState(){
  const isAuthed = !!store.get(SESSION_KEY, null);
  const logoutBtn = $("#logoutBtn");
  const navLogin = $("#navLogin");
  if(logoutBtn) logoutBtn.style.display = isAuthed ? "inline-flex" : "none";
  if(navLogin) navLogin.style.display = isAuthed ? "none" : "inline";
}
setNavAuthState();
document.addEventListener("click", (e)=>{
  if(e.target && e.target.id === "logoutBtn"){
    e.preventDefault();
    store.del(SESSION_KEY);
    setNavAuthState();
    window.location.href = "index.html";
  }
});

// ---------------- Page Router ----------------
const page = document.documentElement.dataset.page;

// Decorative board on Home
if(page === "home"){
  const heroGrid = $(".hero-grid");
  if(heroGrid){
    for(let i=0;i<64;i++){
      const s = document.createElement("div");
      s.className = "hero-square";
      heroGrid.appendChild(s);
    }
    // sprinkle pieces
    const add = (idx, cls) => {
      const piece = document.createElement("div");
      piece.className = `hero-piece ${cls}`;
      heroGrid.children[idx]?.appendChild(piece);
    };
    [9,12,17,20].forEach(i=>add(i,"red"));
    [43,46,49,52].forEach(i=>add(i,"black"));
  }
}

// ------------- Auth: Register/Login -------------
function ensureUsersArray(){
  const arr = store.get(USERS_KEY, null);
  if(Array.isArray(arr)) return arr;
  store.set(USERS_KEY, []);
  return [];
}
function usernameTaken(u){
  return ensureUsersArray().some(x => x.username.toLowerCase() === u.toLowerCase());
}
function createUser(u,p){
  const users = ensureUsersArray();
  users.push({ username:u, password:p });
  store.set(USERS_KEY, users);
}
function login(u,p){
  const users = ensureUsersArray();
  const ok = users.find(x => x.username === u && x.password === p);
  if(ok){
    store.set(SESSION_KEY, { username:u, at: Date.now() });
    return true;
  }
  return false;
}
function requireAuthOrRedirect(){
  if(!store.get(SESSION_KEY, null)){
    window.location.href = "login.html";
  }
}

if(page === "login"){
  const form = $("#loginForm");
  const err = $("#loginError");
  form?.addEventListener("submit", (e)=>{
    e.preventDefault();
    err.textContent = "";
    const fd = new FormData(form);
    const username = String(fd.get("username")||"").trim();
    const password = String(fd.get("password")||"");
    if(username.length < 3){ err.textContent = "Username must be at least 3 characters."; return; }
    if(password.length < 6){ err.textContent = "Password must be at least 6 characters."; return; }
    if(login(username, password)){
      window.location.href = "game.html";
    }else{
      err.textContent = "Invalid username or password.";
    }
  });
}

if(page === "register"){
  const form = $("#registerForm");
  const err = $("#registerError");
  const ok = $("#registerSuccess");
  form?.addEventListener("submit", (e)=>{
    e.preventDefault();
    err.textContent = ""; ok.textContent = "";
    const fd = new FormData(form);
    const username = String(fd.get("username")||"").trim();
    const password = String(fd.get("password")||"");
    const confirm  = String(fd.get("confirm")||"");
    if(username.length < 3){ err.textContent = "Username must be at least 3 characters."; return; }
    if(!/^[a-zA-Z0-9_]+$/.test(username)){ err.textContent = "Username can only contain letters, numbers, and underscores."; return; }
    if(usernameTaken(username)){ err.textContent = "Username already taken."; return; }
    if(password.length < 6){ err.textContent = "Password must be at least 6 characters."; return; }
    if(password !== confirm){ err.textContent = "Passwords do not match."; return; }
    createUser(username, password);
    ok.textContent = "Account created! Redirecting to login…";
    setTimeout(()=> window.location.href = "login.html", 700);
  });
}

// ---------------- Checkers Engine ----------------
if(page === "game"){
  requireAuthOrRedirect();
  setNavAuthState();

  // DOM
  const grid = $("#grid");
  const boardEl = $("#board");
  const turnLabel = $("#turnLabel");
  const movesLog = $("#movesLog");
  const status = $("#status");
  const restartBtn = $("#restartBtn");
  const forfeitBtn = $("#forfeitBtn");

  // State
  const N = 8;
  let board = []; // 8x8; values: 'r','b','R','B', null
  let turn = 'r'; // 'r' or 'b'
  let selected = null; // {r,c}
  let mandatoryCaptureSquares = []; // squares that must capture
  let chainCapture = null; // if a piece is mid multi-capture, store its position
  let moveCount = 0;

  function initBoard(){
    board = Array.from({length:N}, ()=> Array(N).fill(null));
    for(let r=0;r<3;r++){
      for(let c=0;c<N;c++){
        if((r+c)%2===1) board[r][c] = 'b'; // top: black moves down
      }
    }
    for(let r=N-3;r<N;r++){
      for(let c=0;c<N;c++){
        if((r+c)%2===1) board[r][c] = 'r'; // bottom: red moves up
      }
    }
    turn = 'r';
    selected = null;
    mandatoryCaptureSquares = computeMandatoryCaptures(turn);
    chainCapture = null;
    moveCount = 0;
    status.textContent = "Game started. Red moves first.";
    render();
    updateTurnLabel();
    movesLog.innerHTML = "";
  }

  function updateTurnLabel(){
    turnLabel.textContent = turn === 'r' ? "Red" : "Black";
  }

  // Helpers
  const inBounds = (r,c) => r>=0 && r<N && c>=0 && c<N;
  const isDark = (r,c) => (r+c)%2===1;
  const isKing = (p) => p==='R' || p==='B';
  const colorOf = (p) => p ? (p.toLowerCase()) : null;

  function dirsFor(p){
    if(isKing(p)) return [[-1,-1],[-1,1],[1,-1],[1,1]];
    return p==='r' ? [[-1,-1],[-1,1]] : [[1,-1],[1,1]];
  }

  function movesForSquare(r,c){
    const p = board[r][c];
    if(!p) return { steps:[], jumps:[] };
    if(colorOf(p)!==turn) return { steps:[], jumps:[] };
    const dirs = dirsFor(p);
    const steps = [];
    const jumps = [];
    for(const [dr,dc] of dirs){
      const r1 = r+dr, c1 = c+dc;
      const r2 = r+2*dr, c2 = c+2*dc;
      if(inBounds(r1,c1) && !board[r1][c1]){
        // step
        steps.push([r1,c1]);
      }
      // jump
      if(inBounds(r2,c2) && !board[r2][c2] && board[r1]?.[c1] && colorOf(board[r1][c1])!==turn){
        jumps.push([r2,c2, r1,c1]);
      }
    }
    return { steps, jumps };
  }

  function computeMandatoryCaptures(color){
    const caps = [];
    for(let r=0;r<N;r++){
      for(let c=0;c<N;c++){
        const p = board[r][c];
        if(!p) continue;
        if(colorOf(p)!==color) continue;
        const {jumps} = movesForSquare(r,c);
        if(jumps.length) caps.push([r,c]);
      }
    }
    return caps;
  }

  function anyMoves(color){
    for(let r=0;r<N;r++){
      for(let c=0;c<N;c++){
        const p = board[r][c];
        if(!p || colorOf(p)!==color) continue;
        const {steps, jumps} = movesForSquare(r,c);
        if(steps.length || jumps.length) return true;
      }
    }
    return false;
  }

  function promoteIfNeeded(r,c){
    const p = board[r][c];
    if(!p) return;
    if(p==='r' && r===0) board[r][c]='R';
    if(p==='b' && r===N-1) board[r][c]='B';
  }

  // Rendering
  function render(){
    grid.innerHTML = "";
    // Build 64 squares
    for(let r=0;r<N;r++){
      for(let c=0;c<N;c++){
        const sq = document.createElement("div");
        sq.className = "square " + (isDark(r,c) ? "dark" : "light");
        sq.dataset.r = r; sq.dataset.c = c;
        grid.appendChild(sq);
      }
    }
    // Place pieces as absolute elements inside .board
    $$(".piece", boardEl).forEach(p=>p.remove());
    for(let r=0;r<N;r++){
      for(let c=0;c<N;c++){
        const p = board[r][c];
        if(!p) continue;
        const el = document.createElement("div");
        el.className = "piece " + (colorOf(p)==='r'?'red':'black') + (isKing(p)?' king':'');
        el.dataset.r = r; el.dataset.c = c;
        el.style.left = `calc(${c*12.5}% + 6px)`;
        el.style.top  = `calc(${r*12.5}% + 6px)`;
        if(isKing(p)){
          const crown = document.createElement("div");
          crown.className = "crown";
          crown.textContent = "♛";
          el.appendChild(crown);
        }
        boardEl.appendChild(el);
      }
    }
    // Highlights for selected
    if(selected){
      const {r,c} = selected;
      const S = movesForSquare(r,c);
      const legalTargets = (mandatoryCaptureSquares.length || chainCapture) ? S.jumps.map(j=>[j[0],j[1]]) : [...S.steps, ...S.jumps.map(j=>[j[0],j[1]])];
      for(const [tr,tc] of legalTargets){
        const cell = $(`.square[data-r="${tr}"][data-c="${tc}"]`);
        if(cell){
          const h = document.createElement("div");
          h.className = "highlight";
          cell.appendChild(h);
        }
      }
    }
  }

  // Selection & Moves
  boardEl.addEventListener("click", (e)=>{
    const sq = e.target.closest(".square");
    const pieceEl = e.target.closest(".piece");
    if(sq){
      const r = +sq.dataset.r, c = +sq.dataset.c;
      handleSquareClick(r,c);
    }else if(pieceEl){
      const r = +pieceEl.dataset.r, c = +pieceEl.dataset.c;
      handleSquareClick(r,c);
    }
  });

  function handleSquareClick(r,c){
    const p = board[r][c];
    // selecting a piece
    if(p && colorOf(p)===turn){
      // if mandatory capture exists, only allow selecting one that can capture (unless already chaining)
      if(chainCapture){
        if(chainCapture.r===r && chainCapture.c===c){
          selected = {r,c};
        }else{
          status.textContent = "You must continue the capture with the same piece.";
          return;
        }
      }else if(mandatoryCaptureSquares.length){
        if(mandatoryCaptureSquares.some(([rr,cc]) => rr===r && cc===c)){
          selected = {r,c};
        }else{
          status.textContent = "A capture is available — you must capture.";
          return;
        }
      }else{
        selected = {r,c};
      }
      render();
      return;
    }

    // moving to empty
    if(selected && !p && isDark(r,c)){
      const {r:sr, c:sc} = selected;
      const opts = movesForSquare(sr,sc);
      let isStep = opts.steps.some(([rr,cc])=> rr===r && cc===c);
      let isJump = opts.jumps.find(([rr,cc])=> rr===r && cc===c);
      // if capture mandatory, disable step
      if(chainCapture || mandatoryCaptureSquares.length) isStep = false;

      if(isStep || isJump){
        doMove(sr,sc,r,c, isJump ? [isJump[2], isJump[3]] : null);
      }else{
        // invalid target
        return;
      }
    }
  }

  function doMove(sr,sc,tr,tc,captureSquare){
    // Move piece
    const p = board[sr][sc];
    board[sr][sc] = null;
    board[tr][tc] = p;

    // capture?
    if(captureSquare){
      const [cr,cc] = captureSquare;
      board[cr][cc] = null;
    }

    promoteIfNeeded(tr,tc);
    render();
    logMove(sr,sc,tr,tc, captureSquare);

    // Chain capture check
    const {jumps} = movesForSquare(tr,tc);
    if(captureSquare && jumps.length){
      // must continue capturing with same piece
      chainCapture = { r:tr, c:tc };
      selected = { r:tr, c:tc };
      status.textContent = "Multi-capture available — continue with the same piece.";
      render();
      return;
    }

    // End of turn
    chainCapture = null;
    selected = null;
    turn = (turn==='r' ? 'b' : 'r');
    updateTurnLabel();
    mandatoryCaptureSquares = computeMandatoryCaptures(turn);

    // Win check
    const opp = turn; // after switching, check current player can move; if not, previous player wins
    if(!anyMoves(opp) || piecesCount(opp)===0){
      const winner = (opp==='r'?'Black':'Red');
      status.textContent = `Game over — ${winner} wins!`;
      alert(status.textContent);
    }else{
      status.textContent = mandatoryCaptureSquares.length ? "Capture available — you must capture." : "";
    }
  }

  function piecesCount(color){
    let n=0;
    for(let r=0;r<N;r++) for(let c=0;c<N;c++){
      const p = board[r][c];
      if(p && colorOf(p)===color) n++;
    }
    return n;
  }

  function logMove(sr,sc,tr,tc,captureSquare){
    moveCount++;
    const li = document.createElement("li");
    const cols = ['a','b','c','d','e','f','g','h'];
    const toCoord = (r,c)=> `${cols[c]}${N-r}`;
    const cap = captureSquare ? "x" : "-";
    li.textContent = `${moveCount}. ${toCoord(sr,sc)} ${cap} ${toCoord(tr,tc)}`;
    movesLog.appendChild(li);
    movesLog.scrollTop = movesLog.scrollHeight;
  }

  restartBtn?.addEventListener("click", initBoard);
  forfeitBtn?.addEventListener("click", ()=>{
    const winner = (turn==='r'?'Black':'Red');
    status.textContent = `Forfeit — ${winner} wins!`;
    alert(status.textContent);
    initBoard();
  });

  window.addEventListener("resize", render);
  initBoard();
}

// End of main script
