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
    el.innerHTML=`<div class="lg-in"><h1>Kairo</h1><p>이메일과 비밀번호로 로그인해요. 처음이면 「처음이에요, 가입하기」를 눌러 주세요.</p>
    <form id="lg-f"><label><span>이메일</span><input type="email" name="email" required autocomplete="email" inputmode="email"></label>
    <label><span>비밀번호 (6자 이상)</span><input type="password" name="pw" required minlength="6" autocomplete="current-password"></label>
    <button name="in">로그인</button><button type="button" id="lg-up" class="sub">처음이에요, 가입하기</button></form>
    <p id="lg-err" role="alert"></p></div>`;
    document.body.appendChild(el);
    const f=el.querySelector("#lg-f"),msg=t=>el.querySelector("#lg-err").textContent=t;
    const busy=on=>f.querySelectorAll("button").forEach(b=>b.disabled=on);
    const ko=m=>/Invalid login credentials/i.test(m)?"이메일이나 비밀번호가 맞지 않아요.":/already registered/i.test(m)?"이미 가입한 이메일이에요. 로그인을 눌러 주세요.":/Email not confirmed/i.test(m)?"메일 확인이 아직 안 됐어요. Supabase에서 「Confirm email」을 꺼 주세요.":/rate limit/i.test(m)?"잠시 뒤 다시 해 주세요.":m;
    f.addEventListener("submit",async e=>{e.preventDefault();busy(true);msg("");
      const {error}=await sb.auth.signInWithPassword({email:f.email.value.trim(),password:f.pw.value});busy(false);if(error)msg(ko(error.message))});
    el.querySelector("#lg-up").addEventListener("click",async()=>{if(!f.reportValidity())return;busy(true);msg("");
      const {data,error}=await sb.auth.signUp({email:f.email.value.trim(),password:f.pw.value});busy(false);
      if(error){msg(ko(error.message));return}if(!data.session)msg("가입했어요. 메일 확인이 켜져 있어 아직 들어갈 수 없어요. Supabase에서 「Confirm email」을 꺼 주세요.")});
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

/* ---------- Claude: /api/agent(Worker)를 거쳐 부르고, 도구는 이 화면에서 실행한다 ---------- */
function makeSample(){
  if(!sb||location.protocol==="file:")return null;
  async function sample(input,{tools=[],signal}={}){
    const {data:{session}}=await sb.auth.getSession();if(!session)throw err("not_granted","로그인이 필요해요");
    const messages=typeof input==="string"?[{role:"user",content:input}]:input.map(m=>({role:m.role,content:m.content}));
    const defs=tools.map(t=>({name:t.name,description:t.description||"",input_schema:t.inputSchema||{type:"object",properties:{}}}));
    const byName=Object.fromEntries(tools.map(t=>[t.name,t]));let text="";
    for(let turn=0;turn<8;turn++){
      let r;try{r=await fetch("api/agent",{method:"POST",signal,headers:{"content-type":"application/json",authorization:"Bearer "+session.access_token},body:JSON.stringify({messages,tools:defs})})}
      catch(e){if(signal&&signal.aborted)throw err("cancelled","the call was cancelled");throw err("unavailable",String(e&&e.message||e))}
      let res={};try{res=await r.json()}catch(_){}
      if(!r.ok){const m=(res.error&&(res.error.message||res.error.code))||("HTTP "+r.status);
        throw err(r.status===401||r.status===403?"not_granted":r.status===429||r.status===529?"rate_limited":r.status===503&&res.error&&res.error.code==="no_key"?"unavailable":"unavailable",m)}
      if(res.stop_reason==="refusal")throw err("refused","Claude가 이 요청을 처리하지 않았어요");
      const content=res.content||[];messages.push({role:"assistant",content});
      text=content.filter(b=>b.type==="text").map(b=>b.text).join("").trim()||text;
      if(res.stop_reason!=="tool_use")return{text,truncated:res.stop_reason==="max_tokens"};
      const results=[];
      for(const b of content){if(b.type!=="tool_use")continue;const t=byName[b.name];
        try{if(!t)throw new Error("없는 도구: "+b.name);const out=await t.execute(b.input||{});results.push({type:"tool_result",tool_use_id:b.id,content:JSON.stringify(out===undefined?{ok:true}:out)})}
        catch(e){results.push({type:"tool_result",tool_use_id:b.id,content:String(e&&e.message||e),is_error:true})}}
      messages.push({role:"user",content:results});
    }
    return{text:text||"처리했어요.",truncated:true};
  }
  sample.limits=async()=>({images:false,webSearch:false});
  return sample;
}

const made={};
function use(name){
  if(!(name in made))made[name]=(async()=>{
    if(name==="db")return makeDb(sb?await getUser():null);
    if(name==="dictation")return makeDictation();
    if(name==="tts")return makeTts();
    if(name==="downloads")return downloads;
    if(name==="sample")return makeSample();
    return null})();
  return made[name];
}
window.claude=Object.freeze({use});
window.PDS_PLATFORM={mode:sb?"supabase":"local"};
if("serviceWorker" in navigator&&location.protocol==="https:")navigator.serviceWorker.register("sw.js").catch(()=>{});
})();
