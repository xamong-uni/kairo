/* Kairo(PDS 다이어리) 웹앱: Claude 아티팩트의 window.claude.use(...) 자리를 대신하는 층.
   db = Supabase(docs 표), 없으면 이 휴대폰에만 저장. dictation = 크롬 음성 인식. tts = 브라우저 읽기. downloads = 파일 받기.
   sample(Claude)은 아직 없음: 앱이 글을 PLAN에 그대로 적는다. */
(function(){
"use strict";
const CFG=window.PDS_CONFIG||{};
const hasSb=!!(CFG.supabaseUrl&&CFG.supabaseAnonKey&&window.supabase);
const sb=hasSb?window.supabase.createClient(CFG.supabaseUrl,CFG.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:"implicit"}}):null;
const clone=o=>o==null?o:JSON.parse(JSON.stringify(o));
const err=(code,message)=>Object.assign(new Error(message),{code});

/* ---------- 로그인 ---------- */
function loginScreen(){
  return new Promise(resolve=>{
    const el=document.createElement("div");el.id="login";
    el.innerHTML=`<div class="lg-in"><h1>Kairo</h1><p>이메일로 로그인 링크를 보내 드려요. 링크를 누르면 이 휴대폰에서 바로 열려요.</p>
    <form id="lg-f"><label><span>이메일</span><input type="email" name="email" required autocomplete="email" inputmode="email"></label><button>로그인 링크 받기</button></form>
    <form id="lg-c" hidden><p id="lg-msg"></p><label><span>메일에 숫자 코드가 있으면</span><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="10"></label><button>코드로 로그인</button></form>
    <p id="lg-err" role="alert"></p></div>`;
    document.body.appendChild(el);
    let email="";
    el.querySelector("#lg-f").addEventListener("submit",async e=>{e.preventDefault();email=e.target.email.value.trim();const b=e.target.querySelector("button");b.disabled=true;
      const {error}=await sb.auth.signInWithOtp({email,options:{emailRedirectTo:location.origin+location.pathname}});b.disabled=false;
      if(error){el.querySelector("#lg-err").textContent="보내지 못했어요: "+error.message;return}
      el.querySelector("#lg-err").textContent="";el.querySelector("#lg-c").hidden=false;el.querySelector("#lg-msg").textContent=email+"로 메일을 보냈어요. 메일의 링크를 누르면 로그인돼요.";});
    el.querySelector("#lg-c").addEventListener("submit",async e=>{e.preventDefault();const token=e.target.code.value.trim();if(!token)return;
      const {error}=await sb.auth.verifyOtp({email,token,type:"email"});if(error)el.querySelector("#lg-err").textContent="코드가 맞지 않아요: "+error.message;});
    const {data:{subscription}}=sb.auth.onAuthStateChange((ev,session)=>{if(session){subscription.unsubscribe();el.remove();resolve(session.user)}});
  });
}
let userP=null;
function getUser(){
  if(!userP)userP=(async()=>{const {data}=await sb.auth.getSession();if(data.session)return data.session.user;return loginScreen()})();
  return userP;
}

/* ---------- db ---------- */
function makeDb(user){
  const CK="pds.cache.v1:"+(user?user.id:"local");
  let cache={};try{cache=JSON.parse(localStorage.getItem(CK)||"{}")||{}}catch(e){cache={}}
  const persist=()=>{try{localStorage.setItem(CK,JSON.stringify(cache))}catch(e){}};
  const subs={},loadedCols=new Set();
  function emit(col,fromCache){
    const docs=Object.entries(cache[col]||{}).map(([id,d])=>({id,exists:true,data:()=>clone(d)}));
    (subs[col]||[]).forEach(cb=>{try{cb({docs,metadata:{fromCache,hasPendingWrites:false}})}catch(e){console.error(e)}});
  }
  async function load(col){
    if(!sb){loadedCols.add(col);emit(col,false);return}
    const all={};let from=0;
    for(;;){const {data,error}=await sb.from("docs").select("id,data").eq("col",col).range(from,from+999);
      if(error)throw error;data.forEach(r=>all[r.id]=r.data);if(data.length<1000)break;from+=1000}
    cache[col]=all;persist();loadedCols.add(col);emit(col,false);
  }
  const retryT={};
  function loadRetry(col){load(col).catch(e=>{console.warn("load",col,e);clearTimeout(retryT[col]);retryT[col]=setTimeout(()=>loadRetry(col),10000)})}
  if(sb){
    sb.channel("docs-"+user.id).on("postgres_changes",{event:"*",schema:"public",table:"docs",filter:"user_id=eq."+user.id},p=>{
      const r=p.new&&p.new.col?p.new:p.old;if(!r||!r.col)return;cache[r.col]=cache[r.col]||{};
      if(p.eventType==="DELETE")delete cache[r.col][r.id];else cache[r.col][r.id]=p.new.data;persist();emit(r.col,false);
    }).subscribe();
    const refresh=()=>Object.keys(subs).forEach(loadRetry);
    addEventListener("online",refresh);
    document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")refresh()});
  }
  async function write(col,id,data){
    if(sb){
      if(!navigator.onLine)throw err("unavailable","오프라인");
      const q=data===null?sb.from("docs").delete().eq("user_id",user.id).eq("col",col).eq("id",id)
        :sb.from("docs").upsert({user_id:user.id,col,id,data,updated_at:new Date().toISOString()},{onConflict:"user_id,col,id"});
      let res;try{res=await q}catch(e){throw err("unavailable",String(e&&e.message||e))}
      if(res.error){const m=res.error.message||"";throw err(/JWT|auth|permission|row-level/i.test(m)?"permission_denied":/too large|payload/i.test(m)?"invalid_argument":"unavailable",m)}
    }
    cache[col]=cache[col]||{};if(data===null)delete cache[col][id];else cache[col][id]=clone(data);persist();emit(col,false);
  }
  return Object.freeze({
    collection(col){return{onSnapshot(cb){(subs[col]=subs[col]||[]).push(cb);setTimeout(()=>{if(cache[col])emit(col,true);loadRetry(col)},0);return()=>{subs[col]=subs[col].filter(f=>f!==cb)}}}},
    doc(path){const i=path.indexOf("/"),col=path.slice(0,i),id=path.slice(i+1);return{set:d=>write(col,id,d),delete:()=>write(col,id,null)}},
    mode:sb?"supabase":"local",
    signOut:sb?async()=>{await sb.auth.signOut();localStorage.removeItem(CK);location.reload()}:null,
    email:user&&user.email||""
  });
}

