import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Star, Share2, Palette, Settings, Check, Pause, Play, Eraser, Pencil, Lightbulb, X, Lock, Home, Zap, Trophy, Flame, CalendarDays, Swords, Users, Medal, ChartNoAxesCombined, UserPlus, CircleUserRound, Coins, Award } from 'lucide-react';

const LEVELS = [
  { id: 'Beginner', label: 'Начинающий', clues: 45, emoji: '😊', unlock: 0 },
  { id: 'Easy', label: 'Лёгкий', clues: 40, emoji: '🙂', unlock: 0 },
  { id: 'Medium', label: 'Средний', clues: 34, emoji: '😐', unlock: 0 },
  { id: 'Hard', label: 'Сложный', clues: 29, emoji: '😮', unlock: 0 },
  { id: 'Expert', label: 'Эксперт', clues: 25, emoji: '😨', unlock: 3, requirement: 'Пройдите 3 сложных игры, чтобы разблокировать' },
  { id: 'Extreme', label: 'Экстремальный', clues: 22, emoji: '🥵', unlock: 5, requirement: 'Пройдите 5 экспертных игр, чтобы разблокировать' },
];
const shuffle = a => { const b=[...a]; for(let i=b.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[b[i],b[j]]=[b[j],b[i]];} return b; };
function shuffleWith(a,random){const b=[...a];for(let i=b.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[b[i],b[j]]=[b[j],b[i]];}return b;}
function buildSolution(random){
 const grid=Array.from({length:9},()=>Array(9).fill(0));
 const rowUsed=Array.from({length:9},()=>new Set()),colUsed=Array.from({length:9},()=>new Set()),boxUsed=Array.from({length:9},()=>new Set());
 const boxOf=(r,c)=>Math.floor(r/3)*3+Math.floor(c/3);
 function fill(){
  let best=null,bestCandidates=null,ties=0;
  for(let r=0;r<9;r++)for(let c=0;c<9;c++){
   if(grid[r][c])continue;
   const box=boxOf(r,c),available=[];
   for(let n=1;n<=9;n++)if(!rowUsed[r].has(n)&&!colUsed[c].has(n)&&!boxUsed[box].has(n))available.push(n);
   if(!available.length)return false;
   if(!bestCandidates||available.length<bestCandidates.length){best=[r,c];bestCandidates=available;ties=1;}
   else if(available.length===bestCandidates.length){ties++;if(random()<1/ties){best=[r,c];bestCandidates=available;}}
  }
  if(!best)return true;
  const [r,c]=best,box=boxOf(r,c);
  for(const n of shuffleWith(bestCandidates,random)){
   grid[r][c]=n;rowUsed[r].add(n);colUsed[c].add(n);boxUsed[box].add(n);
   if(fill())return true;
   grid[r][c]=0;rowUsed[r].delete(n);colUsed[c].delete(n);boxUsed[box].delete(n);
  }
  return false;
 }
 fill();
 return grid;
}
function solutionVariety(grid){
 let score=0;
 for(let band=0;band<3;band++){
  const vertical=new Set(),horizontal=new Set();
  for(let c=0;c<9;c++)vertical.add([grid[band*3][c],grid[band*3+1][c],grid[band*3+2][c]].sort((a,b)=>a-b).join(''));
  for(let r=0;r<3;r++)for(let stack=0;stack<3;stack++)horizontal.add(grid[band*3+r].slice(stack*3,stack*3+3).sort((a,b)=>a-b).join(''));
  score+=vertical.size*10+horizontal.size;
 }
 return score;
}
function solutionGrid(random=Math.random){
 let best=buildSolution(random),bestScore=solutionVariety(best);
 for(let i=1;i<12;i++){
  const candidate=buildSolution(random),score=solutionVariety(candidate);
  if(score>bestScore){best=candidate;bestScore=score;}
 }
 return best;
}
function createPuzzle(level){const solution=solutionGrid();const board=clone(solution);shuffle(Array.from({length:81},(_,i)=>i)).slice(0,81-level.clues).forEach(i=>board[Math.floor(i/9)][i%9]=0);return {solution,board};}
const HEX_LEVEL={id:'H16',clues:130};
const HEX_SYMBOLS=['1','2','3','4','5','6','7','8','9','A','B','C','D','E','F','G'];
function hexSolutionCandidate(){
 const bands=shuffle([0,1,2,3]),stacks=shuffle([0,1,2,3]);
 const rows=bands.flatMap(b=>shuffle([0,1,2,3]).map(r=>b*4+r));
 const cols=stacks.flatMap(b=>shuffle([0,1,2,3]).map(c=>b*4+c));
 const symbols=shuffle(HEX_SYMBOLS);
 return rows.map(r=>cols.map(c=>symbols[(r*4+Math.floor(r/4)+c)%16]));
}
function hexSolutionVariety(grid){
 let score=0;
 for(let band=0;band<4;band++){
  const vertical=new Set();
  for(let c=0;c<16;c++)vertical.add(grid.slice(band*4,band*4+4).map(row=>row[c]).sort().join(''));
  score+=vertical.size;
 }
 for(let stack=0;stack<4;stack++){
  const horizontal=new Set();
  for(let r=0;r<16;r++)horizontal.add(grid[r].slice(stack*4,stack*4+4).sort().join(''));
  score+=horizontal.size;
 }
 return score;
}
function hexSolution(){
 let best=hexSolutionCandidate(),bestScore=hexSolutionVariety(best);
 for(let i=1;i<32;i++){
  const candidate=hexSolutionCandidate(),score=hexSolutionVariety(candidate);
  if(score>bestScore){best=candidate;bestScore=score;}
 }
 return best;
}
function createHexPuzzle(level){const solution=hexSolution(),board=clone(solution);shuffle(Array.from({length:256},(_,i)=>i)).slice(0,256-level.clues).forEach(i=>board[Math.floor(i/16)][i%16]='');return{solution,board};}
const clone=b=>b.map(r=>[...r]); const fmt=s=>String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');
function seededRandom(seed){let x=seed>>>0;return()=>{x=(x+0x6D2B79F5)>>>0;let t=x;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};}
function seededShuffle(a,random){return shuffleWith(a,random);}
function dailyPuzzleFor(date){const seed=Number(date.replaceAll('-',''))||1;const random=seededRandom(seed);const solution=solutionGrid(random);const board=clone(solution);seededShuffle(Array.from({length:81},(_,i)=>i),random).slice(0,47).forEach(i=>board[Math.floor(i/9)][i%9]=0);return{solution,board};}
const newGameId=()=>window.crypto?.randomUUID?.()||'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==='x'?r:(r&3|8)).toString(16)});
const localDateKey=(date=new Date())=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
const readDailyCompletions=()=>{try{return JSON.parse(localStorage.getItem('sudoku-daily-completed')||'{}')}catch{return{}}};
export default function App(){
 const [telegramUser,setTelegramUser]=useState(()=>window.Telegram?.WebApp?.initDataUnsafe?.user||null);
 const [telegramVerified,setTelegramVerified]=useState(false);
 const [playerStats,setPlayerStats]=useState({games_played:0,wins:0,losses:0,win_rate:0,best_time_seconds:null});
 const [playerAchievements,setPlayerAchievements]=useState([]);
 useEffect(()=>{const webApp=window.Telegram?.WebApp;if(!webApp)return;const root=document.documentElement;root.classList.add('telegram-mini-app');document.body.classList.add('telegram-mini-app');try{webApp.ready();webApp.expand();if(webApp.initDataUnsafe?.user)setTelegramUser(webApp.initDataUnsafe.user);}catch(error){console.warn('Telegram WebApp initialization failed',error);}return()=>{root.classList.remove('telegram-mini-app');document.body.classList.remove('telegram-mini-app');};},[]);
 useEffect(()=>{const initData=window.Telegram?.WebApp?.initData;if(!initData)return;let active=true;fetch('https://ukqsdjtivydtrvhvjsvg.supabase.co/functions/v1/telegram-auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({initData}),credentials:'omit'}).then(async response=>{const data=await response.json();if(!response.ok||!data?.ok||!data.user)throw new Error(data?.error||'Telegram verification failed');if(active){setTelegramUser(data.user);setPlayerStats(data.stats||{games_played:0,wins:0,losses:0,win_rate:0,best_time_seconds:null});setPlayerAchievements(data.achievements||[]);setTelegramVerified(true);}}).catch(error=>{console.warn('Telegram server verification failed',error);if(active)setTelegramVerified(false);});return()=>{active=false;};},[]);
 const [page,setPage]=useState('home'); const [navNotice,setNavNotice]=useState('');
 const [battleStatus,setBattleStatus]=useState('idle'); const [battleMatch,setBattleMatch]=useState(null); const [battleBoard,setBattleBoard]=useState(null); const [battleSelected,setBattleSelected]=useState(null); const [battleSeconds,setBattleSeconds]=useState(0); const [battleSearchSeconds,setBattleSearchSeconds]=useState(0); const [battleMessage,setBattleMessage]=useState(''); const [showHomeSettings,setShowHomeSettings]=useState(false); const [theme,setTheme]=useState(()=>{try{return localStorage.getItem('sudoku-theme')||'dark'}catch{return'dark'}}); const [language,setLanguage]=useState(()=>{try{return localStorage.getItem('sudoku-language')||'ru'}catch{return'ru'}}); const [sound,setSound]=useState(()=>{try{return localStorage.getItem('sudoku-sound')!=='off'}catch{return true}}); const t=(ru,en)=>language==='en'?en:ru; const levelName=id=>language==='en'?({Beginner:'Beginner',Easy:'Easy',Medium:'Medium',Hard:'Hard',Expert:'Expert',Extreme:'Extreme'}[id]||id):LEVELS.find(x=>x.id===id)?.label||id;
 const [dailyDate,setDailyDate]=useState(null); const [dailyCompleted,setDailyCompleted]=useState(readDailyCompletions); const [calendarOffset,setCalendarOffset]=useState(0);
 const [level,setLevel]=useState(LEVELS[2]); const [hexLevel]=useState(HEX_LEVEL); const [hexGame,setHexGame]=useState(()=>createHexPuzzle(HEX_LEVEL)); const [hexBoard,setHexBoard]=useState(()=>clone(hexGame.board)); const [hexSelected,setHexSelected]=useState(null); const [hexSeconds,setHexSeconds]=useState(0); const [hexMistakes,setHexMistakes]=useState(0); const [hexWon,setHexWon]=useState(false); const [hexPaused,setHexPaused]=useState(false); const [hexNotes,setHexNotes]=useState({}); const [hexNoteMode,setHexNoteMode]=useState(false); const [hexHintMode,setHexHintMode]=useState(false); const [game,setGame]=useState(()=>createPuzzle(LEVELS[2])); const [board,setBoard]=useState(()=>clone(game.board)); const [selected,setSelected]=useState(null); const [hintMode,setHintMode]=useState(false); const [notes,setNotes]=useState({}); const [noteMode,setNoteMode]=useState(false); const [mistakes,setMistakes]=useState(0); const dailyHintKey=()=>{const d=new Date();return 'sudoku-hints-'+[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
 const [hints,setHints]=useState(()=>{try{const saved=localStorage.getItem(dailyHintKey());return saved===null?3:Math.max(0,Math.min(3,Number(saved)||0));}catch{return 3;}}); const [seconds,setSeconds]=useState(0); const [paused,setPaused]=useState(false); const [won,setWon]=useState(false); const [lost,setLost]=useState(false); const [showLevels,setShowLevels]=useState(false); const [levelPickerFromHome,setLevelPickerFromHome]=useState(false); const audioContextRef=useRef(null); const [score,setScore]=useState(0); const [completed,setCompleted]=useState({Hard:0,Expert:0}); const [best,setBest]=useState({});
 const [restoreReady,setRestoreReady]=useState(false); const [gameSessionId,setGameSessionId]=useState(()=>newGameId()); const savedResultsRef=useRef(new Set());
 useEffect(()=>{try{const raw=localStorage.getItem('sudoku-active-game');if(raw){const saved=JSON.parse(raw);const savedLevel=LEVELS.find(x=>x.id===saved.levelId);if(savedLevel&&saved.game?.solution?.length===9&&saved.board?.length===9){setLevel(savedLevel);setGameSessionId(saved.gameSessionId||newGameId());setGame(saved.game);setBoard(saved.board);setNotes(saved.notes||{});setMistakes(saved.mistakes||0);setSeconds(saved.seconds||0);setScore(saved.score||0);setSelected(saved.selected||null);setNoteMode(!!saved.noteMode);setPaused(false);setWon(false);setLost(false);setDailyDate(null);}}}catch(error){console.warn('Could not restore saved Sudoku game',error);}finally{setRestoreReady(true);}},[]);
 useEffect(()=>{if(!restoreReady)return;try{if(page==='game'&&!dailyDate&&!won&&!lost){localStorage.setItem('sudoku-active-game',JSON.stringify({levelId:level.id,gameSessionId,game,board,notes,mistakes,seconds,score,selected,noteMode}));}else if(won||lost){localStorage.removeItem('sudoku-active-game');}}catch(error){console.warn('Could not save Sudoku game',error);}},[restoreReady,page,dailyDate,won,lost,level,gameSessionId,game,board,notes,mistakes,seconds,score,selected,noteMode]);

 useEffect(()=>{try{localStorage.setItem('sudoku-theme',theme);localStorage.setItem('sudoku-language',language);localStorage.setItem('sudoku-sound',sound?'on':'off')}catch{}},[theme,language,sound]);
 const playSound=(kind='tap')=>{if(!sound)return;try{const AudioCtx=window.AudioContext||window.webkitAudioContext;if(!AudioCtx)return;let ctx=audioContextRef.current;if(!ctx){ctx=new AudioCtx();audioContextRef.current=ctx;}if(ctx.state==='suspended')ctx.resume();const presets={tap:[520,.045,'sine'],select:[660,.055,'sine'],correct:[880,.11,'sine'],wrong:[180,.16,'triangle'],pause:[390,.1,'sine'],win:[1046,.22,'sine'],loss:[150,.22,'triangle'],erase:[330,.07,'sine']};const [frequency,duration,type]=presets[kind]||presets.tap;const oscillator=ctx.createOscillator();const gain=ctx.createGain();oscillator.type=type;oscillator.frequency.setValueAtTime(frequency,ctx.currentTime);gain.gain.setValueAtTime(.0001,ctx.currentTime);gain.gain.exponentialRampToValueAtTime(.075,ctx.currentTime+.012);gain.gain.exponentialRampToValueAtTime(.0001,ctx.currentTime+duration);oscillator.connect(gain);gain.connect(ctx.destination);oscillator.start();oscillator.stop(ctx.currentTime+duration+.02);oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();};}catch{}};
 const handleUiSound=e=>{if(e.target.closest('button')&&!e.target.closest('.cell,.number-pad button,.pause-button'))playSound('tap');};
 useEffect(()=>{if(hexBoard.every((row,rr)=>row.every((v,cc)=>v===hexGame.solution[rr][cc]))&&!hexWon){setHexWon(true);playSound('win');}},[hexBoard,hexGame,hexWon]);
 const fixed=useMemo(()=>game.board.map(r=>r.map(v=>v!==0)),[game]);
 useEffect(()=>{if(!['game','hexadoku'].includes(page)||paused||won||lost||hexPaused||hexWon||showLevels)return;const id=setInterval(()=>{if(page==='hexadoku')setHexSeconds(s=>s+1);else setSeconds(s=>s+1)},1000);return()=>clearInterval(id)},[page,paused,won,lost,hexPaused,hexWon,showLevels]);
 const [r,c]=selected||[-1,-1]; const selectedValue=selected?board[r][c]:null; const filled=board.flat().filter(Boolean).length; const remaining=n=>Math.max(0,9-board.flat().filter(v=>v===n).length);

 const battleRequest=async(action,extra={})=>{const initData=window.Telegram?.WebApp?.initData;if(!initData)throw new Error('Откройте игру через Telegram, чтобы участвовать в батле');const response=await fetch('https://ukqsdjtivydtrvhvjsvg.supabase.co/functions/v1/battle',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({initData,action,...extra}),credentials:'omit'});const data=await response.json();if(!response.ok||!data?.ok)throw new Error(data?.error||'Не удалось подключиться к батлу');return data;};
 const applyBattleState=data=>{if(data.status==='waiting'){setBattleStatus('waiting');setBattleMessage('Ищем соперника…');}else if(data.status==='matched'||data.status==='active'){setBattleStatus('active');setBattleMatch(data);setBattleBoard(old=>old||data.puzzle.map(row=>[...row]));setBattleMessage(old=>old==='Ищем соперника…'||!old?'Соперник найден! Начинайте решать.':old);}else if(data.status==='finished'){setBattleStatus('finished');setBattleMatch(data);setBattleMessage(String(data.winner_id)===String(telegramUser?.id)?'Вы победили!':'Соперник решил судоку быстрее.');}else if(data.status==='timeout'){setBattleStatus('timeout');setBattleMessage('Не удалось обнаружить соперника за 30 секунд.');}else if(data.status==='cancelled'){setBattleStatus('cancelled');}};
 const startBattle=async()=>{setPage('battle');setBattleStatus('waiting');setBattleMatch(null);setBattleBoard(null);setBattleSelected(null);setBattleSeconds(0);setBattleSearchSeconds(0);setBattleMessage('Ищем соперника…');try{const data=await battleRequest('join');applyBattleState(data);}catch(error){setBattleStatus('error');setBattleMessage(error.message);}};
 const cancelBattle=async()=>{try{const data=await battleRequest('cancel');if(data.status==='active'||data.status==='finished'){applyBattleState(data);return;}}catch(error){console.warn('Battle cancel failed',error);}setBattleStatus('cancelled');setPage('home');};
 const enterBattleNumber=async n=>{if(!battleSelected||battleStatus!=='active'||!battleBoard)return;const [rr,cc]=battleSelected;if(battleMatch?.puzzle?.[rr]?.[cc])return;const next=battleBoard.map(row=>[...row]);next[rr][cc]=n;setBattleBoard(next);if(next.every(row=>row.every(Boolean))){try{const result=await battleRequest('finish',{matchId:battleMatch.match_id,grid:next});applyBattleState(result);}catch(error){setBattleMessage('Проверьте заполненные цифры — решение пока неверное.');}}};
 useEffect(()=>{if(page!=='battle'||!['waiting','active'].includes(battleStatus))return;let active=true;const poll=async()=>{try{const data=await battleRequest('status');if(active)applyBattleState(data);}catch(error){if(active){setBattleStatus('error');setBattleMessage(error.message);}}};const id=setInterval(poll,1200);return()=>{active=false;clearInterval(id);};},[page,battleStatus]);
 useEffect(()=>{if(page!=='battle'||battleStatus!=='waiting')return;const id=setInterval(()=>setBattleSearchSeconds(s=>Math.min(30,s+1)),1000);return()=>clearInterval(id);},[page,battleStatus]);
 useEffect(()=>{if(page!=='battle'||battleStatus!=='active')return;const id=setInterval(()=>setBattleSeconds(s=>s+1),1000);return()=>clearInterval(id);},[page,battleStatus]);
 const closeLevelPicker=()=>{setShowLevels(false);if(levelPickerFromHome){setLevelPickerFromHome(false);setPage('home');}};
 const handleBack=()=>{if(showLevels){closeLevelPicker();return;}if(page==='game'){setPage(dailyDate?'daily':'home');return;}if(page==='hexadoku'){setPage('home');return;}if(page==='daily'){setPage('home');return;}};
 useEffect(()=>{const webApp=window.Telegram?.WebApp;const backButton=webApp?.BackButton;if(!backButton)return;const visible=page!=='home'||showLevels;if(visible){backButton.show();backButton.onClick(handleBack);}else{backButton.hide();}return()=>{backButton.offClick(handleBack);};},[page,showLevels,levelPickerFromHome,dailyDate]);
 const startHexGame=()=>{const g=createHexPuzzle(HEX_LEVEL);setHexGame(g);setHexBoard(clone(g.board));setHexSelected(null);setHexSeconds(0);setHexMistakes(0);setHexWon(false);setHexPaused(false);setHexNotes({});setHexNoteMode(false);setHexHintMode(false);setPage('hexadoku');setShowLevels(false);};
 const enterHex=n=>{if(!hexSelected||hexPaused||hexWon||hexMistakes>=3)return;const [rr,cc]=hexSelected;if(hexGame.board[rr][cc])return;if(hexNoteMode){const k=rr+'-'+cc;setHexNotes(old=>{const values=new Set(old[k]||[]);if(values.has(n))values.delete(n);else values.add(n);return {...old,[k]:[...values].sort((x,y)=>HEX_SYMBOLS.indexOf(x)-HEX_SYMBOLS.indexOf(y))};});return;}const next=clone(hexBoard);next[rr][cc]=n;setHexBoard(next);setHexNotes(old=>({...old,[rr+'-'+cc]:[]}));if(n!==hexGame.solution[rr][cc])setHexMistakes(v=>v+1);};
 const selectHexCell=(rr,cc)=>{if(hexPaused||hexWon||hexMistakes>=3)return;playSound('select');if(hexHintMode){if(hexGame.board[rr][cc]||hexBoard[rr][cc]||!hints)return;const next=clone(hexBoard);next[rr][cc]=hexGame.solution[rr][cc];setHexBoard(next);setHexSelected([rr,cc]);setHexHintMode(false);setHints(v=>{const left=Math.max(0,v-1);try{localStorage.setItem(dailyHintKey(),String(left));}catch{}return left;});setHexNotes(old=>({...old,[rr+'-'+cc]:[]}));return;}setHexSelected([rr,cc]);};
 const startGame=(next=level)=>{setGameSessionId(newGameId());setLevelPickerFromHome(false);setDailyDate(null);const g=createPuzzle(next);setLevel(next);setGame(g);setBoard(clone(g.board));setSelected(null);setHintMode(false);setNotes({});setMistakes(0);setSeconds(0);setPaused(false);setWon(false);setLost(false);setNoteMode(false);setScore(0);setShowLevels(false);};
 const startDailyGame=(date)=>{setGameSessionId(newGameId());const g=dailyPuzzleFor(date);let saved=null;try{saved=JSON.parse(localStorage.getItem('sudoku-daily-progress-'+date)||'null')}catch{}setDailyDate(date);setLevel(LEVELS[2]);setGame(g);setBoard(saved?.board?clone(saved.board):clone(g.board));setSelected(null);setHintMode(false);setNotes(saved?.notes||{});setMistakes(saved?.mistakes||0);setSeconds(saved?.seconds||0);setPaused(false);setWon(!!dailyCompleted[date]);setLost(false);setNoteMode(false);setScore(saved?.score||0);setShowLevels(false);setPage('game');};
 const enter=n=>{if(!selected||paused||won||lost||fixed[r][c])return;if(noteMode){const k=r+'-'+c;setNotes(old=>{const s=new Set(old[k]||[]);s.has(n)?s.delete(n):s.add(n);return {...old,[k]:[...s].sort()}});return;}const next=clone(board);next[r][c]=n;setBoard(next);setNotes(old=>({...old,[r+'-'+c]:[]}));if(game.solution[r][c]===n){playSound('correct');setScore(v=>v+10);}else{playSound('wrong');const nextMistakes=mistakes+1;setMistakes(nextMistakes);if(nextMistakes>=3){setLost(true);setHintMode(false);}}};
 const erase=()=>{if(!selected||paused||won||lost||fixed[r][c]||!board[r][c]&&!notes[r+'-'+c]?.length)return;playSound('erase');const next=clone(board);next[r][c]=0;setBoard(next);setNotes(old=>({...old,[r+'-'+c]:[]}));};
 
 const hint=()=>{if(!hints||paused||won||lost)return;playSound('tap');setHintMode(v=>!v);};
 const selectCell=(rr,cc)=>{if(lost||won||paused)return;playSound('select');if(hintMode){if(board[rr][cc]!==0||fixed[rr][cc])return;const next=clone(board);next[rr][cc]=game.solution[rr][cc];setBoard(next);setSelected([rr,cc]);setHintMode(false);setHints(v=>{const left=Math.max(0,v-1);try{localStorage.setItem(dailyHintKey(),String(left));}catch{}return left;});setScore(v=>Math.max(0,v-30));setNotes(old=>({...old,[rr+'-'+cc]:[]}));return;}setSelected([rr,cc]);};
 useEffect(()=>{if(board.every((row,i)=>row.every((v,j)=>v===game.solution[i][j]))&&!won&&!lost){playSound('win');setWon(true);setBest(old=>({...old,[level.id]:!old[level.id]||seconds<old[level.id]?seconds:old[level.id]}));setCompleted(old=>({...old,[level.id]:(old[level.id]||0)+1}));}},[board,game,won,level,seconds]);
 useEffect(()=>{if(lost)playSound('loss');},[lost]);
 const matched=selectedValue||null;
 const conflict=(rr,cc)=>{const v=board[rr][cc];if(!v)return false;return board[rr].some((x,j)=>j!==cc&&x===v)||board.some((row,i)=>i!==rr&&row[cc]===v)||board.some((row,i)=>i!==rr&&Math.floor(i/3)===Math.floor(rr/3)&&row.some((x,j)=>Math.floor(j/3)===Math.floor(cc/3)&&j!==cc&&x===v));};
 const accuracy=Math.round((filled-mistakes)/Math.max(1,filled)*100);
 useEffect(()=>{if(!dailyDate||page!=='game'||won||lost)return;try{localStorage.setItem('sudoku-daily-progress-'+dailyDate,JSON.stringify({board,notes,mistakes,seconds,score}));}catch{}},[dailyDate,page,board,notes,mistakes,seconds,score,won,lost]);
 useEffect(()=>{if(!telegramVerified||(!won&&!lost)||!gameSessionId||(dailyDate&&dailyCompleted[dailyDate]))return;const initData=window.Telegram?.WebApp?.initData;if(!initData||savedResultsRef.current.has(gameSessionId))return;savedResultsRef.current.add(gameSessionId);fetch('https://ukqsdjtivydtrvhvjsvg.supabase.co/functions/v1/telegram-auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({initData,result:{game_id:gameSessionId,level:level.id,won,duration_seconds:seconds,score,mistakes,daily_date:dailyDate||null}}),credentials:'omit'}).then(async response=>{const data=await response.json();if(!response.ok||!data?.ok)throw new Error(data?.error||'Could not save game result');setPlayerStats(data.stats||playerStats);setPlayerAchievements(data.achievements||[]);}).catch(error=>{savedResultsRef.current.delete(gameSessionId);console.warn('Could not save game result to Supabase',error);});},[telegramVerified,won,lost,gameSessionId,level,seconds,score,mistakes,dailyDate,dailyCompleted]);
 useEffect(()=>{if(!dailyDate||!won)return;setDailyCompleted(old=>{const next={...old,[dailyDate]:true};try{localStorage.setItem('sudoku-daily-completed',JSON.stringify(next));localStorage.removeItem('sudoku-daily-progress-'+dailyDate);}catch{}return next;});},[dailyDate,won]);
 const levelUnlocked=l=>!l.unlock||(l.id==='Expert'?(playerStats.hard_wins||0)>=3:l.id==='Extreme'?(playerStats.expert_wins||0)>=5:true);
 if(page==='battle') return <main className={`game-app battle-app ${theme}`} data-theme={theme}>
  <header className="daily-header battle-header"><button className="daily-back" onClick={()=>battleStatus==='waiting'?cancelBattle():setPage('home')}><ArrowLeft/></button><div><h1>Батл 1×1</h1><p>Одна головоломка — два игрока</p></div><Swords/></header>
  <div className="battle-info"><span>{battleStatus==='active'?'Соперник найден':'Поиск соперника'}</span><b>{fmt(battleStatus==='waiting'?Math.max(0,30-battleSearchSeconds):battleSeconds)}</b></div>
  <section className="battle-board-wrap"><div className={`sudoku-board battle-board ${battleStatus==='waiting'?'battle-blur':''}`}>{(battleBoard||Array.from({length:9},()=>Array(9).fill(0))).map((row,rr)=>row.map((v,cc)=><button key={rr+'-'+cc} disabled={battleStatus!=='active'||!!battleMatch?.puzzle?.[rr]?.[cc]} onClick={()=>setBattleSelected([rr,cc])} className={['cell',cc%3===2&&cc!==8?'thick-right':'',rr%3===2&&rr!==8?'thick-bottom':'',battleSelected?.[0]===rr&&battleSelected?.[1]===cc?'selected':'',battleMatch?.puzzle?.[rr]?.[cc]?'given':'editable'].join(' ')}>{v||''}</button>))}</div>
   {(battleStatus==='waiting'||battleStatus==='timeout'||battleStatus==='error'||battleStatus==='finished'||battleStatus==='cancelled')&&<div className="battle-overlay"><div className="battle-overlay-card">{battleStatus==='waiting'?<><div className="battle-spinner"/><h2>Ищем соперника…</h2><p>Как только второй игрок нажмёт «Батл», игра начнётся у вас обоих.</p><button className="battle-cancel" onClick={cancelBattle}>Отмена</button></>:battleStatus==='finished'?<><div className="battle-result-icon">🏆</div><h2>{battleMessage}</h2><p>Время: {fmt(battleSeconds)}</p><button className="battle-cancel" onClick={()=>setPage('home')}>На главную</button></>:<><h2>{battleStatus==='timeout'?'Соперник не найден':battleStatus==='cancelled'?'Поиск отменён':'Не удалось начать батл'}</h2><p>{battleMessage}</p><button className="battle-cancel" onClick={()=>setPage('home')}>На главную</button><button className="battle-retry" onClick={startBattle}>Искать снова</button></>}</div></div>}
  </section>
  {battleStatus==='active'&&<><div className="battle-number-pad">{[1,2,3,4,5,6,7,8,9].map(n=><button key={n} disabled={!battleSelected} onClick={()=>enterBattleNumber(n)}>{n}</button>)}</div><p className="battle-hint">{battleMessage||'Заполните все клетки правильно, чтобы победить.'}</p><button className="battle-cancel battle-giveup" onClick={()=>setPage('home')}>Выйти из батла</button></>}
 </main>;
 if(page==='hexadoku') return <main className={`game-app hex-app ${theme}`} data-theme={theme}>
  <header className="topbar"><button className="top-icon" onClick={()=>setPage('home')} aria-label="Назад"><ArrowLeft/></button><div className="top-actions"><b>Hexadoku 16×16</b></div></header>
  <div className="hex-title"><span>{fmt(hexSeconds)}</span></div>
  <section className="hex-status"><span>Ошибки: {hexMistakes}/3</span><span>{hexBoard.flat().filter(Boolean).length}/256</span><button className="pause-button" onClick={()=>setHexPaused(v=>!v)}>{hexPaused?<Play size={16}/>:<Pause size={16}/>}</button></section>
  <section className="hex-board-wrap">{hexPaused&&<div className="hex-pause">Пауза <button onClick={()=>setHexPaused(false)}>Продолжить</button></div>}<div className="hex-board">{hexBoard.map((row,rr)=>row.map((v,cc)=>{const fixedCell=!!hexGame.board[rr][cc];return <button key={rr+'-'+cc} disabled={hexPaused||hexWon||hexMistakes>=3} className={['hex-cell',cc%4===3&&cc!==15?'hex-right':'',rr%4===3&&rr!==15?'hex-bottom':'',hexSelected?.[0]===rr&&hexSelected?.[1]===cc?'selected':'',hexSelected&&v&&v===hexBoard[hexSelected[0]][hexSelected[1]]?'hex-match':'',fixedCell?'given':'',v&&!fixedCell&&v!==hexGame.solution[rr][cc]?'incorrect':''].join(' ')} onClick={()=>selectHexCell(rr,cc)}>{v||<span className="hex-notes">{(hexNotes[rr+'-'+cc]||[]).join(' ')}</span>}</button>}))}</div></section>
  <div className="hex-tools"><button aria-label="Стереть" onClick={()=>{if(!hexSelected)return;const [rr,cc]=hexSelected;if(hexGame.board[rr][cc])return;const n=clone(hexBoard);n[rr][cc]='';setHexBoard(n);setHexNotes(old=>({...old,[rr+'-'+cc]:[]}));}}><Eraser/><span>Стирать</span></button><button aria-label="Заметки" className={hexNoteMode?'active':''} onClick={()=>setHexNoteMode(v=>!v)}><Pencil/><span>Карандаш</span></button><button aria-label="Подсказка" disabled={!hints||hexPaused||hexWon||hexMistakes>=3} className={hexHintMode?'active':''} onClick={()=>setHexHintMode(v=>!v)}><span className="hint-art"><Lightbulb/><i>{hints}</i></span><span>Подсказка</span></button></div>
  <div className="hex-pad">{HEX_SYMBOLS.map(n=>{const remaining=hexBoard.flat().filter(v=>v!==n).length;const count=hexBoard.flat().filter(v=>v===n).length;return <button key={n} disabled={!hexSelected||hexPaused||hexWon||hexMistakes>=3||count===16} className={count===16?'symbol-complete':''} onClick={()=>enterHex(n)}>{n}</button>})}</div>
  {(hexMistakes>=3||hexBoard.every((row,rr)=>row.every((v,cc)=>v===hexGame.solution[rr][cc])))&&<div className="hex-result"><b>{hexMistakes>=3?'Игра окончена':'Судоку 16×16 решено!'}</b><button onClick={()=>startHexGame()}>Ещё раз</button></div>}
 </main>;
 if(page==='daily') {const now=new Date();const month=new Date(now.getFullYear(),now.getMonth()+calendarOffset,1);const monthName=month.toLocaleDateString(language==='en'?'en-US':'ru-RU',{month:'long',year:'numeric'});const firstDay=(month.getDay()+6)%7;const days=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();const today=localDateKey();const dateForDay=d=>localDateKey(new Date(month.getFullYear(),month.getMonth(),d));return <main onClickCapture={handleUiSound} className={`home-app daily-app ${theme}`} data-theme={theme}>
  <header className="daily-header"><button className="daily-back" onClick={()=>setPage('home')}><ArrowLeft/></button><div><h1>{t('Судоку дня','Daily Sudoku')}</h1><p>{t('Каждый день — новая головоломка','A new puzzle every day')}</p></div><CalendarDays/></header>
  <section className="daily-summary"><div className="daily-summary-icon"><CalendarDays/></div><div><b>{Object.keys(dailyCompleted).length} {t('дней решено','days solved')}</b><span>{t('Возвращайтесь к пропущенным дням в любое время','Come back to missed days anytime')}</span></div></section>
  <section className="calendar-card"><div className="calendar-title"><button aria-label="Предыдущий месяц" onClick={()=>setCalendarOffset(v=>v-1)}><ArrowLeft/></button><h2>{monthName}</h2><button aria-label="Следующий месяц" disabled={calendarOffset>=0} onClick={()=>setCalendarOffset(v=>Math.min(0,v+1))}><ArrowLeft className="calendar-next"/></button></div>
   <div className="calendar-grid calendar-weekdays">{(language==='en'?['Mon','Tue','Wed','Thu','Fri','Sat','Sun']:['Пн','Вт','Ср','Чт','Пт','Сб','Вс']).map(d=><span key={d}>{d}</span>)}</div>
   <div className="calendar-grid">{Array.from({length:firstDay},(_,i)=><span key={'blank'+i}/>)}{Array.from({length:days},(_,i)=>{const d=i+1,key=dateForDay(d),future=key>today,done=!!dailyCompleted[key],isToday=key===today;return <button key={key} disabled={future} className={['calendar-day',done?'done':'',isToday?'today':'',future?'future':''].join(' ')} onClick={()=>startDailyGame(key)}>{done?<Check size={19}/>:d}{isToday&&!done&&<i/>}</button>})}</div>
   <div className="calendar-legend"><span><i className="legend-done"/> {t('Решено','Solved')}</span><span><i className="legend-today"/> {t('Сегодня','Today')}</span><span><i className="legend-locked"/> {t('Ещё не наступил','Upcoming')}</span></div>
  </section>
  <section className="daily-info"><div className="daily-info-top"><span>{t('Ежедневное испытание','Daily challenge')}</span><span className="daily-difficulty">{t('СРЕДНИЙ','MEDIUM')}</span></div><h3>{t('Тренируйте логику каждый день','Train your logic every day')}</h3><p>{t('Сегодняшняя головоломка обновляется ежедневно. Пропущенные дни всегда можно пройти позже.','A new puzzle arrives every day. You can always solve missed days later.')}</p><button onClick={()=>startDailyGame(today)}>{dailyCompleted[today]?t('Посмотреть сегодняшний день','View today’s puzzle'):t('Играть сегодня','Play today')} <span>→</span></button></section>
  <div className="daily-bottom"><nav className="bottom-nav"><button onClick={()=>setPage('home')}><Home/><span>{t('Главная','Home')}</span></button><button className="active"><CalendarDays/><span>{t('Судоку дня','Daily Sudoku')}</span></button><button onClick={startBattle}><Swords/><span>{t('Батл','Battle')}</span></button><button onClick={()=>setNavNotice('Раздел друзей скоро появится')}><Users/><span>{t('Друзья','Friends')}</span></button></nav></div>
 </main>}
 if(page==='home') return <main onClickCapture={handleUiSound} className={`home-app ${theme}`} data-theme={theme}>
  <header className="home-top"><button className="coin-pill" type="button" aria-label={t("Открыть Telegram Stars","Open Telegram Stars")} title={t("Мои звёзды Telegram","My Telegram Stars")} onClick={()=>{window.location.href="tg://stars";}}><Star size={18}/></button><div className="streak-pill"><Flame size={19}/><b>0</b></div><button className="home-settings" aria-label="Настройки" onClick={()=>setShowHomeSettings(true)}><Settings/></button></header>
  <section className="profile-card"><div className="profile-avatar">{telegramUser?.photo_url?<img src={telegramUser.photo_url} alt="Аватар Telegram" referrerPolicy="no-referrer"/>:<CircleUserRound size={38}/>}</div><div className="profile-copy"><h2>{t('Ваш профиль','Your profile')}</h2><span>{telegramUser?.first_name||'Telegram username'}</span><b>{telegramUser?.username?'@'+telegramUser.username:'@username'}</b></div></section>
  <section className="home-panel achievement-panel"><div className="panel-icon trophy-icon"><Trophy/></div><div className="panel-content"><div className="panel-heading"><h3>{t('Достижения','Achievements')}</h3><span>{playerAchievements.filter(a=>a.unlocked).length} / 30</span></div><div className="achievement-chips">{playerAchievements.filter(a=>a.unlocked).slice(0,3).map(a=><span key={a.id}><Award size={13}/> {a.title}</span>)}{playerAchievements.filter(a=>!a.unlocked).slice(0,Math.max(0,3-playerAchievements.filter(a=>a.unlocked).length)).map(a=><span className="locked-chip" key={a.id}><Lock size={12}/> {a.title}</span>)}</div></div></section>
  <section className="home-panel statistics-panel"><div className="panel-icon chart-icon"><ChartNoAxesCombined/></div><div className="panel-content"><h3>{t('Статистика','Statistics')}</h3><p>{t('Игр:','Games:')} {playerStats.games_played} <i/> {t('Побед:','Wins:')} {playerStats.wins} ({playerStats.win_rate}%)</p><p>{t('Лучшее время:','Best time:')} {playerStats.best_time_seconds===null?'—':fmt(playerStats.best_time_seconds)}</p></div></section>
  <section className="home-panel friends-panel"><div className="friends-heading"><div className="friend-stack"><span><CircleUserRound/></span><span><CircleUserRound/></span><span><CircleUserRound/></span></div><h3>{t('Друзья','Friends')}</h3><small>{t('Онлайн: 0','Online: 0')}</small></div><div className="friends-empty"><Users/><span>{t('Пока здесь тихо','It’s quiet here for now')}</span><p>{t('Пригласите друзей и соревнуйтесь в Sudoku','Invite friends and compete in Sudoku')}</p><button onClick={()=>setNavNotice('Приглашения друзьям появятся совсем скоро')}><UserPlus size={16}/> {t('Пригласить','Invite')}</button></div></section>
  {navNotice&&<div className="home-toast" role="status">{navNotice}<button onClick={()=>setNavNotice('')}><X size={15}/></button></div>}
  <div className="home-bottom"><button className="play-cta" onClick={()=>{setPage('game');setLevelPickerFromHome(true);setShowLevels(true);setNavNotice('');}}>{t('ИГРАТЬ','PLAY')} <span>→</span></button><nav className="bottom-nav">
   <button className="active" onClick={()=>setNavNotice('Вы на главной странице')}><Home/><span>{t('Главная','Home')}</span></button>
   <button onClick={()=>{setPage('daily');setNavNotice('');}}><CalendarDays/><span>{t('Судоку дня','Daily Sudoku')}</span></button>
   <button onClick={startBattle}><Swords/><span>{t('Батл','Battle')}</span></button>
   <button onClick={()=>setNavNotice('Раздел друзей скоро появится')}><Users/><span>{t('Друзья','Friends')}</span></button>
  </nav></div>
  {showHomeSettings&&<div className="home-modal-backdrop" onClick={()=>setShowHomeSettings(false)}><section className="home-settings-modal" onClick={e=>e.stopPropagation()}><button className="modal-x" aria-label="Close" onClick={()=>setShowHomeSettings(false)}><X/></button><div className="settings-title"><Settings/><div><h3>{t('Настройки','Settings')}</h3><p>{t('Настройте игру под себя','Personalize your game')}</p></div></div><div className="settings-group"><span className="settings-label">{t('Тема','Theme')}</span><div className="settings-options"><button className={theme==='dark'?'chosen':''} onClick={()=>setTheme('dark')}>{t('Тёмная','Dark')}</button><button className={theme==='light'?'chosen':''} onClick={()=>setTheme('light')}>{t('Светлая','Light')}</button></div></div><div className="settings-group"><span className="settings-label">{t('Язык','Language')}</span><div className="settings-options"><button className={language==='ru'?'chosen':''} onClick={()=>setLanguage('ru')}>Русский</button><button className={language==='en'?'chosen':''} onClick={()=>setLanguage('en')}>English</button></div></div><div className="settings-group"><span className="settings-label">{t('Звук','Sound')}</span><div className="settings-options"><button className={!sound?'chosen':''} onClick={()=>setSound(false)}>{t('Выкл.','Off')}</button><button className={sound?'chosen':''} onClick={()=>setSound(true)}>{t('Вкл.','On')}</button></div><small>{t('Звуки интерфейса и игровых действий','Interface and gameplay sound effects')}</small></div><button className="modal-ok" onClick={()=>setShowHomeSettings(false)}>{t('Готово','Done')}</button></section></div>}
 </main>;
 return <main onClickCapture={handleUiSound} className={`game-app ${theme}`} data-theme={theme}>
  <header className="topbar">
   <button className="top-icon" aria-label="Назад" onClick={handleBack}><ArrowLeft/></button>
   <div className="top-actions"><button className="top-icon" aria-label="Избранное"><Star/></button><button className="top-icon" aria-label="Поделиться"><Share2/></button><button className="top-icon" aria-label="Оформление"><Palette/></button><button className="top-icon" aria-label="Настройки"><Settings/></button></div>
  </header>
  <section className="game-status">
   <div className="status-left"><div className="progress-count"><span className="check-circle"><Check size={15}/></span>{filled- game.board.flat().filter(Boolean).length}/{81-game.board.flat().filter(Boolean).length}</div><div className="mistake-count">{t('Ошибки:','Mistakes:')} {mistakes}/3</div></div>
   <div className="status-center"><strong>{t('Счёт:','Score:')} {score.toLocaleString(language==='en'?'en-US':'ru-RU')}</strong><span>{levelName(level.id)}</span></div>
   <div className="status-right"><span>{fmt(seconds)}</span><button className="pause-button" onClick={()=>{playSound('pause');setPaused(v=>!v);}}>{paused?<Play size={19}/>:<Pause size={19}/>}</button></div>
  </section>
  <section className="board-section">
   {paused&&<div className="pause-screen"><div className="pause-box"><Pause size={30}/><b>{t('Пауза','Paused')}</b><button className="blue-button" onClick={()=>{playSound('pause');setPaused(false);}}>{t('Продолжить','Resume')}</button></div></div>}
   {hintMode&&<div className="hint-instruction">{t('Нажмите на пустую ячейку, которую хотите открыть!','Tap an empty cell to reveal it!')}</div>}
   <div className="sudoku-board">{board.map((row,rr)=>row.map((v,cc)=>{const active=r===rr&&c===cc;const same=matched&&v===matched;return <button key={rr+'-'+cc} onClick={()=>selectCell(rr,cc)} className={['cell',cc%3===2&&cc!==8?'thick-right':'',rr%3===2&&rr!==8?'thick-bottom':'',active?'selected':'',same&&!active?'same-number':'',fixed[rr][cc]?'given':'editable',v&&!fixed[rr][cc]&&v!==game.solution[rr][cc]?'incorrect':''].join(' ')}>{v||<span className="cell-notes">{(notes[rr+'-'+cc]||[]).map(x=><i key={x}>{x}</i>)}</span>}</button>}))}</div>
   <div className="board-foot"><span>⚡</span></div>
  </section>
  <section className="action-tools">
   
   <button onClick={erase}><Eraser/><span>{t('Стирать','Erase')}</span></button>
   <button className={noteMode?'tool-active':''} onClick={()=>setNoteMode(v=>!v)}><Pencil/><span>{t('Карандаш','Notes')}</span></button>
   <button onClick={hint} disabled={!hints||paused||won||lost} className={hintMode?"tool-active":""}><span className="hint-art"><Lightbulb/><i>{hints}</i></span><span>{t('Умная подсказка','Smart hint')}</span></button>
  </section>
  <section className="number-pad">{[1,2,3,4,5,6,7,8,9].map(n=><button key={n} onClick={()=>enter(n)} disabled={remaining(n)===0||paused||won||lost} className={selectedValue===n?'key-selected':''}><strong>{n}</strong><small>{remaining(n)}</small></button>)}</section>
  <button className="change-level" onClick={()=>setShowLevels(true)}>{t('Новая игра','New game')} · {levelName(level.id)}</button>
  {won&&<div className="victory-screen"><div className="rays"/><button className="favorite-win"><Star/></button><div className="victory-card"><div className="star-trio"><span>🌟</span><span>🌟</span><span>🌟</span></div><div className="victory-heading"><h1>{t(dailyDate?'Судоку дня решено!':'Молниеносно!',dailyDate?'Daily Sudoku completed!':'Lightning fast!')}</h1><p>{t(dailyDate?'Отличная работа! Этот день отмечен в календаре.':'Каждая цифра на своём месте — великолепно!',dailyDate?'Great work! This day is marked on your calendar.':'Every number in its place — excellent!')}</p></div><div className="result-list"><div><span>{t('Трудность','Difficulty')}</span><b>{levelName(level.id)}</b></div><div><span>{t('Время','Time')}</span><b>{fmt(seconds)}</b></div><div><span>{t('Счёт','Score')}</span><b>{score.toLocaleString(language==='en'?'en-US':'ru-RU')}</b></div><div><span>{t('Лучшее время','Best time')}</span><b>{fmt(best[level.id]??seconds)}</b></div></div><div className="result-metrics"><span>◎ {accuracy}%</span><span>★ × {mistakes}</span><span>💡 {3-hints}</span></div></div>{dailyDate?<div className="daily-victory-actions"><button className="new-game-button" onClick={()=>{setPage('daily');setSelected(null);}}>{t('Вернуться к календарю','Back to calendar')}</button><button className="daily-home-button" onClick={()=>{setPage('home');setDailyDate(null);setSelected(null);}}>{t('На главную','Home')}</button></div>:<><button className="new-game-button" onClick={()=>setShowLevels(true)} >{t('Новая игра','New game')}</button><div className="victory-bottom"><button onClick={()=>setPage('home')}>⌂　{t('Главная','Home')}</button><span>↗　{t('ПОДЕЛИТЬСЯ','SHARE')}</span></div></>}</div>}
  {lost&&<div className="loss-screen"><section className="loss-card"><h1>{t('Игра окончена','Game over')}</h1><p>{t('Вы допустили 3 ошибки из 3 и проиграли.','You made 3 mistakes and lost.')}</p><div className="loss-count">Ошибки: <b>3/3</b></div><button className="loss-restart" onClick={()=>startGame(level)}>{t('Запустить снова','Try again')}</button><button className="loss-close" onClick={()=>setShowLevels(true)}>{t('Закрыть','Close')}</button></section></div>}
  {showLevels&&<div className="sheet-backdrop" onClick={closeLevelPicker}><section className="level-sheet" onClick={e=>e.stopPropagation()}><div className="sheet-handle"/><button className="sheet-close" onClick={closeLevelPicker}><X/></button><h2>{t('Новая игра','New game')}</h2><p className="weekly-rate">{t('Еженедельный коэффициент побед:','Weekly win rate:')} <b>100%</b></p><div className="level-options">{LEVELS.map(l=>{const locked=!levelUnlocked(l);return <button key={l.id} className={'level-row '+(locked?'locked':'')} disabled={locked} onClick={()=>startGame(l)}><span className="level-emoji">{l.emoji}</span><span className="level-name">{levelName(l.id)}<small>Lv1</small>{locked&&<em>{language==='en'?(l.id==='Expert'?'Complete 3 Hard games to unlock':'Complete 5 Expert games to unlock'):l.requirement}</em>}</span>{l.id==='Hard'&&<span className="star-progress">⭐ {playerStats.hard_wins||0}/3</span>}{l.id==='Expert'&&<span className="star-progress">⭐ {playerStats.expert_wins||0}/5</span>}{locked&&<Lock className="lock-icon"/>}</button>})}<div className="extra-modes"><button onClick={()=>startHexGame()}>🔠　16×16</button></div></div></section></div>}
 </main>;
}