/* ---------- 말로 적기: 크롬 음성 인식 ---------- */
function makeDictation(){
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;if(!SR)return null;
  const L={partial:[],final:[],state:[]};const fire=(k,v)=>L[k].forEach(f=>{try{f(v)}catch(e){console.error(e)}});
  let rec=null,stopWait=null,any=false,lastReason="stopped";
  return Object.freeze({
    onPartial:f=>L.partial.push(f),onFinal:f=>L.final.push(f),onState:f=>L.state.push(f),
    start(){
      return new Promise((resolve,reject)=>{
        if(rec){resolve();return}
        rec=new SR();rec.lang="ko-KR";rec.interimResults=true;rec.continuous=true;rec.maxAlternatives=1;any=false;lastReason="stopped";
        let started=false;
        rec.onstart=()=>{started=true;fire("state",{state:"listening"});resolve()};
        rec.onresult=e=>{let interim="";for(let i=e.resultIndex;i<e.results.length;i++){const r=e.results[i],t=r[0].transcript;if(r.isFinal){fire("final",{text:(any?" ":"")+t.trim()});any=true}else interim+=t}fire("partial",{text:interim.trim()})};
        rec.onerror=e=>{const c=e.error==="not-allowed"||e.error==="service-not-allowed"?"not_granted":e.error==="no-speech"||e.error==="aborted"?"stopped":"unavailable";lastReason=c;if(!started){rec=null;reject(err(c==="stopped"?"dismissed":c,e.error))}};
        rec.onend=()=>{rec=null;fire("state",{state:"idle",reason:lastReason});if(stopWait){stopWait();stopWait=null}};
        try{rec.start()}catch(e){rec=null;reject(err("unavailable",String(e)))}
      });
    },
    stop(){return new Promise(r=>{if(!rec){r();return}stopWait=r;try{rec.stop()}catch(e){r()}})}
  });
}

/* ---------- 읽어 주기 ---------- */
function makeTts(){
  if(!("speechSynthesis" in window))return null;
  return Object.freeze({
    speak(text,{language="ko"}={}){return new Promise(res=>{const u=new SpeechSynthesisUtterance(text);u.lang=language==="ko"?"ko-KR":language;u.onend=u.onerror=()=>res();speechSynthesis.cancel();speechSynthesis.speak(u)})},
    stop(){speechSynthesis.cancel();return Promise.resolve()}
  });
}

/* ---------- 파일 받기 ---------- */
const downloads=Object.freeze({save({filename,data,mimeType="application/json"}){const b=new Blob([data],{type:mimeType}),a=document.createElement("a");a.href=URL.createObjectURL(b);a.download=filename;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1000);return Promise.resolve({status:"saved"})}});

const made={};
function use(name){
  if(!(name in made))made[name]=(async()=>{
    if(name==="db")return makeDb(sb?await getUser():null);
    if(name==="dictation")return makeDictation();
    if(name==="tts")return makeTts();
    if(name==="downloads")return downloads;
    return null})();
  return made[name];
}
window.claude=Object.freeze({use});
window.PDS_PLATFORM={mode:sb?"supabase":"local"};
if("serviceWorker" in navigator&&location.protocol==="https:")navigator.serviceWorker.register("sw.js").catch(()=>{});
})();
