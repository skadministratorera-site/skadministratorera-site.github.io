/* only the private admin page may run this script (an old admin.html that still exists shows nothing) */
if(!document.body||!document.body.classList.contains('adm')){document.documentElement.innerHTML='<body style="margin:0;min-height:100vh;display:grid;place-items:center;font:600 1rem system-ui,sans-serif;background:#f4f5ff;color:#1a1d3a"><p>404 &middot; This page does not exist.</p></body>';throw new Error('not the admin page')}
/* SK admin panel.
   You open it with your admin email, username and password. Your browser checks them against a one-way hash stored in
   admin-config.js (nothing is sent anywhere). The Users, Orders, Feedback and Analysis tabs need more: they only load
   when you are also logged in on the website with the admin Google account, because Supabase checks that on the server.
   - The owner is stored on the server and cannot be removed, blocked or replaced by any other admin.
   - Site edits are saved as a DRAFT in this browser. Visitors see them after you publish: download site-data.js
     from the Publish tab and upload it to the website in place of the old one. */
(function(){
'use strict';
var SK=window.SK,store=SK.store,SITE=String(window.SK_SITE||'').replace(/\/?$/,'/');
var app=document.getElementById('app'),acts=document.getElementById('top-actions');
var hl0=document.getElementById('ad-home');if(hl0)hl0.href=SITE;
var SESSION_MS=60*60*1000,LAST_KEY='sk-admin-last-dl';
var D=window.SK_DEFAULTS||{};
function esc(s){return SK.esc(s==null?'':s)}
function clone(x){return JSON.parse(JSON.stringify(x))}
function $(s,r){return (r||document).querySelector(s)}
function $$(s,r){return [].slice.call((r||document).querySelectorAll(s))}
function uid(){return Math.random().toString(36).slice(2,8)+Date.now().toString(36).slice(-3)}

function plainDownload(name,text,type){
  var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:type||'text/javascript'}));a.download=name;
  document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},500);
}
/* Chrome and Edge: shows a "Save as" window. With a fixed id the browser remembers the folder you chose for this
   file only, so the next publish opens there. It does not change the browser's normal download folder. */
function download(name,text,type){
  if(window.showSaveFilePicker&&window.isSecureContext){
    var acc={};acc[/\.json$/.test(name)?'application/json':'text/javascript']=[/\.json$/.test(name)?'.json':'.js'];
    return window.showSaveFilePicker({suggestedName:name,id:'sk-'+name.replace(/[^a-z0-9]/gi,'-').slice(0,26),startIn:'downloads',types:[{description:name,accept:acc}]})
      .then(function(fh){return fh.createWritable()}).then(function(w){return w.write(text).then(function(){return w.close()})})
      .then(function(){return true},function(e){if(e&&e.name==='AbortError')return false;plainDownload(name,text,type);return true});
  }
  plainDownload(name,text,type);return Promise.resolve(true);
}

/* ---------------- sign-in state ---------------- */
var ME=null; /* from Supabase: {is_owner,name,email}; stays the limited default until the server has confirmed an admin */
var GT=null,LOGIN_MSG='';
function hasSb(){try{var x=JSON.parse(localStorage.getItem('sk_sess')||'null');return !!(x&&(x.refresh||x.exp>Date.now()))}catch(e){return false}}
function loggedIn(){return SK.admin()&&hasSb()}
function startSession(){store.put(SK.SESSION_KEY,{exp:Date.now()+SESSION_MS})}
function endSession(){
  clearInterval(RVT);
  var S=window.skUser;
  try{if(S&&S.token)S.token().then(function(t){if(t)S.api('/rest/v1/rpc/admin_session_end',{method:'POST',token:t,body:{}}).catch(function(){})},function(){})}catch(e){}
  store.del(SK.SESSION_KEY);GT=null;
  try{localStorage.removeItem('sk_sess');localStorage.removeItem('sk_user')}catch(e){}
}
function expire(msg){clearInterval(RVT);endSession();draft=null;ME=null;LOGIN_MSG=msg||'Your admin session ended. Please log in again.';view()}
var lastTouch=0;
function touch(){if(!loggedIn())return;var n=Date.now();if(n-lastTouch<20000)return;lastTouch=n;startSession()}
['click','keydown'].forEach(function(e){document.addEventListener(e,touch,true)});

/* ---------------- small widgets: confirm box, styled dropdowns, black verified mark ---------------- */
var VB='<svg class="vb" viewBox="0 0 24 24" role="img" aria-label="Verified"><circle cx="12" cy="12" r="11"/><path d="M7.2 12.4l3.2 3.2 6.4-6.8"/></svg>';

/* simple image editor: move, zoom, rotate, then crop to a square */
function editImage(file,S){
  return new Promise(function(res){
    var r=new FileReader();r.onerror=function(){flash('That image could not be read.','err');res(null)};
    r.onload=function(){var im=new Image();im.onerror=function(){flash('That image could not be read.','err');res(null)};im.onload=function(){
      var V=300,st={x:0,y:0,z:1,rot:0,tilt:0};
      var b=document.createElement('div');b.className='md-back';
      b.innerHTML='<div class="md-box ie-box" role="dialog" aria-modal="true" aria-label="Edit picture"><h3>Edit picture</h3><p class="ad-muted">Drag the picture to move it. Everything inside the square is kept.</p>'+
        '<canvas class="ie-cv" width="'+V+'" height="'+V+'"></canvas>'+
        '<label class="ie-r"><span>Size</span><input type="range" id="ie-z" min="0.3" max="4" step="0.01" value="1"></label>'+
        '<label class="ie-r"><span>Tilt</span><input type="range" id="ie-t" min="-45" max="45" step="1" value="0"></label>'+
        '<div class="ie-b"><button type="button" class="btn btn-ghost btn-sm" data-e="l">Rotate left</button><button type="button" class="btn btn-ghost btn-sm" data-e="r">Rotate right</button><button type="button" class="btn btn-ghost btn-sm" data-e="0">Reset</button></div>'+
        '<div class="md-row"><button type="button" class="btn btn-ghost btn-sm" data-e="x">Cancel</button><button type="button" class="btn btn-solid btn-sm" data-e="ok">Use picture</button></div></div>';
      var cv=$('.ie-cv',b),cx=cv.getContext('2d');
      function draw(c,size,fillBg){
        var k=size/V;c.clearRect(0,0,size,size);if(fillBg){c.fillStyle='#fff';c.fillRect(0,0,size,size)}
        var base=Math.max(V/im.width,V/im.height);
        c.save();c.translate(size/2+st.x*k,size/2+st.y*k);c.rotate((st.rot+st.tilt)*Math.PI/180);c.scale(base*st.z*k,base*st.z*k);c.drawImage(im,-im.width/2,-im.height/2);c.restore();
      }
      function paint(){draw(cx,V,false);cx.save();cx.fillStyle='rgba(0,0,0,0)';cx.restore()}
      paint();
      var drag=null;
      cv.addEventListener('pointerdown',function(e){drag={x:e.clientX,y:e.clientY,ox:st.x,oy:st.y};cv.setPointerCapture(e.pointerId)});
      cv.addEventListener('pointermove',function(e){if(!drag)return;st.x=drag.ox+(e.clientX-drag.x)*(V/cv.getBoundingClientRect().width);st.y=drag.oy+(e.clientY-drag.y)*(V/cv.getBoundingClientRect().height);paint()});
      cv.addEventListener('pointerup',function(){drag=null});cv.addEventListener('pointercancel',function(){drag=null});
      $('#ie-z',b).addEventListener('input',function(){st.z=+this.value;paint()});
      $('#ie-t',b).addEventListener('input',function(){st.tilt=+this.value;paint()});
      function done(v){document.removeEventListener('keydown',key);b.remove();res(v)}
      function key(e){if(e.key==='Escape')done(null)}
      b.addEventListener('click',function(e){var a=e.target.dataset&&e.target.dataset.e;
        if(a==='l'){st.rot-=90;paint()}else if(a==='r'){st.rot+=90;paint()}
        else if(a==='0'){st.x=st.y=st.tilt=0;st.z=1;st.rot=0;$('#ie-z',b).value=1;$('#ie-t',b).value=0;paint()}
        else if(a==='x'||e.target===b)done(null);
        else if(a==='ok'){var o=document.createElement('canvas');o.width=o.height=S;draw(o.getContext('2d'),S,false);var u=o.toDataURL('image/png');if(u.length>130000){var o2=document.createElement('canvas');o2.width=o2.height=S;draw(o2.getContext('2d'),S,true);u=o2.toDataURL('image/jpeg',.9)}done(u)}});
      document.addEventListener('keydown',key);document.body.appendChild(b);
    };im.src=r.result};r.readAsDataURL(file);
  });
}
function ask(text,okLabel,danger){
  return new Promise(function(res){
    var b=document.createElement('div');b.className='md-back';
    b.innerHTML='<div class="md-box" role="alertdialog" aria-modal="true" aria-label="Please confirm"><p>'+esc(text)+'</p><div class="md-row"><button type="button" class="btn btn-ghost btn-sm" data-r="0">Cancel</button><button type="button" class="btn btn-sm '+(danger?'btn-danger':'btn-solid')+'" data-r="1">'+esc(okLabel||'Yes')+'</button></div></div>';
    function done(v){document.removeEventListener('keydown',key);b.remove();res(v)}
    function key(e){if(e.key==='Escape')done(false)}
    b.addEventListener('click',function(e){var r=e.target.dataset&&e.target.dataset.r;if(r!=null)done(r==='1');else if(e.target===b)done(false)});
    document.addEventListener('keydown',key);document.body.appendChild(b);$('[data-r="1"]',b).focus();
  });
}

/* ---------------- block details, all block codes, phone "not verified" ---------------- */
function mdOpen(html,wide){
  var b=document.createElement('div');b.className='md-back';b.innerHTML='<div class="md-box bd-box'+(wide?' wide':'')+'" role="dialog" aria-modal="true">'+html+'</div>';
  function shut(){document.removeEventListener('keydown',key);b.remove()}
  function key(e){if(e.key==='Escape')shut()}
  b.addEventListener('click',function(e){if(e.target===b||(e.target.closest&&e.target.closest('[data-bd-x]')))shut()});
  document.addEventListener('keydown',key);document.body.appendChild(b);b.shut=shut;return b;
}
function bdLeft(x){
  if(!x.blocked_until)return null;var u=new Date(x.blocked_until),n=new Date();if(u<=n)return 0;
  if(x.block_biz){var c=0,d=new Date(n);d.setHours(12,0,0,0);while(d<u){d.setDate(d.getDate()+1);var w=d.getDay();if(w!==0&&w!==6)c++}return c}
  return Math.ceil((u-n)/864e5);
}
function bdLine(x){
  if(!x.blocked)return 'Not blocked';var l=bdLeft(x);
  if(l==null)return 'Terminated. No timer: stays blocked until you unblock.';
  return 'Suspended until '+uWhen(x.blocked_until)+' (about '+l+(x.block_biz?' business days':' days')+' left)';
}
function copyTxt(t,ok){try{navigator.clipboard.writeText(t).then(function(){flash(ok||'Copied.');renderApp()})}catch(e){}}
var PN_DIAL={'92':'pk','91':'in','1':'us','44':'gb','971':'ae','966':'sa','880':'bd','93':'af','98':'ir','90':'tr','49':'de','33':'fr','39':'it','34':'es','61':'au','86':'cn','81':'jp','82':'kr','60':'my','65':'sg','20':'eg','234':'ng','27':'za','55':'br','52':'mx','7':'ru','974':'qa','968':'om','965':'kw','973':'bh','94':'lk','977':'np','62':'id','63':'ph','84':'vn','66':'th','31':'nl','46':'se','47':'no','353':'ie','48':'pl','351':'pt','30':'gr','964':'iq','962':'jo','961':'lb','212':'ma','213':'dz','254':'ke'};
function pnFlag(ph){var d=String(ph||'').replace(/[^\d]/g,'');for(var n=3;n>=1;n--){if(PN_DIAL[d.slice(0,n)])return PN_DIAL[d.slice(0,n)]}return ''}
var PN_DEF='We could not verify this number. Please enter your real, working number.';
function pnDefault(){try{return localStorage.getItem('sk_pn_def')||PN_DEF}catch(e){return PN_DEF}}
function phoneNo(who){
  var row=(PT.ph||[]).filter(function(z){return (z.email||z.user_id)===who})[0]||{},ph=row.phone||'',cc=pnFlag(ph);
  var b=mdOpen('<h3>Number not verified</h3><div class="pn-num">'+flagOf(cc)+'<span>'+esc(ph||'No number')+'</span></div><label class="pn-l">Message for the person<textarea id="pn-t" rows="4" maxlength="300">'+esc(pnDefault())+'</textarea></label><p class="pn-p">They get a notification with this number and your message, so they stop waiting. Your default message is set above the list in Phones.</p>'+
    '<div class="bd-btns"><button class="btn btn-ghost btn-sm" type="button" data-bd-x="1">Cancel</button><button class="btn btn-danger btn-sm" type="button" data-pn="1">Not verified</button></div>');
  b.addEventListener('click',function(e){if(!(e.target.dataset&&e.target.dataset.pn))return;
    uApi('admin_phone_reject',{p_who:who,p_note:$('#pn-t',b).value.trim(),p_flag:cc}).then(function(){b.shut();flash('Marked as not verified. The person was told.');return uApi('admin_phone_list')}).then(function(r){PT.ph=r||[];renderApp()},function(er){flash(fail(er),'err');renderApp()})});
}

/* ---------------- block dialog: what to block, a title, and a message with bold / colours / links ---------------- */
var BLOCK_TITLES=['Fraud','Abuse','Suspicious activity','Fake information','Spam','Payment dispute (chargeback)','Breaking the rules','Other'];
var BK_COLORS=[['#dc2626','Red'],['#ea580c','Orange'],['#16a34a','Green'],['#2563eb','Blue'],['#7c3aed','Purple'],['#475569','Grey']];
var BK_TAGS={B:'b',STRONG:'b',I:'i',EM:'i',U:'u',BR:'br',P:'p',DIV:'p',SPAN:'span',A:'a'};
function rgbHex(c){var m=/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i.exec(c||'');if(!m)return /^#[0-9a-f]{3,8}$/i.test(c||'')?c:'';return '#'+[m[1],m[2],m[3]].map(function(v){return ('0'+Math.min(255,+v).toString(16)).slice(-2)}).join('')}
function bkWalk(src,dst){
  for(var n=src.firstChild;n;n=n.nextSibling){
    if(n.nodeType===3){dst.appendChild(document.createTextNode(n.nodeValue.replace(/\u00a0/g,' ')));continue}
    if(n.nodeType!==1)continue;
    var t=BK_TAGS[n.tagName];
    if(!t){if(!/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED)$/.test(n.tagName))bkWalk(n,dst);continue}
    var e=document.createElement(t);
    if(t==='a'){var h=(n.getAttribute('href')||'').trim();if(!/^(https:\/\/[^\s"'<>]+|mailto:[^\s"'<>]+)$/i.test(h)){bkWalk(n,dst);continue}e.setAttribute('href',h)}
    if(t==='span'){var c=rgbHex(n.style&&n.style.color);if(c)e.style.color=c;else{bkWalk(n,dst);continue}}
    if(t!=='br')bkWalk(n,e);
    var oc=(t==='span'||t==='br')?'':rgbHex(n.style&&n.style.color);
    if(oc){var w=document.createElement('span');w.style.color=oc;w.appendChild(e);dst.appendChild(w)}else dst.appendChild(e);
  }
}
/* emails and https links typed as plain text become links (blue) */
function bkAutolink(root){
  var re=/(https:\/\/[^\s<]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g,list=[];
  (function w(n){for(var c=n.firstChild;c;c=c.nextSibling){if(c.nodeType===3)list.push(c);else if(c.nodeType===1&&c.tagName!=='A')w(c)}})(root);
  list.forEach(function(tn){
    var v=tn.nodeValue;if(!re.test(v)){re.lastIndex=0;return}re.lastIndex=0;
    var f=document.createDocumentFragment(),last=0,m;
    while((m=re.exec(v))){
      if(m.index>last)f.appendChild(document.createTextNode(v.slice(last,m.index)));
      var a=document.createElement('a'),u=m[0].replace(/[.,;:!?)]+$/,'');a.href=u.indexOf('@')>0&&u.indexOf('https://')!==0?'mailto:'+u:u;a.textContent=u;f.appendChild(a);
      last=m.index+u.length;re.lastIndex=last;
    }
    if(last<v.length)f.appendChild(document.createTextNode(v.slice(last)));
    tn.parentNode.replaceChild(f,tn);
  });
}
function bkClean(html){
  var d=new DOMParser().parseFromString('<body>'+html+'</body>','text/html'),box=document.createElement('div');
  bkWalk(d.body,box);bkAutolink(box);return box.innerHTML.trim();
}
function bkText(html){var d=document.createElement('div');d.innerHTML=bkClean(html);return (d.textContent||'').replace(/\s+/g,' ').trim()}
function blockDialog(x){
  return new Promise(function(res){
    var n=nameOf(x),b=document.createElement('div');b.className='md-back';
    var kinds=[['terminate','Terminate account','Cannot log in at all.'],['suspend','Suspend for some days','Cannot log in until the days pass.'],['points','Block Points only','Account works, Points are blocked.'],['orders','Block orders only','Account works, cannot place orders.']];
    b.innerHTML='<div class="md-box bk-box" role="dialog" aria-modal="true" aria-label="Block '+esc(n)+'">'+
      '<h3>Block '+esc(n)+'</h3>'+
      '<div class="bk-kinds" role="radiogroup" aria-label="What to block">'+kinds.map(function(k,i){return '<label class="bk-kind"><input type="radio" name="bk-k" value="'+k[0]+'"'+(i===0?' checked':'')+'><span><b>'+k[1]+'</b><small>'+k[2]+'</small></span></label>'}).join('')+'</div>'+
      '<label class="bk-days" hidden><span>For how many days?</span><input type="number" id="bk-days" min="1" max="3650" value="7"></label>'+
      '<label class="bk-f"><span>Title</span><select id="bk-title"><option value="">No reason (simple block, the person sees the normal message)</option>'+BLOCK_TITLES.map(function(t){return '<option>'+esc(t)+'</option>'}).join('')+'<option value="__own">Write my own title…</option></select></label>'+
      '<input class="bk-own" id="bk-own" type="text" maxlength="60" placeholder="Your own title" hidden>'+
      '<div class="bk-f"><span>Message the person will see</span>'+
      '<div class="bk-tools" role="toolbar" aria-label="Text style"><button type="button" data-c="bold" title="Bold"><b>B</b></button><button type="button" data-c="italic" title="Italic"><i>I</i></button><button type="button" data-c="underline" title="Underline"><u>U</u></button>'+
      '<span class="bk-sep"></span>'+BK_COLORS.map(function(c){return '<button type="button" class="bk-col" data-col="'+c[0]+'" title="'+c[1]+'" style="--c:'+c[0]+'"></button>'}).join('')+'<button type="button" data-c="removeFormat" title="Remove style">Aa</button>'+
      '<span class="bk-sep"></span><button type="button" data-link="1" title="Add a link or an email">Link</button></div>'+
      '<div class="bk-link" hidden><input type="text" id="bk-url" placeholder="https://example.com or name@email.com"><button type="button" class="btn btn-solid btn-sm" data-addlink="1">Add</button></div>'+
      '<div class="bk-ed" id="bk-ed" contenteditable="true" role="textbox" aria-multiline="true" data-ph="Write what happened and what the person can do. Emails and https links turn blue by themselves."></div></div>'+
      '<p class="bk-err" id="bk-err" role="alert"></p>'+
      '<div class="md-row"><button type="button" class="btn btn-ghost btn-sm" data-r="0">Cancel</button><button type="button" class="btn btn-solid btn-sm bk-go" data-r="1">Block</button></div></div>';
    var ed=$('#bk-ed',b),saved=null,err=$('#bk-err',b);
    function done(v){document.removeEventListener('keydown',key);b.remove();res(v)}
    function key(e){if(e.key==='Escape')done(null)}
    function kind(){return $('input[name=bk-k]:checked',b).value}
    function sync(){
      var k=kind();$('.bk-days',b).hidden=k!=='suspend';
      $('.bk-go',b).textContent=({terminate:'Terminate account',suspend:'Suspend',points:'Block Points',orders:'Block orders'})[k];
    }
    b.addEventListener('change',function(e){
      if(e.target.name==='bk-k')sync();
      if(e.target.id==='bk-title'){var o=e.target.value==='__own';$('#bk-own',b).hidden=!o;if(o)$('#bk-own',b).focus()}
    });
    ed.addEventListener('paste',function(e){e.preventDefault();var t=(e.clipboardData||window.clipboardData).getData('text/plain');document.execCommand('insertText',false,t)});
    function remember(){var s=getSelection();if(s.rangeCount&&ed.contains(s.anchorNode))saved=s.getRangeAt(0).cloneRange()}
    ed.addEventListener('keyup',remember);ed.addEventListener('mouseup',remember);ed.addEventListener('blur',remember);
    function restore(){ed.focus();if(saved){var s=getSelection();s.removeAllRanges();s.addRange(saved)}}
    b.addEventListener('mousedown',function(e){if(e.target.closest('.bk-tools button'))e.preventDefault()});
    b.addEventListener('click',function(e){
      var t=e.target;
      var cmd=t.closest('[data-c]');if(cmd){restore();document.execCommand('styleWithCSS',false,false);document.execCommand(cmd.dataset.c,false,null);remember();return}
      var col=t.closest('[data-col]');if(col){restore();document.execCommand('styleWithCSS',false,true);document.execCommand('foreColor',false,col.dataset.col);remember();return}
      if(t.closest('[data-link]')){remember();var l=$('.bk-link',b);l.hidden=!l.hidden;if(!l.hidden)$('#bk-url',b).focus();return}
      if(t.closest('[data-addlink]')){
        var u=$('#bk-url',b).value.trim();if(!u)return;
        if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u))u='mailto:'+u;else if(/^http:\/\//i.test(u))u=u.replace(/^http:/i,'https:');else if(!/^https:\/\//i.test(u))u='https://'+u;
        restore();var sel=getSelection();
        if(sel.isCollapsed){document.execCommand('insertHTML',false,'<a href="'+esc(u)+'">'+esc(u.replace(/^mailto:|^https:\/\//,''))+'</a>')}else document.execCommand('createLink',false,u);
        $('#bk-url',b).value='';$('.bk-link',b).hidden=true;remember();return}
      var r=t.dataset&&t.dataset.r;
      if(r==='0'||t===b){done(null);return}
      if(r==='1'){
        var k=kind(),ti=$('#bk-title',b).value,title=ti==='__own'?$('#bk-own',b).value.trim():ti,body=bkClean(ed.innerHTML),days=0;
        if(k==='suspend'){days=Math.round(+$('#bk-days',b).value);if(!(days>=1&&days<=3650)){err.textContent='Please type days from 1 to 3650.';return}}
        if(ti==='__own'&&!title){err.textContent='Please write the title, or pick one from the list.';return}
        var plain=bkText(body);
        if(body.length>2800){err.textContent='The message is too long. Please shorten it.';return}
        var html=(title?'<h4>'+esc(title)+'</h4>':'')+body;
        done({kind:k,days:days,html:html,simple:!title&&!plain});
      }
    });
    document.addEventListener('keydown',key);document.body.appendChild(b);sync();$('input[name=bk-k]',b).focus();
  });
}
var popEl=null;
function closePop(){if(popEl){popEl.remove();popEl=null}}
function pop(anchor,items,pick){
  closePop();
  var p=document.createElement('div');p.className='dd-pop';p.setAttribute('role','listbox');
  p.innerHTML=items.map(function(it,i){return '<button type="button" role="option" data-i="'+i+'" class="'+(it.on?'on':'')+(it.danger?' dg':'')+'">'+(it.dot?'<i class="dd-dot" style="background:'+it.dot+'"></i>':'')+esc(it.t)+'</button>'}).join('');
  document.body.appendChild(p);popEl=p;
  var r=anchor.getBoundingClientRect(),h=p.offsetHeight,w=Math.max(r.width,180),top=r.bottom+6;
  if(top+h>innerHeight-8)top=Math.max(8,r.top-h-6);
  p.style.minWidth=w+'px';p.style.top=top+'px';p.style.left=Math.min(Math.max(8,r.left),Math.max(8,innerWidth-w-8))+'px';
  p.addEventListener('click',function(e){var b=e.target.closest('button[data-i]');if(!b)return;var it=items[+b.dataset.i];closePop();pick(it.v)});
}
document.addEventListener('click',closePop);window.addEventListener('scroll',closePop,true);
document.addEventListener('keydown',function(e){if(e.key==='Escape')closePop()});
/* every <select data-dd> is drawn as a styled button with its own list, so no browser menu appears */
function enhance(root){
  $$('select[data-dd]',root).forEach(function(sel){
    if(sel.dataset.on)return;sel.dataset.on='1';sel.hidden=true;
    var btn=document.createElement('button');btn.type='button';btn.className='dd-btn';btn.disabled=sel.disabled;
    btn.setAttribute('aria-haspopup','listbox');btn.setAttribute('aria-label',sel.getAttribute('aria-label')||'Choose');
    function label(){var o=sel.options[sel.selectedIndex];btn.innerHTML='<span>'+(o&&o.dataset.dot?'<i class="dd-dot" style="background:'+o.dataset.dot+'"></i>':'')+esc(o?o.text:'')+'</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>'}
    label();sel.addEventListener('sk-sync',label);sel.parentNode.insertBefore(btn,sel.nextSibling);
    btn.addEventListener('click',function(e){e.stopPropagation();
      pop(btn,[].map.call(sel.options,function(o){return {v:o.value,t:o.text,dot:o.dataset.dot||'',on:o.value===sel.value}}),function(v){sel.value=v;label();sel.dispatchEvent(new Event('change',{bubbles:true}))})});
  });
}

/* ---------------- draft ---------------- */
var draft=null;
function loadDraft(){
  var d=store.get(SK.DRAFT_KEY);
  if(!d||typeof d!=='object')d=clone(window.SK_PUBLISHED||{});
  d.v=1;d.lists=d.lists&&typeof d.lists==='object'?d.lists:{};d.settings=d.settings&&typeof d.settings==='object'?d.settings:{};
  draft=d;save();
}
function save(){
  if(!store.put(SK.DRAFT_KEY,draft))flash('Could not save: browser storage is full or blocked.','err');
  else if(window.stReload)window.stReload();
}
function listOf(key){var L=draft.lists[key];return Array.isArray(L)?L:SK.rawList(key)}
function editList(key,fn){
  var L=draft.lists[key];if(!Array.isArray(L))L=draft.lists[key]=SK.rawList(key);
  fn(L);
  if(key==='about:a-steps')L.forEach(function(s,i){s.n=('0'+(i+1)).slice(-2)});
  save();
}
function setSetting(k,v){if(v===''||v==null)delete draft.settings[k];else draft.settings[k]=v;save()}
function nestSetting(group,k,v,keepIfTrue){
  var g=draft.settings[group]=draft.settings[group]||{};
  if(v===undefined)delete g[k];else g[k]=v;
  if(!Object.keys(g).length)delete draft.settings[group];save();
}
function snap(o){return JSON.stringify({lists:(o&&o.lists)||{},settings:(o&&o.settings)||{}})}
/* true while the saved draft differs from what visitors see and from the last file you downloaded */
function dirty(){var s=snap(draft);return s!==snap(window.SK_PUBLISHED)&&s!==store.get(LAST_KEY)}
function publish(){
  download('site-data.js','/* PUBLISHED site data. Made in the admin panel on '+new Date().toISOString().slice(0,10)+'. Replace the old site-data.js with this file. */\nwindow.SK_PUBLISHED='+JSON.stringify(draft,null,1)+';\n').then(function(ok){
    if(ok){logAct('publish',{},'Published website changes');store.put(LAST_KEY,snap(draft));flash('Saved site-data.js. Put it in your website folder in place of the old one and upload.')}
    else flash('Publish cancelled. Nothing was saved.','warn');
    renderApp();
  });
}

/* ---------------- what can be edited ---------------- */
var T=function(k,l,h){return {k:k,l:l,t:'text',h:h}};
var A=function(k,l){return {k:k,l:l,t:'area'}};
var COLS=[];
function col(page,id,label,fields,add,opt){COLS.push(Object.assign({page:page,id:id,label:label,fields:fields,add:add},opt||{}))}
col('Home','home:svc-list','Skills and services',[T('title','Name'),A('text','Short description'),{k:'icon',l:'Icon',t:'icon',page:'home'},T('link','Button link','A page (video.html), #contact or any web address'),T('label','Button text')],
  function(){return {key:'s'+uid(),title:'New skill',text:'One line about this skill.',icon:'code',link:'#contact',label:'Take a Look',added:true}},
  {note:'The number of items in this list is the number shown as "5+" across the site. Add one and every place that shows the count changes with it.'});
col('Home','home:skills-grid','Tools I reach for',[T('title','Group name'),T('note','Label (Daily, Often...)'),{k:'items',l:'Tools',t:'csv',h:'Separate with commas'},{k:'learning',l:'Mark as "learning now"',t:'bool'}],
  function(){return {title:'New group',note:'Often',items:['Tool one','Tool two']}});
col('Home','home:proj-grid','Projects (Work)',[T('title','Title'),A('text','Description'),{k:'tags',l:'Tags',t:'csv',h:'Separate with commas'},T('year','Year'),T('label','Small label'),{k:'wide',l:'Show as a wide card',t:'bool'},{k:'bg',l:'Card background (CSS, optional)',t:'raw'}],
  function(){return {title:'New project',text:'What it does, in one or two lines.',tags:['HTML','CSS'],year:String(new Date().getFullYear()),label:'example.com',bg:'linear-gradient(135deg,rgb(var(--deep)),rgb(var(--card-rgb)))'}});
col('Home','home:steps','How a project runs',[T('title','Title'),A('text','Description')],function(){return {title:'New step',text:'What happens in this step.'}});
col('Home','home:posts','Users Common Questions cards',[T('when','Small line (date, reading time)'),T('title','Title'),A('text','Text')],function(){return {when:'Nov 2026 · 3 min',title:'New card',text:'One line about it.'}});
[['graphics','Graphics page'],['video','Video page'],['code','Code page']].forEach(function(p){
  var pg=p[0],nm=p[1];
  col(nm,pg+':tools-grid','Tools',[T('name','Name'),T('level','Level (Daily, Often, Learning)'),{k:'v',l:'Skill level 0 to 100',t:'num'},A('text','What it is used for')],function(){return {name:'New tool',level:'Often',v:60,text:'What it is used for.'}});
  col(nm,pg+':svc-grid','Services',[{k:'icon',l:'Icon',t:'icon',page:pg},T('title','Name'),A('text','Description')],function(){return {icon:((D._icons||{})[pg]||['page'])[0],title:'New service',text:'One line about it.'}});
  col(nm,pg+':works','Samples',[T('title','Title'),T('kind','Small line (size, format)'),T('type','Group','Used by the filter tabs, e.g. logos, posters'),{k:'art',l:'Picture (SVG shapes, advanced)',t:'raw'}],
    function(){return {type:'',title:'New sample',kind:'Sample',art:'<rect class="a-bg" width="200" height="150"/><text class="a-ti" x="14" y="82" font-size="22">New sample</text>'}},{types:true});
  col(nm,pg+':steps','Process steps',[T('title','Title'),A('text','Description')],function(){return {title:'New step',text:'What happens in this step.'}});
});
col('About page','about:a-skills','Skill cards',[T('title','Name'),A('text','Description'),T('href','Link (page address, optional)')],function(){return {title:'New skill',text:'One line about this skill.',href:''}},{note:'Skills you add on the Home page appear here automatically.'});
col('About page','about:a-habits','Habit cards',[T('title','Title'),A('text','Description')],function(){return {title:'New habit',text:'One line about it.'}});
col('About page','about:a-steps','Timeline',[T('title','Title'),A('text','Description')],function(){return {n:'00',title:'New',text:'What happened.'}});

var TEXTS=[['lead','Intro paragraph (home)','area'],['badge','Experience badge (home)','text'],['statsTitle','Abilities title','text'],['statYearsValue','Stat 2 number','text'],['statYearsLabel','Stat 2 label','text'],['statGradeValue','Stat 3 number','text'],['statGradeLabel','Stat 3 label','text']];
var PAGES=[['about','About page','about.html'],['video','Video page','video.html'],['graphics','Graphics page','graphics.html'],['code','Code page','code.html'],['login','Login and sign-up page','login.html']];
var SECTIONS=[['stats','Abilities numbers'],['services','Services (skills list)'],['about','About card'],['skills','Tools I reach for'],['wyg','Fast to load / tidy hand-over'],['work','Projects (Work)'],['process','How a project runs'],['journal','Users Common Questions'],['contact','Feedback']];

/* ---------------- UI state ---------------- */
var ui={tab:(function(){try{var t=sessionStorage.getItem('sk_adm_tab');return t&&t!=='content'?(/^(pages|settings|publish)$/.test(t)?'live':t):'overview'}catch(e){return 'overview'}})(),col:'home:svc-list',edit:null,msg:null,pv:null,dev:'desktop'};
function flash(text,kind){ui.msg={text:text,kind:kind||'ok'};}
function barShow(m){var bar=document.querySelector('.ad-bar');if(!bar)return;var o=bar.querySelector('.ad-note');if(o)o.remove();o=document.createElement('div');o.className='ad-note '+m.kind;o.setAttribute('role','status');o.textContent=m.text;bar.appendChild(o);clearTimeout(barShow.t);barShow.t=setTimeout(function(){o.classList.add('out');setTimeout(function(){o.remove()},300)},4200)}
function msgHtml(){var m=ui.msg;ui.msg=null;if(m&&document.body.dataset.v!=='gate'){barShow(m);return ''}return m?'<p class="ad-msg '+m.kind+'" role="status">'+esc(m.text)+'</p>':''}
function rerender(){if(app.dataset.view==='app')renderApp()}


/* ---------------- views ---------------- */
var IMP={admin_block_user:'Blocked a user',admin_set_blocked:'Changed a user block',admin_unblock_orders:'Unblocked orders for a user',admin_points_block:'Blocked or unblocked Points',admin_points_block_reason:'Blocked Points with a message',admin_set_order:'Changed an order status',admin_delete_orders:'Deleted orders',admin_points_grant:'Gave points',admin_points_set:'Changed a Points rule',admin_points_bonus:'Gave extra codes',admin_set_perms:'Changed admin rights',admin_rank_set:'Changed an admin rank',admin_rank_defaults_set:'Changed default rights',admin_set_admin:'Made or removed an admin',admin_delete_user:'Deleted a user',admin_code_new:'Made a new admin code',admin_transfer_owner:'Started an ownership handover',admin_cancel_handover:'Cancelled the ownership handover',admin_live_set:'Changed Website control',admin_notify_create:'Sent a notification',admin_set_app_config:'Changed the app settings',admin_set_role:'Changed a user role',admin_kick:'Logged a user out',admin_store_delete:'Removed an app',admin_delete_feedback:'Deleted feedback'};
/* a short, safe description of who or what a change was about (names, never codes or messages) */
function whoName(id){id=String(id||'');var f=function(L){var r=(L||[]).filter(function(x){return String(x.id)===id})[0];return r&&(r.name||r.display_name||r.email||r.username)};
  return f(typeof U!=='undefined'&&U.list)||f(typeof ACC!=='undefined'&&ACC.list)||(id?'ID '+id.slice(0,8):'')}
function logAct(fn,body,label){
  try{var b=body||{},bits=[],who=b.uid||b.p_uid||b.p_user||b.p_to;if(who)bits.push(whoName(who));
    ['p_kind','p_rank','p_k','p_days','p_n','p_key','flag','p_ok','p_status'].forEach(function(k){if(b[k]!==undefined&&b[k]!==null&&typeof b[k]!=='object')bits.push(k.replace(/^p_/,'')+': '+String(b[k]).slice(0,30))});
    if(b.p_perms&&b.p_perms.length!==undefined)bits.push(b.p_perms.length+' rights');
    if(b.p_ids&&b.p_ids.length!==undefined)bits.push(b.p_ids.length+' item(s)');
    if(b.p_id!==undefined&&typeof b.p_id!=='object')bits.push('#'+b.p_id);
    var S=window.skUser;if(!S)return;S.token().then(function(t){if(t)S.api('/rest/v1/rpc/admin_log',{method:'POST',token:t,body:{p_action:label||IMP[fn]||fn,p_detail:bits.filter(Boolean).join(' · ')}}).catch(function(){})}).catch(function(){})}catch(e){}
}
function uApi(fn,body){var S=window.skUser;if(!S)return Promise.reject({status:0,message:'nosupabase'});
  return S.token().then(function(t){if(!t)throw {status:401,message:'noauth'};return S.api('/rest/v1/rpc/'+fn,{method:'POST',token:t,body:body||{}})}).then(function(r){if(IMP[fn])logAct(fn,body);return r})}
/* tell the server this admin is here (it keeps "last online") */
var PINGT=0;function pingAdmin(){if(PINGT||!ME||ME.review||ME.limited)return;var go=function(){if(document.hidden||!ME||ME.review)return;uApi('admin_ping').catch(function(){})};go();PINGT=setInterval(go,60000)}
function gate(){document.body.dataset.v='gate'}
/* a look-only session: one minute, then it ends by itself and the code is used up */
function reviewInfo(){try{var x=JSON.parse(localStorage.getItem('sk_sess')||'null');return x&&x.rv&&x.rv>Date.now()?{until:x.rv,code:x.rc}:null}catch(e){return null}}
var RVT=0;
function watchReview(rv){
  clearInterval(RVT);
  RVT=setInterval(function(){
    var left=Math.max(0,Math.ceil((rv.until-Date.now())/1000)),el=document.getElementById('rv-left');
    if(el)el.textContent=Math.floor(left/60)+':'+('0'+left%60).slice(-2);
    if(left<=0){clearInterval(RVT);EXPCODE=rv.code||'';expire('Your look-only visit has ended.')}
  },500);
}
function view(){
  acts.innerHTML='';gate();closeStage();
  if(!loggedIn()){loginView();return}
  if(!draft)loadDraft();
  var rv=reviewInfo();
  if(rv){ME={review:true,is_owner:false,name:'Admin',perms:[],email:''};watchReview(rv);app.dataset.view='app';document.body.dataset.v='app';renderApp();
    uApi('admin_whoami').then(function(me){if(me&&me.review){ME=me;renderApp()}else expire()},function(){expire()});return}
  ME=ME||{is_owner:false,name:'Admin',email:null,limited:true,perms:[]};
  app.dataset.view='app';document.body.dataset.v='app';renderApp();
  uApi('admin_whoami').then(function(me){ME=me;uApi('reset_my_access').then(function(x){RS.acc=x;renderApp()},function(){RS.acc=null});if(me&&me.is_owner&&ACC.state==='idle')loadAcc();renderApp();if(!me||!me.review)loadProfile()},function(e){if(!e||e.status===401||e.status===403||/noauth|not allowed/i.test((e&&e.message)||''))expire()});
}

/* ---------------- login: first screen, then the admin code (the owner adds Google) ---------------- */
function fnCall(body){
  var C=window.SK_CFG||{};
  if(!(C.url&&C.anon))return Promise.reject(new Error('The server is not connected.'));
  return fetch(C.url.replace(/\/+$/,'')+'/functions/v1/admin-access',{method:'POST',headers:{'Content-Type':'application/json',apikey:C.anon,Authorization:'Bearer '+C.anon},body:JSON.stringify(body)}).then(function(r){
    if(r.status===404)throw new Error('The login function is not installed yet. Follow the setup notes.');
    return r.json().catch(function(){return {}})},function(){throw new Error('Cannot reach the server. Check your connection.')});
}
function loginView(){
  app.dataset.view='login';app.dataset.shell='';brand('SkillsKnowledge','');
  app.innerHTML='<div class="ad-card ad-narrow"><h1>LOGIN</h1><p>Enter the email, username and password.</p>'+
   '<form class="ad-form" id="login-form" method="post" action="#" novalidate>'+
   '<label class="f">Email<input type="email" id="a-email" name="email" autocomplete="username" inputmode="email" autocapitalize="off" spellcheck="false"></label>'+
   '<label class="f">Username<input type="text" id="a-user" name="username" autocomplete="off" autocapitalize="off" spellcheck="false"></label>'+
   '<label class="f">Password<input type="password" id="a-pw" name="password" autocomplete="current-password"></label>'+
   '<p class="ad-msg err" id="a-err" role="alert" hidden></p>'+
   '<button class="ad-black" type="submit" id="a-go"><span>Log in</span></button></form></div><div id="code-slot"></div>';
  var f=$('#login-form'),err=$('#a-err');
  function bad(t){err.textContent=t;err.hidden=false}
  if(LOGIN_MSG){bad(LOGIN_MSG);LOGIN_MSG=''}
  f.addEventListener('submit',function(e){
    e.preventDefault();err.hidden=true;
    var em=$('#a-email').value,us=$('#a-user').value,pw=$('#a-pw').value;
    if(!em.trim()||!us.trim()||!pw)return bad('Please fill in email, username and password.');
    var go=$('#a-go');go.disabled=true;go.lastChild.textContent='Checking…';
    fnCall({action:'gate',email:em,username:us,password:pw}).then(function(j){
      go.disabled=false;go.lastChild.textContent='Log in';
      if(j&&j.ok&&j.token){GT=j.token;f.classList.add('ad-done');[].forEach.call(f.querySelectorAll('input'),function(i){i.readOnly=true});go.hidden=true;codeCard();return}
      bad(j&&j.code==='locked'?'Too many tries. Please wait 15 minutes.':j&&j.code==='nogate'?'The login is not set up yet. Follow the setup notes.':'Those details do not match.');
    },function(er){go.disabled=false;go.lastChild.textContent='Log in';bad(er.message)});
  });
}
/* ---------------- the admin code card (slides in under the first screen) ---------------- */
var RIGHTS=[
 ['analysis','Analysis','See visitor numbers, page views, countries and trends. Read only: nothing can be changed here.'],
 ['orders','Orders','See every order and payment, and change an order\'s status (approve, reject, complete).'],
 ['points','Points','See all points and referral codes, give or remove points, block or unblock a code, and refresh the exchange rate.'],
 ['notify','Notifications','Write notifications that every user sees on the website, and delete them again.'],
 ['feedback','Feedback','Read feedback and complaints, reply to them and delete them.'],
 ['content','Content','Edit the website lists (skills, projects, journal and similar) as a draft and open Publish to send them live.'],
 ['pages','Pages and sections','Switch website pages and sections on or off, change the website texts and the skills count, and open Publish.'],
 ['app','App','Control the live mobile app: sections, banners and maintenance mode.'],
 ['store','Apps','Add, edit and remove apps on the apps page, upload APK files and logos.'],
 ['users','Users','See every user and who is online. Look only: nothing about a user can be changed with this right.'],
 ['activity','Admin activity','See when other admins were last online and what important changes they made. Every admin always sees their own history, with or without this right.'],
 ['umanage','User management','Block or unblock accounts, confirm emails and phone numbers, change roles, close appeals and delete users. Cannot make or remove admins.']];
var RCAP={vadmin:['analysis','pages','content'],sadmin:['analysis','orders','feedback','content','pages','app','store','users'],aadmin:['analysis','orders','points','notify','feedback','content','pages','app','store','users','umanage']};
function rightName(k){var r=RIGHTS.filter(function(x){return x[0]===k})[0];return r?r[1]:k}
function dtFmt(d){try{return new Date(d).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})}catch(e){return ''}}
function wait(ms){return new Promise(function(r){setTimeout(r,ms)})}
var CK='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7"/></svg>';
var EXPCODE='';            /* the code of a look-only session that ended by itself (kept in memory only) */
var LOCK_ICON='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="9.5" rx="2.4"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/><circle cx="12" cy="15.2" r="1.2"/></svg>';
/* the admin code stage: a full black screen with big white writing. Nothing here can be reached without the first screen. */
function codeCard(){
  var slot=$('#code-slot');if(!slot)return;
  closeStage();
  slot.innerHTML='<div class="vf" role="dialog" aria-modal="true" aria-label="Admin verification"><header class="vf-top"><b>SK</b><span>Admin verification</span><button type="button" class="vf-back" id="vf-back">Back to login</button></header>'+
    '<main class="vf-main"><div class="vf-body" id="cc-body"></div></main><footer class="vf-foot"><i></i>Secure connection <em>·</em> every try is checked by the server</footer></div>';
  document.body.classList.add('vf-on');
  var body=$('#cc-body'),lastCode='';
  $('#vf-back').addEventListener('click',function(){GT=null;LOGIN_MSG='';loginView()});
  function put(html){body.classList.remove('vf-in');void body.offsetWidth;body.innerHTML=html;body.classList.add('vf-in')}
  function timeout(){GT=null;LOGIN_MSG='That step timed out. Please log in again.';loginView()}
  /* the working screen is plain: one spinner. What is shown is the server's real answer; only the moment it appears is varied.
     Twenty timing patterns [wait in ms, checked twice]: some are instant, some wait, some show a second round. A wrong code always waits longer. */
  var PAT=[[0,0],[0,0],[150,0],[300,0],[450,0],[600,0],[800,0],[1000,0],[1250,0],[1500,0],[1800,0],[2200,0],[2700,0],[3300,0],[500,1],[800,1],[1200,1],[1600,1],[2200,1],[3000,1]];
  function proc(res,h,sub,opt){
    opt=opt||{};
    put('<div class="vf-spin" aria-hidden="true"></div><h1 id="vf-h"></h1><p class="vf-sub" id="vf-s"></p>');
    var H=$('#vf-h',body),S=$('#vf-s',body),pat=PAT[Math.floor(Math.random()*PAT.length)],k=opt.scale||1,t0=Date.now(),out=null;
    H.textContent=h;S.textContent=sub||'Please wait';
    return res.then(function(v){out=v},function(er){out={ok:false,code:'net',message:er&&er.message}}).then(function(){
      var bad=out&&out.code==='bad';
      return wait(Math.max(0,pat[0]*k+(bad?(opt.badExtra||0):0)-(Date.now()-t0)))
    }).then(function(){
      if(pat[1]&&out&&out.code!=='net'){H.textContent=h+' again';S.textContent='One more moment';return wait(Math.max(400,pat[0]*k*.8))}
    }).then(function(){return out});
  }
  function enter(msg){
    put('<p class="vf-eye">Step 2 of 2</p><h1>Enter your admin code</h1><p class="vf-sub">The first step is done. Type the 15 letters and numbers of your own code. It is hidden while you type, and pasting is not allowed.</p>'+
      '<form id="cc-form" class="vf-code-wrap" novalidate autocomplete="off"><input type="password" id="cc-in" name="sk-code-'+Math.random().toString(36).slice(2,8)+'" class="vf-code" autocomplete="off" data-lpignore="true" data-1p-ignore="true" autocapitalize="characters" spellcheck="false" maxlength="15" aria-label="Admin code">'+
      '<p class="vf-err" id="cc-err" role="alert"'+(msg?'':' hidden')+'>'+esc(msg||'')+'</p>'+
      '<div class="vf-row"><button class="vf-btn" type="submit"><span>Verify</span></button><button class="vf-link" type="button" id="cc-forgot">Forgot your code?</button></div></form>');
    var inp=$('#cc-in',body),prev='';inp.focus({preventScroll:true});
    /* typing only: no paste, drop, cut, copy or drag, and no sudden jump of several characters at once (auto-fill) */
    ['paste','drop','cut','copy','dragstart','contextmenu'].forEach(function(n){inp.addEventListener(n,function(e){e.preventDefault()})});
    inp.addEventListener('beforeinput',function(e){if(/^insertFrom(Paste|Drop|Yank)|^insertReplacementText$/.test(e.inputType||''))e.preventDefault()});
    inp.addEventListener('keydown',function(e){if((e.ctrlKey||e.metaKey)&&/^[vxc]$/i.test(e.key)||(e.shiftKey&&e.key==='Insert'))e.preventDefault()});
    inp.addEventListener('input',function(){var v=inp.value.replace(/[^A-Za-z0-9]/g,'').slice(0,15);if(v.length-prev.length>1)v=prev;inp.value=v;prev=v});
    $('#cc-forgot',body).addEventListener('click',recover);
    $('#cc-form',body).addEventListener('submit',function(e){
      e.preventDefault();var code=inp.value.replace(/[^A-Za-z0-9]/g,'');
      if(code.length!==15&&code.length!==8){var er=$('#cc-err',body);er.textContent='Enter the 15 letters and numbers of your code.';er.hidden=false;return}
      check(code);
    });
  }
  function check(code){
    lastCode=code;
    if(EXPCODE&&code===EXPCODE){
      proc(wait(300).then(function(){return {ok:true}}),'Checking','Verifying your code').then(function(){
        put('<div class="vf-ic">'+LOCK_ICON+'</div><h1>This code has expired</h1><p class="vf-sub">Your account is under recovery. Once your account is verified we will send you a notification in your home site profile.</p><div class="vf-row"><button class="vf-btn" type="button" id="cc-bk"><span>Back to login</span></button></div>');
        $('#cc-bk',body).addEventListener('click',function(){GT=null;LOGIN_MSG='';loginView()});
      });return;
    }
    /* the code is sent exactly as typed (letters keep their case); if that is wrong and it had lowercase letters, the capital version is tried once for old codes */
    var tryUp=code!==code.toUpperCase();
    proc(fnCall({action:'code',token:GT,code:code}).then(function(j){return (j&&j.ok===false&&j.code!=='locked'&&j.code!=='pass'&&j.code!=='net'&&tryUp)?fnCall({action:'code',token:GT,code:code.toUpperCase()}):j}),'Checking','Verifying your code',{badExtra:1800}).then(function(j){
      if(!j||j.code==='net')return enter((j&&j.message)||'The server could not be reached.');
      if(!j.ok){
        if(j.code==='pass')return timeout();
        return enter(j.code==='locked'?'Too many tries. Please wait 15 minutes.':'Code is wrong.'+(j.code&&j.code!=='bad'?' (reason: '+String(j.code).slice(0,30)+(j.message?', '+String(j.message).slice(0,160):'')+')':''));
      }
      if(j.is_owner){
        put('<div class="vf-ic">'+LOCK_ICON+'</div><h1>One more check</h1><p class="vf-sub">A Google window opened. Choose the owner account there.</p><div class="vf-bar vf-wait"><i></i></div>');
        googleStep(code,function(m){enter(m)},function(){},function(){});
      }else who(j);
    });
  }
  /* the account that was found: email and username only, read only */
  function who(j){
    var p=j.preview||{};
    put('<p class="vf-eye">Almost there</p><h1>Is this you?</h1><p class="vf-sub">This code belongs to the account below.</p>'+
      '<div class="vf-rows"><div class="vf-r"><span>Email</span><b>'+esc(p.email||'')+'</b></div><div class="vf-r"><span>Username</span><b>'+esc(p.username?'@'+p.username:'Not set')+'</b></div></div>'+
      (j.review?'<p class="vf-warn">This account is being checked. You can look around for one minute, but nothing can be opened or changed.</p>':'<p class="vf-note">These details are read only.</p>')+
      '<div class="vf-row"><button class="vf-btn" type="button" id="cc-yes"><span>Yes, it is me</span></button><button class="vf-ghost" type="button" id="cc-no"><span>No, it is not me</span></button></div>');
    $('#cc-yes',body).addEventListener('click',function(){
      proc(fnCall({action:'confirm',ticket:j.ticket,yes:true}),'Signing you in','Please wait',{scale:.4}).then(function(k){
        if(k&&k.ok&&k.session){if(k.review)EXPCODE='';signedIn(k.session,'code',k.review?lastCode:null);return}
        if(k&&k.code==='ticket')return timeout();
        enter('Something went wrong. Please try again.');
      });
    });
    $('#cc-no',body).addEventListener('click',function(){
      proc(fnCall({action:'confirm',ticket:j.ticket,yes:false}),'Locking this account','Please wait',{scale:.4}).then(function(){
        GT=null;
        put('<div class="vf-ic bad">'+LOCK_ICON+'</div><h1>Account locked</h1><p class="vf-sub">That code now belongs to a locked account and has been changed. Whoever owns that account needs a new code from the owner.</p><div class="vf-row"><button class="vf-btn" type="button" id="cc-back"><span>Back to login</span></button></div>');
        $('#cc-back',body).addEventListener('click',function(){LOGIN_MSG='';loginView()});
      });
    });
  }
  /* forgot the code: the admin gives what he knows and is only told that it is being processed */
  function recover(){
    put('<p class="vf-eye">Recovery</p><h1>Recover your code</h1><p class="vf-sub">Tell us what you know about your account. The more of it is right, the faster it is checked.</p>'+
      '<form id="cc-rf" novalidate><div class="vf-grid"><label class="vf-f">Email<input type="email" id="cc-em" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="you@example.com"></label>'+
      '<label class="vf-f">Username<input type="text" id="cc-un" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Your username"></label>'+
      '<label class="vf-f vf-wide">Last login, about when<input type="text" id="cc-ll" autocomplete="off" maxlength="80" placeholder="For example: last week, around 12 November"></label></div>'+
      '<p class="vf-lab">Which rights do you think you have?</p><div class="vf-chips">'+RIGHTS.map(function(r){return '<label class="vf-chip"><input type="checkbox" value="'+r[0]+'"><span>'+esc(r[1])+'</span></label>'}).join('')+'</div>'+
      '<p class="vf-err" id="cc-err" role="alert" hidden></p>'+
      '<div class="vf-row"><button class="vf-btn" type="submit"><span>Send request</span></button><button class="vf-link" type="button" id="cc-bk">Back</button></div></form>');
    $('#cc-em',body).focus({preventScroll:true});$('#cc-bk',body).addEventListener('click',function(){enter()});
    $('#cc-rf',body).addEventListener('submit',function(e){
      e.preventDefault();var em=$('#cc-em',body).value.trim(),er=$('#cc-err',body);
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)){er.textContent='Enter a valid email address.';er.hidden=false;return}
      var us=$('#cc-un',body).value.trim().replace(/^@/,''),ll=$('#cc-ll',body).value.trim(),rs=[].map.call(body.querySelectorAll('.vf-chip input:checked'),function(i){return i.value});
      proc(fnCall({action:'recover',token:GT,email:em,username:us,last_login:ll,rights:rs}),'Sending','Please wait',{scale:.4}).then(function(j){
        if(!j||j.code==='net')return enter((j&&j.message)||'The server could not be reached.');
        if(j.code==='pass')return timeout();
        if(j.code==='locked')return enter('Too many requests. Please try again later.');
        put('<div class="vf-ic ok">'+CK+'</div><h1>Recovery is under processing</h1><p class="vf-sub">Your request is being processed. This can take a little time. Please wait, then try your new code.</p><div class="vf-row"><button class="vf-btn" type="button" id="cc-bk2"><span>Back</span></button></div>');
        $('#cc-bk2',body).addEventListener('click',function(){enter()});
      });
    });
  }
  enter();
}
function closeStage(){document.body.classList.remove('vf-on');var v=document.querySelector('.vf');if(v)v.remove()}

/* store a new sign-in and open the panel */
function signedIn(s,provider,reviewCode){
  try{localStorage.setItem('sk_sess',JSON.stringify({access:s.access_token,refresh:s.refresh_token,exp:Date.now()+(s.expires_in||3600)*1000,provider:provider,rv:reviewCode?Date.now()+60000:0,rc:reviewCode||''}))}catch(e){}
  GT=null;startSession();draft=null;
  U.state='idle';A.state='idle';O.state='idle';F.state='idle';PT.state='idle';NT.state='idle';APP_CFG.state='idle';ST.state='idle';ST.cur=null;ACC.state='idle';ME=null;RS.state='idle';RS.acc=null;RS.pv={};RS.admins=null;ui.tab='overview';
  if(window.skUser&&window.skUser.get)window.skUser.get(true);
  view();
}
/* owner only: a Google window proves the owner account, then the server checks the code for that account */
function googleStep(code,bad,busy,close){
  var C=window.SK_CFG||{};
  if(!(C.url&&C.anon)){busy(false);return bad('The server is not connected.')}
  var back=location.origin+location.pathname.replace(/[^\/]*$/,'')+'admin-verify.html';
  var w=window.open(C.url.replace(/\/+$/,'')+'/auth/v1/authorize?provider=google&prompt=select_account&redirect_to='+encodeURIComponent(back),'sk-verify','width=480,height=660');
  if(!w){busy(false);return bad('The window was blocked. Allow pop-ups for this page and press Verify again.')}
  var done=false,bc=null;
  try{localStorage.setItem('sk_vpend',String(Date.now()))}catch(x){}
  try{bc=new BroadcastChannel('sk-admin-verify');bc.onmessage=function(m){if(m.data&&m.data.type==='sk-admin-verify')finish(m.data)}}catch(x){}
  var timer=setInterval(function(){if(w.closed&&!done){end();busy(false);bad('The Google window closed before it finished. Press Verify to try again.')}},900);
  function end(){clearInterval(timer);window.removeEventListener('message',onMsg);try{localStorage.removeItem('sk_vpend')}catch(x){}try{bc&&bc.close()}catch(x){}}
  function onMsg(e){if(e.origin!==location.origin||e.source!==w||!e.data||e.data.type!=='sk-admin-verify')return;finish(e.data)}
  function finish(d){
    if(done)return;done=true;end();try{w.close()}catch(x){}
    if(!d||!d.access){busy(false);return bad('Google sign-in did not finish. Please try again.')}
    fetch(C.url.replace(/\/+$/,'')+'/rest/v1/rpc/admin_owner_enter',{method:'POST',headers:{apikey:C.anon,Authorization:'Bearer '+d.access,'Content-Type':'application/json'},body:JSON.stringify({p_token:GT,p_code:code})}).then(function(r){return r.json().catch(function(){return {}})}).then(function(j){
      if(j&&j.ok){signedIn({access_token:d.access,refresh_token:d.refresh,expires_in:+d.expires_in||3600},'google');close();return}
      busy(false);
      var c=j&&j.code;
      bad(c==='notowner'?'That Google account is not the owner account.':c==='locked'?'Too many wrong codes. Please wait 15 minutes.':c==='pass'?'That step timed out. Close this window and log in again.':'That code does not belong to this Google account.');
    },function(){busy(false);bad('Cannot reach the server. Check your connection.')});
  }
  window.addEventListener('message',onMsg);
}


/* ---------------- logged-in app ---------------- */
var NAVI={"fees": "<path d=\"M12 3v18M16.5 7.5c-.8-1.4-2.4-2-4.5-2-2.6 0-4 1.1-4 2.8 0 4 9 1.7 9 6 0 1.8-1.6 3-4.5 3-2.3 0-4-.8-4.8-2.4\"/>","activity": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/>","store": "<rect x=\"3\" y=\"3\" width=\"7\" height=\"7\" rx=\"2\"/><rect x=\"14\" y=\"3\" width=\"7\" height=\"7\" rx=\"2\"/><rect x=\"3\" y=\"14\" width=\"7\" height=\"7\" rx=\"2\"/><rect x=\"14\" y=\"14\" width=\"7\" height=\"7\" rx=\"2\"/>", "notify": "<path d=\"M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z\"/><path d=\"M10 20.5a2 2 0 0 0 4 0\"/>", "app": "<rect x=\"7\" y=\"2\" width=\"10\" height=\"20\" rx=\"2\"/><path d=\"M11 18h2\"/>", "analysis": "<path d=\"M4 20V10M10 20V4M16 20v-8M22 20H2\"/>", "feedback": "<path d=\"M4 4h16v12H8l-4 4z\"/>", "points": "<path d=\"M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z\"/>", "orders": "<path d=\"M6 3h12l2 5v12H4V8z\"/><path d=\"M4 8h16M9 12h6\"/>", "users": "<circle cx=\"9\" cy=\"8\" r=\"3.2\"/><path d=\"M3 20c0-3.6 2.7-6 6-6s6 2.4 6 6\"/><circle cx=\"17\" cy=\"9\" r=\"2.6\"/><path d=\"M16 14.2c3 .1 5 2 5 5.3\"/>", "overview": "<path d=\"M3 11l9-8 9 8v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z\"/>", "content": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"6\" rx=\"1\"/><rect x=\"3\" y=\"14\" width=\"18\" height=\"6\" rx=\"1\"/>", "pages": "<path d=\"M6 3h8l4 4v14H6z\"/><path d=\"M14 3v4h4\"/>", "settings": "<circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2\"/>", "publish": "<path d=\"M12 16V4M7 9l5-5 5 5M4 20h16\"/>", "security": "<rect x=\"5\" y=\"11\" width=\"14\" height=\"9\" rx=\"2\"/><path d=\"M8 11V8a4 4 0 018 0v3\"/>", "admins": "<path d=\"M12 3l8 3v5c0 5-3.4 8.4-8 10-4.6-1.6-8-5-8-10V6z\"/><path d=\"M8.6 12.2l2.4 2.4 4.4-4.8\"/>"};

/* ---------------- users (needs Supabase + supabase-admin.sql and supabase-owner.sql) ---------------- */
var U={state:'idle',list:[],q:'',open:null,err:'',who:'all',st:'all',sort:'new'};
function sortSel(id,cur,opts,label){return '<select id="'+id+'" data-dd aria-label="'+label+'">'+opts.map(function(o){return '<option value="'+o[0]+'"'+(cur===o[0]?' selected':'')+'>'+o[1]+'</option>'}).join('')+'</select>'}
function cmpDate(k,dir){return function(a,b){var x=new Date(a[k]||0).getTime(),y=new Date(b[k]||0).getTime();return dir==='old'?x-y:y-x}}
function loadUsers(){
  U.state='loading';renderApp();
  var done=false,timer=setTimeout(function(){if(done)return;done=true;U.state='error';U.err='The server did not answer. Run supabase-owner.sql, then refresh this page (Ctrl+Shift+R).';renderApp()},12000);
  uApi('admin_list_users').then(function(r){return uMeta(r)}).then(function(r){if(done)return;done=true;clearTimeout(timer);U.list=r||[];U.state='ready';renderApp()},function(e){
    if(done)return;done=true;clearTimeout(timer);
    U.state=e.message==='noauth'?'noauth':(e.status===404?'nosql':(e.status===401||e.status===403||/not allowed/i.test(e.message)?'notadmin':'error'));U.err=(e.message||'')+(e.status?' ('+e.status+')':'');renderApp()});
}
function uMeta(r){return uApi('admin_users_meta').then(function(m){var by={};(m||[]).forEach(function(x){by[x.id]=x});(r||[]).forEach(function(x){var y=by[x.id];if(y){x.photo=y.photo||'';x.provider=y.provider||x.provider}});return r},function(){return r})}
function provOf(p){p=String(p||'').toLowerCase();return p==='google'?['Google','g']:(p==='azure'||p==='microsoft')?['Microsoft','m']:['Skaiya','s']}
var PVI={g:'<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.2C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.5-.8-3-.8-4.6s.3-3.1.8-4.6l-7.9-6.2C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.2z"/><path fill="#34A853" d="M24 48c6.3 0 11.7-2.1 15.6-5.7l-7.5-5.8c-2.1 1.4-4.8 2.3-8.1 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.2C6.5 42.6 14.6 48 24 48z"/></svg>',
 m:'<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#F25022" d="M1 1h10.5v10.5H1z"/><path fill="#7FBA00" d="M12.5 1H23v10.5H12.5z"/><path fill="#00A4EF" d="M1 12.5h10.5V23H1z"/><path fill="#FFB900" d="M12.5 12.5H23V23H12.5z"/></svg>',
 s:'<svg aria-hidden="true" viewBox="0 0 2452 1032"><defs><linearGradient id="skgv" x1="0" y1="0" x2="2452" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ff4fa3"/><stop offset=".33" stop-color="#9b5cff"/><stop offset=".66" stop-color="#1fb6ff"/><stop offset="1" stop-color="#7fe0ff"/></linearGradient></defs><path fill="url(#skgv)" fill-rule="evenodd" d="M212 990C207 993 212 997 216 1002C219 1006 219 1010 234 1015C248 1019 267 1028 304 1031C340 1033 412 1033 455 1031C497 1028 513 1026 557 1015C600 1003 672 981 717 963C761 945 774 936 825 907C875 877 973 815 1022 787C1070 759 1092 749 1114 739C1136 729 1127 730 1154 727C1180 723 1238 717 1273 719C1307 720 1335 728 1361 735C1387 741 1368 724 1429 759C1489 793 1665 908 1722 943C1778 977 1742 956 1770 967C1797 977 1845 996 1886 1007C1927 1017 1975 1027 2016 1031C2056 1035 2095 1033 2127 1031C2158 1029 2186 1024 2205 1019C2223 1014 2233 1005 2239 1001C2244 996 2240 992 2239 990C2237 987 2255 987 2229 984C2202 980 2123 977 2078 968C2032 958 1996 946 1954 928C1911 910 1894 907 1822 860C1749 812 1585 686 1521 644C1456 601 1459 613 1437 604C1415 594 1417 593 1389 588C1361 582 1297 574 1269 572C1240 569 1241 570 1218 572C1194 574 1156 576 1126 584C1095 591 1068 600 1034 616C1000 631 986 634 922 676C857 717 703 826 645 864C586 902 595 892 569 904C543 916 524 924 489 936C453 947 397 964 357 972C316 979 270 977 246 980C221 983 217 986 212 990ZM108 910C80 921 111 922 118 927C125 931 122 934 150 935C177 935 249 933 281 931C312 928 308 927 337 919C365 910 417 893 453 879C489 864 519 849 553 831C586 812 581 822 653 767C724 711 915 549 982 499C1048 448 1030 473 1054 463C1077 453 1098 445 1122 439C1145 433 1170 429 1194 427C1217 425 1231 423 1261 427C1290 431 1333 438 1369 451C1405 463 1408 453 1477 503C1545 553 1716 701 1778 751C1839 800 1816 781 1846 799C1875 817 1914 841 1954 859C1993 877 2044 895 2082 907C2120 919 2146 926 2182 931C2217 935 2273 935 2297 935C2320 935 2314 934 2321 931C2328 928 2338 921 2339 917C2339 912 2351 912 2325 904C2298 895 2222 878 2182 864C2141 849 2112 832 2082 816C2052 800 2037 793 2002 768C1966 742 1937 723 1869 664C1801 604 1657 465 1594 412C1530 358 1529 364 1489 344C1448 324 1391 302 1353 292C1315 281 1288 282 1261 280C1233 278 1215 277 1186 280C1156 282 1112 288 1082 296C1052 303 1032 312 1006 324C980 335 956 345 926 364C895 382 876 391 825 436C773 480 678 578 618 632C558 685 499 729 465 756C430 782 439 775 409 792C379 808 335 836 285 856C234 875 135 898 108 910ZM0 856C-25 869 -3 867 0 871C3 874 0 879 22 879C44 878 107 872 137 867C166 861 173 858 201 847C228 835 271 815 301 799C331 783 352 770 381 751C409 731 405 749 474 683C542 616 715 425 793 351C870 276 899 262 938 235C976 207 997 199 1026 187C1054 174 1071 165 1110 159C1148 152 1221 147 1257 147C1292 146 1294 149 1321 155C1347 161 1389 173 1417 183C1444 193 1449 191 1485 215C1520 238 1567 264 1630 323C1692 381 1799 504 1860 566C1920 628 1953 661 1993 695C2032 728 2063 745 2098 767C2132 788 2169 807 2202 823C2234 838 2258 849 2294 859C2329 868 2387 877 2414 879C2440 880 2444 870 2451 867C2457 863 2463 866 2451 860C2438 853 2402 841 2374 828C2345 814 2327 810 2282 780C2236 749 2144 680 2101 643C2057 606 2066 612 2019 558C1972 503 1872 377 1819 317C1765 256 1730 226 1698 196C1665 165 1650 154 1625 136C1599 117 1576 100 1545 84C1513 67 1465 47 1437 36C1408 24 1401 22 1373 16C1344 10 1305 2 1267 0C1228 -2 1180 0 1142 4C1103 8 1073 14 1034 28C994 41 940 66 906 84C872 101 857 112 830 132C802 152 764 183 741 204C718 224 740 198 692 253C643 308 511 467 452 534C393 600 387 609 338 652C288 694 209 754 153 788C96 822 25 842 0 856Z"/></svg>'};
function provTag(p){var v=provOf(p);return '<span class="pv pv-'+v[1]+'" title="Signed in with '+v[0]+'" role="img" aria-label="'+v[0]+'">'+PVI[v[1]]+'</span>'}
function loadUsersQuiet(){return uApi('admin_list_users').then(function(r){return uMeta(r)}).then(function(r){U.list=r||[];U.state='ready';renderApp()})}
setInterval(function(){if((ui.tab==='users'||ui.tab==='admins')&&U.state==='ready'&&!document.hidden&&!(document.activeElement&&/INPUT|TEXTAREA/.test(document.activeElement.tagName)))loadUsersQuiet().catch(function(){})},30000);
function uWhen(d){try{return d?new Date(d).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'}):'Never'}catch(e){return ''}}
function uAgo(d){
  if(!d)return 'never';var s=Math.max(0,(Date.now()-new Date(d).getTime())/1000);
  if(s<60)return 'just now';var m=Math.floor(s/60);if(m<60)return m+' min'+(m>1?'s':'')+' ago';
  var h=Math.floor(m/60);if(h<24)return h+' hr'+(h>1?'s':'')+' ago';var dd=Math.floor(h/24);return dd+' day'+(dd>1?'s':'')+' ago';
}
function isOnline(x){return !!(x.last_seen&&Date.now()-new Date(x.last_seen).getTime()<150000)}
function uStatus(x){
  var part=(x.points_blocked?'<em class="chip danger">Points blocked</em>':'')+(x.orders_blocked?'<em class="chip danger">Orders blocked</em>':'');
  if(x.blocked)return '<em class="chip danger">'+(x.blocked_until?'Suspended':'Blocked')+'</em>'+part+(x.blocked_until?'<small class="u-ago">until '+esc(uWhen(x.blocked_until))+'</small>':'');
  if(isOnline(x))return '<em class="chip ok">Online</em>'+part;
  return '<em class="chip">Offline</em>'+part+'<small class="u-ago">'+esc(uAgo(x.last_seen||x.last_sign_in_at))+'</small>';
}
function nameOf(x){return x.display_name||(x.email||'').split('@')[0]||'User'}
function badges(x){return (x.is_owner?' '+VB+'<em class="chip dark">Owner</em>':x.is_admin?' '+VB+'<em class="chip dark">Admin</em>':'')}
function uRows(){
  var q=U.q.trim().toLowerCase();
  var L=U.list.filter(function(x){return (!q||[x.email,x.username,x.display_name,x.phone,x.block_code].join(' ').toLowerCase().indexOf(q)>-1)&&(U.who==='all'||(U.who==='blocked'?x.blocked:U.who==='admins'?x.is_admin:!x.is_admin))&&(U.st==='all'||(U.st==='online'?isOnline(x):U.st==='offline'?!isOnline(x):U.st==='blocked'?x.blocked:!x.blocked))});
  var nm=function(x){return nameOf(x).toLowerCase()};
  L=L.slice().sort(U.sort==='old'?cmpDate('created_at','old'):U.sort==='az'?function(a,b){return nm(a)<nm(b)?-1:nm(a)>nm(b)?1:0}:U.sort==='za'?function(a,b){return nm(a)<nm(b)?1:nm(a)>nm(b)?-1:0}:U.sort==='seen'?function(a,b){return new Date(b.last_seen||b.last_sign_in_at||0)-new Date(a.last_seen||a.last_sign_in_at||0)}:cmpDate('created_at','new'));
  if(!L.length)return '<tr><td colspan="'+(U.who==='blocked'?5:6)+'" class="ad-muted">No users match.</td></tr>';
  if(U.who==='blocked')return L.map(bkRow).join('');
  return L.map(function(x){
    var n=nameOf(x),open=U.open===x.id,fixed=x.is_owner||(x.is_admin&&!ME.is_owner)||!can('umanage');
    return '<tr><td><div class="u-who">'+avatarHtml(x.photo,n)+'<div><b class="u-name">'+esc(n)+badges(x)+'</b><span>'+(x.username?'@'+esc(x.username):'No username yet')+'</span></div></div></td><td><div class="u-mail">'+provTag(x.provider)+'<span>'+esc(x.email)+'</span></div></td><td>'+esc(uWhen(x.created_at))+'</td>'+
      '<td class="u-st">'+uStatus(x)+'</td>'+
      '<td><select class="u-role" data-dd data-id="'+esc(x.id)+'" aria-label="Access for '+esc(n)+'"'+(x.is_admin?' disabled':'')+(can('umanage')?'':' disabled')+'>'+['member','trusted','editor'].map(function(r){return '<option value="'+r+'"'+(x.role===r?' selected':'')+'>'+r.charAt(0).toUpperCase()+r.slice(1)+'</option>'}).join('')+'</select></td>'+
      '<td class="u-act"><button class="ad-link" type="button" data-act="u-open" data-id="'+esc(x.id)+'">'+(open?'Hide':'Details')+'</button>'+(fixed?'':'<button class="ad-link'+(x.blocked?'':' u-danger')+'" type="button" data-act="u-block" data-id="'+esc(x.id)+'" data-flag="'+(x.blocked?'0':'1')+'">'+(x.blocked?'Unblock':'Block')+'</button>')+(!fixed&&x.orders_blocked?'<button class="ad-link" type="button" data-act="u-unorders" data-id="'+esc(x.id)+'">Unblock orders</button>':'')+(!fixed&&x.points_blocked?'<button class="ad-link" type="button" data-act="u-unpoints" data-id="'+esc(x.id)+'">Unblock Points</button>':'')+'</td></tr>'+
      (open?'<tr class="u-det"><td colspan="6"><dl><dt>Phone</dt><dd>'+esc(x.phone||'Not given')+'</dd><dt>Location</dt><dd>'+esc(x.location||'Not given')+'</dd><dt>Website</dt><dd>'+esc(x.website||'Not given')+'</dd><dt>Bio</dt><dd>'+esc(x.bio||'Not given')+'</dd><dt>Signed in with</dt><dd>'+esc(x.provider||'')+'</dd><dt>Last seen</dt><dd>'+esc(uAgo(x.last_seen||x.last_sign_in_at))+'</dd><dt>Last sign-in</dt><dd>'+esc(uWhen(x.last_sign_in_at))+'</dd><dt>User ID</dt><dd>'+esc(x.id)+'</dd>'+(x.blocked&&x.block_reason?'<dt>Block message</dt><dd>'+esc(bkText(x.block_reason))+'</dd>':'')+(x.blocked&&x.block_code?'<dt>Block code</dt><dd>'+esc(x.block_code)+'</dd>':'')+'</dl>'+
        (can('umanage')&&!x.is_admin&&!x.is_owner?'<button class="ad-link u-danger" type="button" data-act="u-del" data-id="'+esc(x.id)+'">Delete user</button>':'')+(ME.is_owner&&!x.is_owner?'<button class="ad-link" type="button" data-act="u-admin" data-id="'+esc(x.id)+'" data-flag="'+(x.is_admin?'0':'1')+'">'+(x.is_admin?'Remove admin rights':'Make admin')+'</button>':'')+'</td></tr>':'');
  }).join('');
}
var AU;
var AU_INFO={phone_rejects:['Fake phone numbers','Block the account after this many phone numbers you marked "Not verified". The person lands in Blocked Users and can appeal.'],order_rejects:['Rejected orders','Stop a person from sending orders after you reject (cancel) this many of their orders.']};
function loadAuto(){AU=null;uApi('admin_auto_get').then(function(r){AU=r||[];renderApp()},function(){AU=[];renderApp()})}
function autoCardUsers(){
  if(AU===undefined){loadAuto();return ''}
  if(!AU||!AU.length)return AU===null?'':'';
  return '<div class="ad-card au-card"><h2>Automatic blocking</h2><p class="ad-muted">Rules that work by themselves while you are busy. Change the numbers or switch a rule off.</p>'+AU.map(function(r){var i=AU_INFO[r.key]||[r.key,''];
    return '<div class="au-row"><div><b>'+esc(i[0])+'</b><span class="ad-muted">'+esc(i[1])+'</span></div><label class="au-n">After <input type="number" min="1" max="50" id="au-l-'+r.key+'" value="'+r.lim+'"> times</label><label class="na-chk"><input type="checkbox" id="au-e-'+r.key+'"'+(r.enabled?' checked':'')+'> On</label><button class="btn btn-solid btn-sm" type="button" data-act="au-save" data-k="'+r.key+'">Save</button></div>'}).join('')+'</div>'}
var DV;
function loadDev(){DV=null;uApi('admin_devices_list').then(function(r){DV=r||[];renderApp()},function(){DV=[];renderApp()})}
var TRY;
function loadTry(){TRY=null;uApi('auth_cfg_get').then(function(r){TRY=r||{tries:4,secs:5,logouts:5};renderApp()},function(){TRY={tries:4,secs:5,logouts:5,err:1};renderApp()})}
function tryCard(){
  if(TRY===undefined){loadTry();return ''}
  if(TRY===null)return '';
  return '<div class="ad-card au-card"><h2>Login lock settings</h2><p class="ad-muted">The server counts log outs of the same account in the last 5 minutes. When the number below is reached, the account and the device are blocked. After that, every press on Login shows a red bar (one more bar on top for every press) and, after the seconds below, the lock window. If the page is reloaded the window shows at once.'+(TRY.err?' <b>Run the update 41 SQL file first, then reload this page.</b>':'')+'</p>'+
   '<div class="au-row"><div><b>Seconds before the window shows</b><span class="ad-muted">Normal: 5 (0 = at once)</span></div><label class="au-n"><input type="number" min="0" max="120" id="tr-s" value="'+TRY.secs+'"> <em>seconds</em></label></div>'+
   '<div class="au-row"><div><b>Logouts that block an account</b><span class="ad-muted">The same account logging out this many times within 5 minutes. Normal: 5</span></div><label class="au-n"><input type="number" min="2" max="50" id="tr-o" value="'+TRY.logouts+'"> <em>logouts</em></label><button class="btn btn-solid btn-sm" type="button" data-act="try-save">Save</button></div></div>'}
function trySave(){var t=TRY.tries||4,s=Math.round(+(document.getElementById('tr-s')||{}).value),o=Math.round(+(document.getElementById('tr-o')||{}).value);
  if(!(t>=1&&t<=50&&s>=0&&s<=120&&o>=2&&o<=50)){flash('Check the numbers: tries 1-50, seconds 0-120, logouts 2-50.','err');return}
  uApi('admin_auth_cfg_set',{p_tries:t,p_secs:s,p_logouts:o}).then(function(){flash('Saved.');loadTry()},function(er){flash(fail(er),'err')})}
function devCard(){
  if(DV===undefined){loadDev();return ''}
  if(DV===null)return '';
  return tryCard()+'<div class="ad-card au-card"><h2>Blocked devices</h2><p class="ad-muted">A device is blocked when 5 different accounts log in from it within 5 minutes. First 1 hour, then 1, 2, 4, 8 and 16 days, then forever. The same account logging out too many times in 5 minutes (see the number below) blocks that account AND the device. Different accounts: only the device. Unblocking a device also frees the account it blocked.</p>'+
    (DV.length?'<div class="ad-tablewrap"><table class="ad-table u-table"><thead><tr><th>Device or address</th><th>Account</th><th>Status</th><th></th></tr></thead><tbody>'+DV.map(function(x){
      var st=x.forever?'Blocked forever':(x.active?'Blocked until '+uWhen(x.until):'Free now');
      return '<tr class="dv-row" data-act="dv-open" data-k="'+esc(x.key)+'" tabindex="0"><td><b>'+esc(String(x.key).slice(0,16))+(String(x.key).length>16?'…':'')+'</b><br><small class="od-real">'+(x.kind==='ip'?'Address (IP)':'Device')+'</small></td><td>'+esc(x.acct||'-')+'</td><td>'+esc(st)+'<br><small class="od-real">Blocked '+x.level+' time'+(x.level===1?'':'s')+'</small></td><td class="dv-go">Details ›</td></tr>'}).join('')+'</tbody></table></div>':'<p class="ad-muted">No device has been blocked yet.</p>')+'</div>'}
function dvOpen(k){
  uApi('admin_device_detail',{p_key:k}).then(function(d){
    if(!d){flash('Not found.','err');return}
    var b=document.createElement('div');b.className='md-back';
    function row(l,v){return '<div class="dv-d"><span>'+l+'</span><b>'+v+'</b></div>'}
    var st=d.forever?'Blocked forever':((d.until&&new Date(d.until)>new Date())?'Blocked until '+uWhen(d.until):'Free now');
    b.innerHTML='<div class="md-box dv-box" role="dialog" aria-modal="true"><button type="button" class="dv-x" data-r="0" aria-label="Close">✕</button><h3>'+(d.kind==='ip'?'Address':'Device')+' details</h3>'+
      row('Person',d.acct_id?esc(d.acct_name||'No username')+(d.acct_email?'<br><small>'+esc(d.acct_email)+'</small>':''):'Not linked to one account')+
      row('Account',d.acct_id?(d.acct_blocked?'Blocked too':'Not blocked'):'-')+
      row('Why',esc(d.reason||'-'))+row('Status',esc(st))+row('Times blocked',String(d.level))+row('Last blocked',esc(uWhen(d.updated_at)))+row('Device or address','<small style="word-break:break-all">'+esc(d.key)+'</small>')+
      '<h4>Recent activity</h4><div class="dv-ev">'+((d.events||[]).length?d.events.map(function(e){return '<div><b>'+(e.kind==='login'?'Log in':'Log out')+'</b><span>'+esc(e.who||'unknown')+'</span><small>'+esc(uWhen(e.at))+'</small></div>'}).join(''):'<p class="ad-muted">No recent activity kept.</p>')+'</div>'+
      '<div class="dv-act">'+(d.forever||(d.until&&new Date(d.until)>new Date())?'<button class="btn btn-ghost btn-sm" type="button" data-a="unblock">Unblock</button>':'')+(d.forever?'':'<button class="btn btn-ghost btn-sm" type="button" data-a="forever">Block forever</button>')+'<button class="btn btn-ghost btn-sm" type="button" data-a="reset">Start over</button><button class="btn btn-ghost btn-sm" type="button" data-a="delete">Delete</button></div></div>';
    b.addEventListener('click',function(e){var t=e.target.closest('button');if(e.target===b||(t&&t.dataset.r==='0')){b.remove();return}
      if(t&&t.dataset.a){var act=t.dataset.a;uApi('admin_device_set',{p_key:k,p_action:act}).then(function(){flash('Done.');b.remove();loadDev()},function(er){flash(fail(er),'err')})}});
    document.body.appendChild(b)},function(er){flash(fail(er),'err')})}
function bdAuto(k){var l=Math.round(+(document.getElementById('au-l-'+k)||{}).value),e=!!(document.getElementById('au-e-'+k)||{}).checked;if(!(l>=1&&l<=50)){flash('Type a number from 1 to 50.','err');renderApp();return}
  uApi('admin_auto_set',{p_key:k,p_lim:l,p_enabled:e}).then(function(){flash('Saved.');loadAuto()},function(er){flash(fail(er),'err');renderApp()})}
function bkRow(x){
  var n=nameOf(x),fixed=x.is_owner||(x.is_admin&&!ME.is_owner)||!can('umanage'),l=bdLeft(x);
  return '<tr><td><div class="u-who">'+avatarHtml(x.photo,n)+'<div><b class="u-name">'+esc(n)+badges(x)+'</b><span>'+(x.username?'@'+esc(x.username):'')+' '+esc(x.email||'')+'</span></div></div></td>'+
    '<td><b>'+esc(x.block_code||'-')+'</b></td><td>'+esc(bdLine(x))+'</td><td class="bk-msg">'+esc((x.block_reason?bkText(x.block_reason):'No message').slice(0,140))+'</td>'+
    '<td class="u-act bk-act">'+(fixed?'':'<div class="bk-ctl"><input type="number" id="bk-d-'+esc(x.id)+'" min="1" max="3650" value="'+(l||7)+'" aria-label="Days"><select id="bk-t-'+esc(x.id)+'" aria-label="Day type"><option value="0">Days</option><option value="1"'+(x.block_biz?' selected':'')+'>Business days</option></select><button class="ad-link" type="button" data-act="bk-set" data-id="'+esc(x.id)+'">Set timer</button><button class="ad-link" type="button" data-act="bk-none" data-id="'+esc(x.id)+'">No timer</button><button class="ad-link" type="button" data-act="bk-un" data-id="'+esc(x.id)+'">Unblock</button><button class="ad-link u-danger" type="button" data-act="bk-del" data-id="'+esc(x.id)+'">Delete</button></div>')+'</td></tr>';
}
function connectCard(h){
  return h+'<div class="ad-card ad-narrow"><h2>Signed out</h2><p>Your admin session ended. Please log in again.</p><button class="ad-black ad-pill" type="button" data-act="relogin"><span>Log in</span></button></div>';
}
function stateCard(h,state,err,what,retry){
  what=what||'This page';
  var msgs={nosql:what+' is not installed yet. Run supabase-admin.sql and supabase-owner.sql in the Supabase SQL Editor.',notadmin:'This account is not an admin.',error:'Could not load '+what.toLowerCase()+'. '+esc(err),loading:'Loading…',idle:'Loading…'};
  if(state==='noauth')return connectCard(h);
  var wait=state==='loading'||state==='idle';
  return h+'<div class="ad-card">'+(wait?'<p class="ad-muted">Loading…</p>':'<p class="ad-msg warn">'+msgs[state]+'</p><div class="ad-btns"><button class="btn btn-solid btn-sm" type="button" data-act="'+retry+'">Try again</button></div>')+'</div>';
}
function tabUsers(){
  var h='<div class="ad-head"><div><h1>Users</h1><p class="ad-muted">People who signed up on your website. Block someone to stop them logging in, or change what they can access.</p></div></div>';
  if(U.state==='idle'){loadUsers();return stateCard(h,'loading')}
  if(U.state!=='ready')return stateCard(h,U.state,U.err,'The user list','u-refresh');
  var tot=U.list.length,bl=U.list.filter(function(x){return x.blocked}).length,on=U.list.filter(isOnline).length,ad=U.list.filter(function(x){return x.is_admin}).length;
  return h+'<div class="ad-kpis">'+[['Total users',tot],['Online now',on],['Blocked',bl],['Admins',ad]].map(function(k){return '<div class="ad-kpi"><div><span>'+k[0]+'</span><b>'+k[1]+'</b></div></div>'}).join('')+'</div>'+
    '<div class="ad-card"><div class="seg" role="tablist" aria-label="Who">'+[['all','All',tot],['users','Users',tot-ad],['admins','Admins',ad],['blocked','Blocked Users',bl]].map(function(s){return '<button type="button" role="tab" data-act="u-who" data-v="'+s[0]+'"'+(U.who===s[0]?' aria-current="true"':'')+'>'+s[1]+cnt(U.who===s[0],s[2])+'</button>'}).join('')+'</div>'+
    '<div class="u-bar"><input id="u-q" type="text" placeholder="Search by name, username, email or phone" value="'+esc(U.q)+'" aria-label="Search users">'+
      sortSel('u-st',U.st,[['all','Any status'],['online','Online'],['offline','Offline'],['blocked','Blocked'],['active','Not blocked']],'Filter by status')+
      sortSel('u-sort',U.sort,[['new','Newest first'],['old','Oldest first'],['az','Name A to Z'],['za','Name Z to A'],['seen','Last seen']],'Sort users')+
      '<button class="btn btn-solid btn-sm" type="button" data-act="u-refresh">Refresh</button></div>'+
    '<div class="ad-tablewrap"><table class="ad-table u-table"><thead><tr>'+(U.who==='blocked'?'<th>User</th><th>Code</th><th>Status</th><th>Message</th><th></th>':'<th>User</th><th>Email</th><th>Joined</th><th>Status</th><th>Access</th><th></th>')+'</tr></thead><tbody id="u-body">'+uRows()+'</tbody></table></div>'+
    '<p class="ad-muted note">Access: <b>Member</b> is a normal account. <b>Trusted</b> and <b>Editor</b> are extra levels you can use to unlock members-only parts of the site. Blocking takes effect at once for logging in.</p></div>'+autoCardUsers()+devCard();
}
function uAct(p,ok){return p.then(function(){flash(ok);return loadUsersQuiet()},function(e){flash(e.message||'Something went wrong.','err');renderApp()})}

/* ---------------- analysis + orders (need the extra part of supabase-admin.sql) ---------------- */
var A={days:30,state:'idle',d:null,err:''},O={state:'idle',list:[],err:'',sort:'new',st:'all',ty:'common',open:null,q:'',ppl:{}},PT={state:'idle',d:null,err:'',view:'codes'},NT={state:'idle',list:[],err:'',auto:undefined,draft:false};
function pct(c,p){if(!p)return c?'<span class="an-up">&#9650; new</span>':'<span class="an-flat">-</span>';var v=Math.round((c-p)/p*100);return '<span class="'+(v>=0?'an-up':'an-down')+'">'+(v>=0?'&#9650; ':'&#9660; ')+Math.abs(v)+'%</span>'}
function dur(s){s=Math.round(s||0);var m=Math.floor(s/60);return m+'M '+('0'+(s%60)).slice(-2)+'S'}
function loadAnalysis(){A.state='loading';renderApp();A.v=null;uApi('admin_visits',{p_days:A.days}).then(function(v){A.v=v;if(A.state==='ready')renderApp()},function(){A.v=false;if(A.state==='ready')renderApp()});uApi('admin_analytics',{p_days:A.days}).then(function(r){A.d=r;A.state='ready';renderApp()},function(e){A.state=(e.status===404?'nosql':'error');A.err=e.message||'';renderApp()})}
function chart(daily,ser){
  if(!daily||!daily.length)return '<p class="ad-muted ad-empty">No visits in this period yet.</p>';
  ser=ser||[{k:'sessions',l:'Sessions'}];
  var W=640,H=220,P=34,n=daily.length,mx=Math.max.apply(null,[4].concat(daily.map(function(x){return Math.max.apply(null,ser.map(function(q){return x[q.k]||0}))})));mx=Math.ceil(mx/4)*4;
  function X(i){return P+(n<2?0:i*(W-P-8)/(n-1))}function Y(v){return H-24-v*(H-44)/mx}
  var g='',paths='';
  for(var k=0;k<=4;k++){var v=mx/4*k;g+='<line x1="'+P+'" x2="'+W+'" y1="'+Y(v)+'" y2="'+Y(v)+'" class="an-grid"/><text x="'+(P-6)+'" y="'+(Y(v)+4)+'" text-anchor="end">'+Math.round(v)+'</text>'}
  ser.forEach(function(q,j){var line='M'+daily.map(function(x,i){return X(i)+','+Y(x[q.k]||0)}).join(' L');
    if(j===0)paths+='<path d="'+line+' L'+X(n-1)+','+(H-24)+' L'+X(0)+','+(H-24)+' Z" class="an-area"/>';
    paths+='<path pathLength="1" d="'+line+'" class="an-line'+(j?' an-line2':'')+'"/>'});
  var lab=[0,Math.floor((n-1)/2),n-1].filter(function(v,i,a){return a.indexOf(v)===i&&daily[v]}).map(function(i){return '<text x="'+X(i)+'" y="'+(H-6)+'" text-anchor="middle">'+daily[i].day.slice(5)+'</text>'}).join('');
  var tips=daily.map(function(x,i){var dt=new Date(x.day+'T00:00:00');
    return {x:X(i),y:ser.map(function(q){return Y(x[q.k]||0)}),
      h:'<b>'+esc(dt.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric'}))+'</b>'+ser.map(function(q,j){return '<span><i class="d'+j+'"></i>'+esc(q.l)+'<em>'+(x[q.k]||0)+'</em></span>'}).join('')}});
  var dots=ser.map(function(q,j){return '<circle class="an-dot an-dot'+j+'" visibility="hidden" r="4.5" cx="-9" cy="-9"/>'}).join('');
  var legend=ser.length>1?'<p class="an-leg">'+ser.map(function(q,j){return '<span><i class="d'+j+'"></i>'+esc(q.l)+'</span>'}).join('')+'</p>':'';
  return '<div class="an-cw" data-w="'+W+'" data-h="'+H+'" data-tip="'+esc(JSON.stringify(tips))+'"><svg class="an-chart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+esc(ser.map(function(q){return q.l}).join(' and '))+' over time">'+g+paths+lab+'<line class="an-guide" visibility="hidden" x1="-9" x2="-9" y1="10" y2="'+(H-24)+'"/>'+dots+'</svg><div class="an-tip" hidden></div></div>'+legend;
}
/* hover details on charts (works with mouse and touch) */
(function(){
  function hide(){var a=document.querySelectorAll('.an-cw');for(var i=0;i<a.length;i++){var t=a[i].querySelector('.an-tip');if(t)t.hidden=true;var gl=a[i].querySelector('.an-guide');if(gl)gl.setAttribute('visibility','hidden');var d=a[i].querySelectorAll('.an-dot');for(var j=0;j<d.length;j++)d[j].setAttribute('visibility','hidden')}}
  function move(e){
    var cw=e.target.closest&&e.target.closest('.an-cw');if(!cw){hide();return}
    var tips;try{tips=cw._tips||(cw._tips=JSON.parse(cw.dataset.tip))}catch(x){return}
    var svg=cw.querySelector('svg'),r=svg.getBoundingClientRect(),c=cw.getBoundingClientRect(),W=+cw.dataset.w,H=+cw.dataset.h,sc=Math.min(r.width/W,r.height/H),off=(r.width-W*sc)/2,vx=(e.clientX-r.left-off)/sc,bi=0,bd=1e9;
    tips.forEach(function(t,i){var dd=Math.abs(t.x-vx);if(dd<bd){bd=dd;bi=i}});
    var t=tips[bi],gl=cw.querySelector('.an-guide');gl.setAttribute('x1',t.x);gl.setAttribute('x2',t.x);gl.setAttribute('visibility','visible');
    var d=cw.querySelectorAll('.an-dot');for(var j=0;j<d.length;j++){d[j].setAttribute('visibility','visible');d[j].setAttribute('cx',t.x);d[j].setAttribute('cy',t.y[j])}
    var tp=cw.querySelector('.an-tip');tp.innerHTML=t.h;tp.hidden=false;
    var left=r.left-c.left+off+t.x*sc,w=tp.offsetWidth;left=Math.max(w/2+4,Math.min(c.width-w/2-4,left));tp.style.left=left+'px';tp.style.top='8px';
  }
  document.addEventListener('pointermove',move);document.addEventListener('pointerdown',move);
  document.addEventListener('pointerleave',hide);window.addEventListener('scroll',hide,true);
})();
/* every visit to the website, signed up or not (counted by track.js; no personal data) */
function visitsCard(){
  var head='<div class="ad-card"><h2>Day by day</h2><p class="ad-muted">Everyone who opens your website counts, even without an account. A visit is one page opened. A visitor is one browser, counted once.</p>';
  var v=A.v;
  if(v===null||v===undefined)return head+'<p class="ad-muted">Loading…</p></div>';
  if(v===false)return head+'<p class="ad-msg warn">The daily table is not installed yet. Run supabase-visits.sql once in the Supabase SQL Editor, then refresh.</p></div>';
  var dl=v.days||[];
  var rows=dl.map(function(x,i){if(!x.views&&!x.visitors&&!x.sessions)return '';var pv=dl[i+1],ch=function(c,k){return pv?' '+pct(c,pv[k]):''};var dt=new Date(x.day+'T00:00:00');return '<tr><td>'+esc(dt.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric'}))+'</td><td>'+x.views+ch(x.views,'views')+'</td><td>'+x.visitors+ch(x.visitors,'visitors')+'</td><td>'+x.sessions+ch(x.sessions,'sessions')+'</td></tr>'}).join('')||'<tr><td colspan="4" class="ad-muted">No visits yet.</td></tr>';
  return head+'<div class="ad-tablewrap an-scroll"><table class="ad-table"><thead><tr><th>Date</th><th>Visits</th><th>Visitors</th><th>Sessions</th></tr></thead><tbody>'+rows+'</tbody></table></div></div>';
}
/* ---------------- analysis dashboards: traffic, orders and points ---------------- */
var AN={sec:'traffic',op:'month'};
var CL={ok:'#1fb58f',warn:'#f0a020',bad:'#ef5b7b',mut:'#9a9aa5',acc:'var(--acc)',acc2:'var(--ink)'};
function num(n){return Number(n||0).toLocaleString('en-US')}
function p2(n){return ('0'+n).slice(-2)}
var MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
/* small line with a soft area under it */
function spark(vals,color){
  vals=vals||[];var W=120,H=38,n=vals.length;if(n<2)return '<span class="sp sp-e"></span>';
  var mx=Math.max.apply(null,vals.concat([1])),pt=vals.map(function(v,i){return (i*W/(n-1)).toFixed(1)+','+(H-4-v/mx*(H-10)).toFixed(1)}),d='M'+pt.join(' L');
  return '<svg class="sp" viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none" aria-hidden="true" style="--c:'+(color||CL.acc)+'"><path d="'+d+' L'+W+','+H+' L0,'+H+' Z" class="sp-a"/><path d="'+d+'" class="sp-l"/></svg>';
}
/* thick donut with a legend (parts: [{l,v,c}]) */
function dn(parts,mid,sub){
  var t=parts.reduce(function(s,p){return s+p.v},0),acc=0,st=[];
  if(!t)st=['var(--soft2) 0 100%'];else parts.forEach(function(p){var a=acc/t*100;acc+=p.v;st.push(p.c+' '+a.toFixed(2)+'% '+(acc/t*100).toFixed(2)+'%')});
  return '<div class="dn-w"><span class="rg dn" style="--sz:156px;--th:26px;background:conic-gradient('+st.join(',')+')"><b>'+mid+(sub?'<small>'+sub+'</small>':'')+'</b></span>'+
    '<ul class="dn-l">'+parts.map(function(p){return '<li><i style="background:'+p.c+'"></i><span>'+esc(p.l)+'</span><b>'+num(p.v)+'</b><em>'+(t?Math.round(p.v/t*100):0)+'%</em></li>'}).join('')+'</ul></div>';
}
/* stacked columns (rows: [{l,full,v:{key:n}}]) */
function stack(rows,keys,cols,names){
  if(!rows.length)return '<p class="ad-muted ad-empty">Nothing to show yet.</p>';
  var W=640,H=240,P=36,n=rows.length,mx=Math.max.apply(null,[4].concat(rows.map(function(r){return keys.reduce(function(s,k){return s+(r.v[k]||0)},0)})));mx=Math.ceil(mx/4)*4;
  var step=(W-P-8)/n,bw=Math.max(5,Math.min(34,step*.62)),g='',every=Math.ceil(n/9);
  for(var k=0;k<=4;k++){var v=mx/4*k,y=H-28-v*(H-50)/mx;g+='<line x1="'+P+'" x2="'+W+'" y1="'+y+'" y2="'+y+'" class="an-grid"/><text x="'+(P-6)+'" y="'+(y+4)+'" text-anchor="end">'+Math.round(v)+'</text>'}
  rows.forEach(function(r,i){
    var x=P+i*step+(step-bw)/2,y=H-28,tot=0,tip=r.full+': '+keys.map(function(k,j){return (names[j]||k)+' '+num(r.v[k]||0)}).join(', ');
    keys.forEach(function(k,j){var h=(r.v[k]||0)/mx*(H-50);tot+=r.v[k]||0;if(h>0){y-=h;g+='<rect x="'+x.toFixed(1)+'" y="'+y.toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+h.toFixed(1)+'" rx="3" fill="'+cols[j]+'" class="bar-r"/>'}});
    g+='<rect x="'+(P+i*step).toFixed(1)+'" y="10" width="'+step.toFixed(1)+'" height="'+(H-38)+'" fill="transparent" class="bar-h"><title>'+esc(tip)+'</title></rect>';
    if(i%every===0||i===n-1)g+='<text x="'+(P+i*step+step/2).toFixed(1)+'" y="'+(H-8)+'" text-anchor="middle">'+esc(r.l)+'</text>';
  });
  return '<svg class="an-chart bar-svg" viewBox="0 0 '+W+' '+H+'" role="img">'+g+'</svg><p class="an-leg">'+keys.map(function(k,j){return '<span><i style="background:'+cols[j]+'"></i>'+esc(names[j]||k)+'</span>'}).join('')+'</p>';
}
function anHead(title,sub,extra){return '<div class="an-h"><div><h2>'+title+'</h2>'+(sub?'<p class="ad-muted">'+sub+'</p>':'')+'</div>'+(extra||'')+'</div>'}
function anStat(label,big,delta,sp,color){return '<div class="an-k"><span>'+label+'</span><b>'+big+'</b><div class="an-kb">'+(delta||'')+'</div>'+(sp||'')+'</div>'}
function barList(items,fmt){ /* [{l,v,s}] */
  var mx=Math.max.apply(null,items.map(function(x){return x.v}).concat([1]));
  if(!items.length)return '<p class="ad-muted">Nothing yet.</p>';
  return '<ul class="bl">'+items.map(function(x,i){return '<li><div class="bl-t"><b>'+esc(x.l)+'</b>'+(x.s?'<small>'+esc(x.s)+'</small>':'')+'</div><span class="bl-n">'+(fmt?fmt(x.v):num(x.v))+'</span><i><u style="width:'+Math.max(3,Math.round(x.v/mx*100))+'%;background:'+(x.c||CL.acc)+'"></u></i></li>'}).join('')+'</ul>';
}
function needLoad(st,fn){if(st==='idle')fn();return st==='idle'||st==='loading'}

/* ----- traffic ----- */
function anTraffic(){
  if(!A.lvOn){A.lvOn=true;lvLoop()}
  if(!A.lv)return '<div id="lv-root"><div class="ad-card"><p class="ad-muted">'+(A.lvErr?'':'Loading…')+'</p>'+(A.lvErr?'<p class="ad-msg warn">'+esc(A.lvErr)+'</p>':'')+'</div></div>';
  return '<div id="lv-root">'+trHtml()+'</div>';
}
function lvLoop(){
  var root=document.getElementById('lv-root');
  if(!root&&A.lvSeen){A.lvOn=false;A.lvSeen=false;return}
  if(root)A.lvSeen=true;
  var next=function(){setTimeout(lvLoop,1000)};
  if(document.hidden||!ME){next();return}
  uApi('admin_live',{p_days:A.days}).then(function(r){
    A.lvErr='';var sig=JSON.stringify(r,function(k,v){return k==='now'?undefined:v});
    var changed=sig!==A.lvSig;A.lv=r;A.lvSig=sig;
    var rt=document.getElementById('lv-root');
    if(rt&&changed&&!(rt.querySelector('.an-cw:hover')))rt.innerHTML=trHtml();else if(rt&&!rt.querySelector('.lv-b'))rt.innerHTML=trHtml();
    if(rt)enhance(rt);next()
  },function(e){A.lvErr=e.status===404?'Run supabase-v2-update2.sql in Supabase first.':(e.message||'Could not load traffic.');var rt=document.getElementById('lv-root');if(rt&&!A.lv)rt.innerHTML='<div class="ad-card"><p class="ad-msg warn">'+esc(A.lvErr)+'</p></div>';setTimeout(lvLoop,5000)});
}
function trHtml(){
  var d=A.lv,c=d.cur||{},p=d.prev||{},daily=d.daily||[],pg=d.pages||[],cols=[CL.acc,CL.ok,CL.warn,CL.bad,CL.acc2];
  var big=function(l,v,dl,tip){return '<div class="az-m" title="'+esc(tip||'')+'"><span>'+l+'</span><b>'+v+'</b>'+(dl||'')+'</div>'};
  var rng='<select id="an-days" data-dd aria-label="Date range">'+[[7,'Last 7 days'],[14,'Last 14 days'],[30,'Last 30 days'],[90,'Last 90 days']].map(function(o){return '<option value="'+o[0]+'"'+(A.days===o[0]?' selected':'')+'>'+o[1]+'</option>'}).join('')+'</select>';
  var totv=pg.reduce(function(s,x){return s+(x.views||0)},0),top5=pg.slice(0,5).map(function(x,i){return {l:x.page,v:x.views||0,c:cols[i]}}),rest=totv-top5.reduce(function(s,x){return s+x.v},0);if(rest>0)top5.push({l:'Other pages',v:rest,c:CL.mut});
  var vu=[{l:'Visitors · avg '+dur(c.avg_visitor),v:c.visitors||0,c:CL.acc},{l:'Users · avg '+dur(c.avg_user),v:c.users||0,c:CL.ok}];
  var rows=daily.slice().reverse().map(function(x,i,a){var pv=a[i+1],ch=function(v,k){return pv?' '+pct(v,pv[k]):''};var dt=new Date(x.day+'T00:00:00');
    if(!x.views&&!x.sessions)return '';return '<tr><td>'+esc(dt.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric'}))+'</td><td>'+num(x.views)+ch(x.views,'views')+'</td><td>'+num(x.visitors)+ch(x.visitors,'visitors')+'</td><td>'+num(x.users)+ch(x.users,'users')+'</td><td>'+num(x.sessions)+ch(x.sessions,'sessions')+'</td></tr>'}).join('')||'<tr><td colspan="5" class="ad-muted">No visits yet.</td></tr>';
  return '<div class="az-top"><div><h2>Traffic</h2><p class="ad-muted">Real visits, updated every second. Your own admin visits and search-engine bots are not counted.</p></div><div class="az-act"><span class="lv-b"><i></i><b>'+num(d.online)+'</b> online now'+(d.online_users?' ('+num(d.online_users)+' signed in)':'')+'</span>'+rng+'</div></div>'+
    '<div class="ad-card az-main"><div class="az-mh"><h3 class="an-sub">Website Audience Metrics</h3></div><div class="az-ms az-ms5">'+
      big('Visitors',num(c.visitors),pct(c.visitors,p.visitors),'People without an account. Each browser or device counts once, however often it comes back.')+
      big('Users',num(c.users),pct(c.users,p.users),'Registered accounts that opened the site.')+
      big('Sessions',num(c.sessions),pct(c.sessions,p.sessions),'One visit: from opening the site until leaving. One person can have many.')+
      big('Page views',num(c.views),pct(c.views,p.views),'Every page opened.')+
      big('Avg. session',dur(c.avg_seconds),pct(c.avg_seconds,p.avg_seconds),'Average time of one visit, visitors and users together.')+'</div>'+
    chart(daily,[{k:'visitors',l:'Visitors'},{k:'users',l:'Users'}])+
    '<p class="an-note">Last 30 minutes (page views per minute)</p>'+spark(d.per_min||[],CL.ok)+'</div>'+
    '<div class="ad-cols2"><div class="ad-card"><h3 class="an-sub">Page views by page</h3>'+barList(pg.slice(0,8).map(function(x){return {l:x.page,v:x.views||0,s:x.avg_seconds?'Avg. time '+dur(x.avg_seconds):''}}))+'</div>'+
    '<div class="ad-card"><h3 class="an-sub">Visitors vs users</h3>'+((c.visitors||c.users)?dn(vu,num((c.visitors||0)+(c.users||0)),'people'):'<p class="ad-muted">No visits yet.</p>')+'<h3 class="an-sub" style="margin-top:1rem">Where visits go</h3>'+(totv?dn(top5,num(totv),'views'):'')+'</div></div>'+
    '<div class="ad-card"><h2>Day by day</h2><p class="ad-muted">A visitor is a browser without an account, counted once. A user is a signed-in account.</p><div class="ad-tablewrap an-scroll"><table class="ad-table"><thead><tr><th>Date</th><th>Views</th><th>Visitors</th><th>Users</th><th>Sessions</th></tr></thead><tbody>'+rows+'</tbody></table></div></div>';
}
/* ----- orders ----- */
function ordBuckets(list,mode){
  var now=new Date(),B=[],idx={},N=mode==='day'?30:mode==='month'?12:5;
  function key(d){return mode==='day'?d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate()):mode==='month'?d.getFullYear()+'-'+p2(d.getMonth()+1):''+d.getFullYear()}
  for(var i=N-1;i>=0;i--){
    var d=mode==='day'?new Date(now.getFullYear(),now.getMonth(),now.getDate()-i):mode==='month'?new Date(now.getFullYear(),now.getMonth()-i,1):new Date(now.getFullYear()-i,0,1);
    var b={k:key(d),l:mode==='day'?p2(d.getDate()):mode==='month'?MON[d.getMonth()]:''+d.getFullYear(),
      full:mode==='day'?d.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'}):mode==='month'?MON[d.getMonth()]+' '+d.getFullYear():''+d.getFullYear(),v:{paid:0,pending:0,cancelled:0},rev:0,n:0};
    idx[b.k]=b;B.push(b);
  }
  list.forEach(function(o){var b=idx[key(new Date(o.created_at))];if(!b)return;var s=o.status==='paid'||o.status==='cancelled'?o.status:'pending';b.n++;b.v[s]++;if(s==='paid')b.rev+=Number(o.amount)||0});
  return B;
}
/* Custom (CCO) vs common (CO) vs edit requests (ECO): who sends what, and how each kind is going */
function cmpPanel(){
  var L=O.list||[],isC=function(o){return o.item==='CCO'},st=function(o){return o.status==='paid'||o.status==='cancelled'?o.status:'pending'};
  var C=L.filter(isC),N=L.filter(function(o){return !isC(o)});
  if(EC.state==='idle')ecoLoad();
  var E=EC.state==='ready'?(EC.list||[]):null,eC=E?E.filter(function(e){return e.kind==='cco'}).length:0,eN=E?E.length-eC:0;
  
  var cnt=function(a){var r={paid:0,pending:0,cancelled:0};a.forEach(function(o){r[st(o)]++});return r},c=cnt(C),n=cnt(N);
  var det=function(r,tl,sub){return dn([{l:'Pending',v:r.pending,c:CL.warn},{l:'Done (paid)',v:r.paid,c:CL.ok},{l:'Cancelled',v:r.cancelled,c:CL.bad}],r.pending,sub)+'<p class="an-note" style="text-align:center">'+tl+'</p>'};
  var eo={open:0,seen:0,closed:0};if(E)E.forEach(function(e){if(e.status==='closed')eo.closed++;else if(e.changed)eo.open++;else eo.seen++});
  var card=function(h,b){return '<div class="ad-card"><h3 class="an-sub">'+h+'</h3>'+b+'</div>'};
  return '<div class="ad-cols2" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr))">'+
    card('Custom, common and edit requests',dn([{l:'Create Custom Order (CCO)',v:C.length,c:CL.acc2},{l:'Common orders (CO)',v:N.length,c:CL.acc},{l:'Edit requests (ECO)',v:E?E.length:0,c:CL.ok}],(L.length?Math.round(C.length/L.length*100):0)+'%','ARE CCO')+(E?'':'<p class="an-note">Loading edit requests…</p>'))+
    card('CCO orders in detail',det(c,'Waiting: '+c.pending+' of '+C.length,'PENDING'))+
    card('Common orders: left and done',det(n,'Done: '+n.paid+' of '+N.length,'PENDING'))+
    card('Edit requests (ECO) in detail',E?dn([{l:'Waiting for you',v:eo.open,c:CL.warn},{l:'Seen',v:eo.seen,c:CL.ok},{l:'Closed',v:eo.closed,c:'#9aa0b4'}],eo.open,'WAITING')+'<p class="an-note" style="text-align:center">CCO: '+eC+' · CO: '+eN+'</p>':'<p class="ad-muted">Loading…</p>')+'</div>';
}
function ordersPanel(inTab){
  var L=O.list,B=ordBuckets(L,AN.op),cur=B[B.length-1],prev=B[B.length-2],tw={day:'today',month:'this month',year:'this year'}[AN.op];
  var all={paid:0,pending:0,cancelled:0},rev=0,items={};
  L.forEach(function(o){var s=o.status==='paid'||o.status==='cancelled'?o.status:'pending';all[s]++;if(s==='paid'){rev+=Number(o.amount)||0;var k=o.item||'Other';items[k]=items[k]||{n:0,rev:0};items[k].n++;items[k].rev+=Number(o.amount)||0}});
  var top=Object.keys(items).map(function(k){return {l:k,v:items[k].rev,s:items[k].n+' paid'}}).sort(function(a,b){return b.v-a.v}).slice(0,5);
  var old=L.filter(function(o){return o.status!=='paid'&&o.status!=='cancelled'}).slice().sort(cmpDate('created_at','old')).slice(0,5);
  var seg='<div class="seg an-seg" role="group" aria-label="Period">'+[['day','Day'],['month','Month'],['year','Year']].map(function(x){return '<button type="button" data-act="an-op" data-v="'+x[0]+'"'+(AN.op===x[0]?' aria-current="true"':'')+'>'+x[1]+'</button>'}).join('')+'</div>';
  var ks=[anStat('Received '+tw,num(cur.n),pct(cur.n,prev.n),spark(B.map(function(b){return b.n}),CL.acc)),
    anStat('Completed',num(cur.v.paid),pct(cur.v.paid,prev.v.paid),spark(B.map(function(b){return b.v.paid}),CL.ok)),
    anStat('Pending',num(cur.v.pending),'<span class="an-flat">'+num(all.pending)+' in total</span>',spark(B.map(function(b){return b.v.pending}),CL.warn)),
    anStat('Cancelled',num(cur.v.cancelled),pct(cur.v.cancelled,prev.v.cancelled),spark(B.map(function(b){return b.v.cancelled}),CL.bad)),
    anStat('Income '+tw,'PKR '+num(cur.rev),pct(cur.rev,prev.rev),spark(B.map(function(b){return b.rev}),CL.acc2))];
  return '<div class="an-bar">'+(inTab?'<h2>Received orders</h2>':'<h2>Orders</h2>')+seg+'</div><div class="an-ks an-ks5">'+ks.join('')+'</div>'+
    '<div class="ad-cols2"><div class="ad-card"><h3 class="an-sub">Orders received '+({day:'each day (last 30 days)',month:'each month (last 12 months)',year:'each year'}[AN.op])+'</h3>'+stack(B,['paid','pending','cancelled'],[CL.ok,CL.warn,CL.bad],['Completed','Pending','Cancelled'])+'</div>'+
    '<div class="ad-card"><h3 class="an-sub">All orders by status</h3>'+dn([{l:'Completed',v:all.paid,c:CL.ok},{l:'Pending',v:all.pending,c:CL.warn},{l:'Cancelled',v:all.cancelled,c:CL.bad}],num(L.length),'orders')+'<p class="an-note">Income so far: <b>PKR '+num(rev)+'</b></p></div></div>'+
    '<div class="ad-cols2"><div class="ad-card"><h3 class="an-sub">Waiting the longest (pending)</h3>'+(old.length?'<ul class="pl">'+old.map(function(o){return '<li><span><b>#'+o.id+' '+esc(o.name||'')+'</b><small>'+esc(o.item||'')+' · '+esc(uAgo(o.created_at))+'</small></span><em>PKR '+num(o.amount)+'</em></li>'}).join('')+'</ul>':'<p class="ad-muted">No pending orders. Everything is handled.</p>')+'</div>'+
    '<div class="ad-card"><h3 class="an-sub">Best selling (by income)</h3>'+barList(top,function(v){return 'PKR '+num(v)})+'</div></div>'+cmpPanel();
}
function anOrders(){
  if(O.state==='idle'||O.state==='loading'){if(O.state==='idle')loadOrders();return '<div class="ad-card"><p class="ad-muted">Loading…</p></div>'}
  if(O.state!=='ready')return '<div class="ad-card"><p class="ad-msg warn">Orders could not be loaded. '+esc(O.err||'')+'</p></div>';
  return ordersPanel();
}

/* ----- points ----- */
function anPoints(){
  if(PT.state==='idle'||PT.state==='loading'){if(PT.state==='idle')loadPoints();return '<div class="ad-card"><p class="ad-muted">Loading…</p></div>'}
  if(PT.state!=='ready')return '<div class="ad-card"><p class="ad-msg warn">Points could not be loaded. '+esc(PT.err||'')+'</p></div>';
  var d=PT.d,hid=PT.hid||[],codes=(d.codes||[]).filter(function(c){return hid.indexOf(c.id)<0}),refs=d.referrals||[],bal=d.balances||[];
  var appr=refs.filter(function(r){return r.status==='approved'}).length,pend=refs.length-appr,wallet=bal.reduce(function(a,b){return a+(b.balance||0)},0),act=codes.filter(function(c){return c.active}).length;
  var now=new Date(),days=[],ix={};
  for(var i=29;i>=0;i--){var x=new Date(now.getFullYear(),now.getMonth(),now.getDate()-i),k=x.getFullYear()+'-'+p2(x.getMonth()+1)+'-'+p2(x.getDate());var r={day:k,codes:0,joined:0};ix[k]=r;days.push(r)}
  var dk=function(v){var x=new Date(v);return x.getFullYear()+'-'+p2(x.getMonth()+1)+'-'+p2(x.getDate())};
  codes.forEach(function(c){var r=ix[dk(c.created_at)];if(r)r.codes++});refs.forEach(function(c){var r=ix[dk(c.created_at)];if(r)r.joined++});
  var by={};codes.forEach(function(c){var k=c.owner_name||c.owner_email||'Unknown';by[k]=by[k]||{j:0,a:0,n:0};by[k].j+=c.joined||0;by[k].a+=c.approved||0;by[k].n++});
  var top=Object.keys(by).map(function(k){return {l:k,v:by[k].j,s:by[k].n+' code'+(by[k].n>1?'s':'')+' · '+by[k].a+' approved'}}).sort(function(a,b){return b.v-a.v}).slice(0,6);
  var j7=days.slice(-7).reduce(function(s,r){return s+r.joined},0),jp=days.slice(-14,-7).reduce(function(s,r){return s+r.joined},0);
  var ks=[anStat('Joined (7 days)',num(j7),pct(j7,jp),spark(days.map(function(r){return r.joined}),CL.ok)),
    anStat('Codes made (30 days)',num(days.reduce(function(s,r){return s+r.codes},0)),'',spark(days.map(function(r){return r.codes}),CL.acc)),
    anStat('Active codes',num(act),'<span class="an-flat">of '+num(codes.length)+' made</span>',''),
    anStat('Points in wallets',num(wallet),'<span class="an-flat">'+num(bal.length)+' people</span>','')];
  return '<div class="an-bar"><h2>Points</h2></div><div class="an-ks">'+ks.join('')+'</div>'+
    '<div class="ad-cols2"><div class="ad-card"><h3 class="an-sub">People joined and codes made (last 30 days)</h3>'+chart(days,[{k:'joined',l:'People joined'},{k:'codes',l:'Codes made'}])+'</div>'+
    '<div class="ad-card"><h3 class="an-sub">Referral approvals</h3>'+dn([{l:'Approved',v:appr,c:CL.ok},{l:'Waiting',v:pend,c:CL.warn}],num(refs.length),'joined')+'</div></div>'+
    '<div class="ad-card"><h3 class="an-sub">Top people who share codes</h3>'+barList(top)+'</div>';
}

function anSecs(){return [['traffic','Traffic',can('analysis')],['orders','Orders',can('orders')],['points','Points',can('points')],['storage','Storage',can('analysis')]].filter(function(s){return s[2]})}
function tabAnalysis(){
  var S=anSecs();if(!S.length)return '';
  if(!S.some(function(s){return s[0]===AN.sec}))AN.sec=S[0][0];
  var seg='<div class="seg an-tabs" role="tablist" aria-label="Analysis">'+S.map(function(s){return '<button type="button" role="tab" data-act="an-sec" data-v="'+s[0]+'"'+(AN.sec===s[0]?' aria-current="true"':'')+'>'+s[1]+'</button>'}).join('')+'</div>';
  return '<header class="ad-head"><div><h1>Analysis</h1></div></header>'+seg+
    '<div class="wc-body" data-sec="'+AN.sec+'">'+(AN.sec==='orders'?anOrders():AN.sec==='points'?anPoints():AN.sec==='storage'?anStorage():anTraffic())+'</div>';
}

/* ----- the short version on the Overview ----- */
var OVL={};
function ovLoad(){
  if(OVL.on||!ME||ME.limited||ME.review)return;OVL.on=true;var again=function(){if(ui.tab==='overview')renderApp()};
  if(can('analysis')&&!OVL.lv)uApi('admin_live',{p_days:14}).then(function(v){OVL.lv=v;again()},function(){OVL.lv=false;again()});
  if(can('orders')&&O.state==='idle'){O.state='loading';uApi('admin_list_orders').then(function(r){O.list=r||[];O.state='ready';again()},function(e){O.state='idle';OVL.bad=1})}
  if(can('points')&&PT.state==='idle'){PT.state='loading';Promise.all([uApi('admin_points_overview'),uApi('admin_points_hidden').catch(function(){return []})]).then(function(a){PT.d=a[0];PT.hid=a[1]||[];PT.state='ready';again()},function(e){PT.state='idle'})}
}
function ovGlance(){
  ovLoad();var cards=[];
  var go=function(sec,body,title){return '<button type="button" class="gl" data-tab="analysis" data-sec="'+sec+'"><span class="gl-t">'+title+'<i aria-hidden="true">&rsaquo;</i></span>'+body+'</button>'};
  if(can('analysis')){var v=OVL.lv,dl=v&&v.daily?v.daily.slice(-14):[],cu=v&&v.cur||{};
    cards.push(go('traffic',v?'<b>'+num(cu.views)+'</b><small>visits, '+num(cu.visitors)+' visitors, '+num(cu.users)+' users</small>'+spark(dl.map(function(x){return x.views||0}),CL.acc):(v===false?'<small>Not available yet</small>':'<small>Loading…</small>'),'Traffic'))}
  if(can('orders')){if(O.state==='ready'){var B=ordBuckets(O.list,'day'),m=ordBuckets(O.list,'month'),cm=m[m.length-1],pe=O.list.filter(function(o){return o.status!=='paid'&&o.status!=='cancelled'}).length;
      cards.push(go('orders','<b>'+num(cm.n)+'</b><small>orders this month · '+num(pe)+' pending · PKR '+num(cm.rev)+'</small>'+spark(B.slice(-14).map(function(b){return b.n}),CL.ok),'Orders'))}
    else cards.push(go('orders','<small>Loading…</small>','Orders'))}
  if(can('points')){if(PT.state==='ready'){var rf=(PT.d.referrals||[]),ap=rf.filter(function(r){return r.status==='approved'}).length;
      cards.push(go('points','<b>'+num(rf.length)+'</b><small>people joined · '+num(ap)+' approved</small>'+(rf.length?dnMini(ap,rf.length):''),'Points'))}
    else cards.push(go('points','<small>Loading…</small>','Points'))}
  return cards.length?'<div class="ad-card"><h2>At a glance</h2><div class="gls">'+cards.join('')+'</div></div>':'';
}
function dnMini(a,t){var p=t?Math.round(a/t*100):0;return '<span class="rg gl-rg" style="--p:'+p+';--sz:46px;--th:8px;--rc:'+CL.ok+'"><b>'+p+'%</b></span>'}

/* tracking steps: the customer only sees a step after you press it here */
var TRK_DEF=['Received','In processing','Almost done','Delivered'];
function trkCell(o){
  var mine=(O.steps||[]).filter(function(s){return s.order_id===o.id}),have=mine.map(function(s){return s.label}),isC=o.item==='CCO',lc=have.map(function(l){return String(l).toLowerCase()});
  var std=TRK_DEF.map(function(l){return l.toLowerCase()}),done=0;lc.forEach(function(l){var k=std.indexOf(l)+1;if(k>done)done=k});
  var auto=!isC&&lc.indexOf('delivered')>-1;
  var chips=mine.map(function(s){var k=std.indexOf(String(s.label).toLowerCase())+1,canDel=!isC||k===0||k===done;
    return '<em class="chip ok">'+esc(s.label)+(canDel?' <button type="button" class="ad-link" data-act="trk-del" data-sid="'+s.id+'" aria-label="Remove step" title="Remove">&times;</button>':'')+'</em>'}).join(' ');
  var next=isC?TRK_DEF.filter(function(l,n){return n===done}):TRK_DEF.filter(function(l){return have.indexOf(l)<0});
  return '<div class="trk">'+chips+
   (auto?'<p class="op-d">Delivered automatically after the payment was checked. No steps to set.</p>':'<div>'+next.map(function(l){return '<button class="ad-link" type="button" data-act="trk-add" data-id="'+o.id+'" data-l="'+esc(l)+'">+ '+esc(l)+'</button>'}).join(' ')+' <button class="ad-link" type="button" data-act="trk-custom" data-id="'+o.id+'">+ Own step (this order only)</button> <button class="ad-link" type="button" data-act="trk-new" data-id="'+o.id+'">+ New saved step</button></div>'+savedSteps(o,lc)+(isC?'<p class="op-d">Steps go in this order: '+TRK_DEF.map(esc).join(' &gt; ')+'. Your own steps can be added at any time.</p>':''))+'</div>';
}
/* steps you saved once: a button on every order, kept until you remove it */
function savedSteps(o,lc){
  var L=O.saved||[];if(!L.length)return '<p class="op-d">Saved steps: none yet. Press &ldquo;+ New saved step&rdquo; to make one that stays on every order.</p>';
  return '<div class="trk-sv"><small>Saved steps (on every order):</small>'+L.map(function(x){var on=lc.indexOf(String(x.label).toLowerCase())>-1;
    return '<span class="trk-s'+(on?' on':'')+'"><button type="button" class="ad-link" data-act="trk-add" data-id="'+o.id+'" data-l="'+esc(x.label)+'"'+(on?' disabled':'')+'>'+(on?'&#10003; ':'+ ')+esc(x.label)+'</button><button type="button" class="ad-link" data-act="trk-sdel" data-sid="'+x.id+'" data-l="'+esc(x.label)+'" aria-label="Remove this saved step" title="Remove from the saved list">&times;</button></span>'}).join('')+'</div>';
}
function loadOrders(quiet){if(!(quiet&&O.state==='ready')){O.state='loading';renderApp()}uApi('admin_order_origins').then(function(x){O.org={};(x||[]).forEach(function(r){O.org[r.order_id]=r})},function(){O.org={}}).then(function(){return uApi('admin_steps_saved')}).then(function(x){O.saved=x||[]},function(){O.saved=[]}).then(function(){return uApi('admin_order_people')}).then(function(x){O.ppl={};(x||[]).forEach(function(r){O.ppl[r.order_id]=r})},function(){O.ppl={}}).then(function(){return uApi('admin_orders_extra')}).then(function(x){O.extra={};(x||[]).forEach(function(r){O.extra[r.order_id]=r})},function(){O.extra={}}).then(function(){return uApi('admin_order_steps_all')}).then(function(s){O.steps=s||[]},function(){O.steps=[]}).then(function(){return uApi('admin_list_orders')}).then(function(r){O.list=r||[];O.state='ready';renderApp()},function(e){O.state=(e.status===404?'nosql':'error');O.err=e.message||'';renderApp()})}

/* ---------------- points (reference codes, who joined, balances, rules) ---------------- */
function loadPoints(){PT.state='loading';renderApp();Promise.all([uApi('admin_points_overview'),uApi('admin_points_hidden').catch(function(){return []})]).then(function(a){var r=a[0];PT.d=r;PT.hid=a[1]||[];PT.state='ready';renderApp()},function(e){PT.state=(e.status===404?'nosql':'error');PT.err=e.message||'';renderApp()})}

function ptState(x,dt){
  if(!x.blocked)return '<em class="chip ok">Allowed</em>';
  var t=({temp:'Blocked (temporary)',policy:'Blocked',limit:x.until?'Waiting until '+dt(x.until):'Blocked (too many attempts)',ban:'Banned for good'})[x.kind]||'Blocked';
  return '<em class="chip bad">'+t+(x.code?' · '+esc(x.code):'')+'</em>'+(x.reason?'<span>'+esc(x.reason)+'</span>':'');
}
function ptBtn(x){
  if(!x.blocked)return 'Block';
  return ({limit:x.until?'End wait now':'Unblock (60-day wait starts)',ban:'Unban account'})[x.kind]||'Unblock';
}

/* codes grouped by person: person > their codes (1st, 2nd, ...) > people who joined with that code */
function codesByPerson(codes,refs,dt){
  if(!codes.length)return '<p class="ad-muted">No codes yet.</p>';
  var by={},order=[];
  codes.forEach(function(c){var k=String(c.owner_id);if(!by[k]){by[k]={id:k,name:c.owner_name,email:c.owner_email,codes:[]};order.push(k)}by[k].codes.push(c)});
  var ord=function(n){var m=n%100;return n+((m>=11&&m<=13)?'th':({1:'st',2:'nd',3:'rd'}[n%10]||'th'))};
  var open=PT.open||(PT.open={});
  var people=order.map(function(k){
    var P=by[k],cs=P.codes.slice().sort(function(a,b){return new Date(a.created_at)-new Date(b.created_at)}),joined=0,appr=0,act=0,last=cs[cs.length-1];
    cs.forEach(function(c){joined+=c.joined||0;appr+=c.approved||0;if(c.active)act++});
    var hay=(P.name+' '+P.email+' '+P.id+' '+cs.map(function(c){return c.code}).join(' ')).toLowerCase();
    var inner=cs.map(function(c,n){
      var mem=refs.filter(function(r){return r.code===c.code}),ck='c'+k+'-'+c.code;
      return '<details class="pc-code" data-k="'+esc(ck)+'"'+(open[ck]?' open':'')+'><summary><b>'+ord(n+1)+' code</b><code>'+esc(c.code)+'</code><span>made '+esc(dt(c.created_at))+' · ends '+esc(dt(c.expires_at))+'</span><span class="pc-n">'+c.joined+' / '+c.max_uses+' joined</span><em class="chip'+(c.active?' ok':'')+'">'+(c.active?'Active':'Ended')+'</em></summary>'+
        '<div class="pc-mem">'+(mem.length?mem.map(function(r){return '<div class="pc-m"><b>'+esc(r.referred||'-')+'</b><span>'+esc(r.referred_email||'')+'</span><span>'+esc(dt(r.created_at))+'</span><em class="chip'+(r.status==='approved'?' ok':'')+'">'+(r.status==='approved'?'Approved':'Waiting')+'</em></div>'}).join(''):'<p class="ad-muted">Nobody joined with this code.</p>')+'</div><div class="od-bar"><button class="ad-link u-danger" type="button" data-act="pc-hide" data-id="'+c.id+'">Delete this code</button></div></details>'}).join('');
    return '<details class="pc-person" data-k="p'+esc(k)+'" data-s="'+esc(hay)+'"'+(open['p'+k]?' open':'')+'><summary><span class="pc-who"><b>'+esc(P.name||'-')+'</b><span>'+esc(P.email||'')+' · ID '+esc(k.slice(0,8))+'</span></span>'+
      '<span class="pc-stat"><b>'+cs.length+'</b> code'+(cs.length>1?'s':'')+'</span><span class="pc-stat"><b>'+joined+'</b> joined</span><span class="pc-stat"><b>'+appr+'</b> approved</span><span class="pc-stat pc-last">last '+esc(dt(last.created_at))+'</span>'+(act?'<em class="chip ok">Active</em>':'<em class="chip">No active code</em>')+'</summary><div class="pc-codes">'+inner+'<div class="od-bar"><button class="ad-link u-danger" type="button" data-act="pc-hide-all" data-k="'+esc(k)+'">Delete all codes of this person</button></div></div></details>'}).join('');
  return '<input type="search" id="pc-q" class="pc-q" placeholder="Search a person, email or code" autocomplete="off" aria-label="Search codes"><div class="pc-list" id="pc-list">'+people+'</div>';
}
function tabPoints(){
  var h='<div class="ad-head"><h1>Points</h1><p class="ad-muted">Reference codes made by users, who joined with them, and how many points each person has. Points are added by the server only.</p></div>';
  if(PT.state==='idle'){loadPoints();return h+'<div class="ad-card"><p class="ad-muted">Loading…</p></div>'}
  if(PT.state==='loading')return h+'<div class="ad-card"><p class="ad-muted">Loading…</p></div>';
  if(PT.state==='error'&&PT.err==='noauth')return connectCard(h);
  if(PT.state!=='ready')return h+'<div class="ad-card"><p class="ad-msg warn">'+(PT.state==='nosql'?'Points are not installed yet. Run supabase-points.sql in the Supabase SQL Editor.':'Could not load points. '+esc(PT.err))+'</p><div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid btn-sm" type="button" data-act="pt-refresh">Try again</button></div></div>';
  var d=PT.d,hid=PT.hid||[],codes=(d.codes||[]).filter(function(c){return hid.indexOf(c.id)<0}),refs=d.referrals||[],bal=d.balances||[],cfg=d.config||{};
  var act=codes.filter(function(c){return c.active}).length,appr=refs.filter(function(r){return r.status==='approved'}).length,pend=refs.length-appr,tot=bal.reduce(function(a,b){return a+(b.balance||0)},0);
  var k=[['Active codes',act],['People joined',refs.length],['Waiting approval',pend],['Points in wallets',tot]].map(function(x){return '<div class="ad-kpi"><div><span>'+x[0]+'</span><b>'+x[1]+'</b></div></div>'}).join('');
  var dt=function(v){try{return new Date(v).toLocaleString(undefined,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}catch(e){return ''}};
  var views=[['codes','Codes'],['people','People'],['phones','Phones'],['bal','Balances'],['rules','Rules']];
  var tabs='<div class="seg seg-sub" role="tablist" aria-label="Points views">'+views.map(function(v){return '<button type="button" role="tab" data-act="pt-view" data-v="'+v[0]+'"'+(PT.view===v[0]?' aria-current="true"':'')+'>'+v[1]+'</button>'}).join('')+'</div>';
  var body='';
  if(PT.view==='codes')body=codesByPerson(codes,refs,dt);
  if(PT.view==='bal')body='<div class="pt-blk"><input id="pg-who" placeholder="Email or user ID" autocomplete="off"><input id="pg-n" placeholder="Points" inputmode="numeric" style="max-width:110px"><input id="pg-note" placeholder="Note shown to the user (optional)" maxlength="200" autocomplete="off"><button class="btn btn-solid btn-sm" type="button" data-act="pt-grant">Give points</button></div><div class="ad-tablewrap"><table class="ad-table u-table"><thead><tr><th>User</th><th>Usable now</th><th>Earned</th><th>Spent</th></tr></thead><tbody>'+(bal.map(function(b){return '<tr><td>'+esc(b.name||'-')+'<span>'+esc(b.email||'')+'</span></td><td><b>'+(b.balance||0)+'</b></td><td>'+b.earned+'</td><td>'+b.spent+'</td></tr>'}).join('')||'<tr><td colspan="4" class="ad-muted">No points earned yet.</td></tr>')+'</tbody></table></div>';
  if(PT.view==='phones'){var ph=PT.ph;
    body='<div class="pn-set"><label>Default message when a number is not verified<textarea id="pt-def" rows="2" maxlength="300">'+esc(pnDefault())+'</textarea></label><button class="btn btn-solid btn-sm" type="button" data-act="pt-def-save">Save default</button></div>'+
    '<p class="ad-muted pt-hint">Only people who pressed Verify in their profile appear here. Check the number (for example by calling or messaging it), then press Verify. They get a notification and can use Points. If a person changes the number, it needs a new request.</p>'+
    (ph===undefined?'<p class="ad-muted">Loading…</p>':'<div class="ad-tablewrap"><table class="ad-table u-table"><thead><tr><th>User</th><th>Phone</th><th>Email</th><th>Asked</th><th>Status</th><th></th></tr></thead><tbody>'+(ph.map(function(x){return '<tr><td>'+esc(x.name||'-')+'<span>'+esc(x.email||'')+'</span></td><td><b>'+esc(x.phone)+'</b></td><td><em class="chip'+(x.email_ok?' ok':'')+'">'+(x.email_ok?'Confirmed':'Not confirmed')+'</em></td><td>'+(x.asked_at?esc(new Date(x.asked_at).toLocaleString()):'-')+'</td><td><em class="chip'+(x.verified?' ok':'')+'">'+(x.verified?'Verified':'Waiting')+'</em></td><td><button class="btn btn-ghost btn-sm" type="button" data-act="pt-phone" data-who="'+esc(x.email||x.user_id)+'" data-b="'+(x.verified?0:1)+'">'+(x.verified?'Remove':'Verify')+'</button>'+(x.verified?'':'<button class="btn btn-ghost btn-sm u-danger" type="button" data-act="pt-phone-no" data-who="'+esc(x.email||x.user_id)+'">Not verified</button>')+'</td></tr>'}).join('')||'<tr><td colspan="6" class="ad-muted">Nobody has asked for phone verification yet.</td></tr>')+'</tbody></table></div>')}
  if(PT.view==='people'){var pp=d.people||[];
    body='<div class="pt-blk"><input id="pt-who" placeholder="Email or user ID" autocomplete="off"><button class="btn btn-solid btn-sm" type="button" data-act="pt-blockbox" data-b="1">Block points</button><button class="btn btn-ghost btn-sm" type="button" data-act="pt-blockbox" data-b="0">Unblock</button></div>'+
    '<p class="ad-muted pt-hint">Blocking is always temporary: the user sees "You can\'t use Points features right now. Code:2XC5T" with no reason, the time left on their active code is paused, and you can switch it on and off here. Going over the code limit blocks automatically (code 3CFYO; after you unblock, Points wait 60 days). A second time terminates the account (code 5PB60); if you unblock it, the person can enter the website again only after 60 days.</p>'+
    '<div class="ad-tablewrap"><table class="ad-table u-table"><thead><tr><th>User</th><th>Codes this month</th><th>Extra codes</th><th>Status</th><th></th></tr></thead><tbody>'+(pp.map(function(x){return '<tr><td>'+esc(x.name||'-')+'<span>'+esc(x.email||'')+' · ID '+esc(String(x.user_id).slice(0,8))+'</span></td><td>'+x.made+' of '+x.lim+'</td><td><input class="pt-ex" data-who="'+esc(x.email||x.user_id)+'" value="'+x.extra+'" inputmode="numeric"><button class="btn btn-ghost btn-sm" type="button" data-act="pt-bonus" data-who="'+esc(x.email||x.user_id)+'">Set</button></td><td>'+ptState(x,dt)+'</td><td><button class="btn btn-ghost btn-sm" type="button" data-act="pt-block" data-kind="'+esc(x.kind||'')+'" data-who="'+esc(x.email||x.user_id)+'" data-b="'+(x.blocked?0:1)+'">'+ptBtn(x)+'</button></td></tr>'}).join('')||'<tr><td colspan="5" class="ad-muted">Nobody has made a code yet.</td></tr>')+'</tbody></table></div>'}
  if(PT.view==='rules'){var R=[['usd_to_pkr','USD to PKR rate','PKR for 1 USD. Used to turn points into a checkout discount.'],['point_usd','Value of 1 point (USD)','Default 0.1'],['unlock_minutes','Points open after (minutes)','Locked time after sign-up. Default 60'],['code_hours','Code lasts (hours)','Default 24'],['code_max_uses','People per code','Default 3'],['lot_days','Points can be used for (days)','Default 7'],['code_limit','Codes per month','Default 8. Resets every 30 days from the day a user joined.'],['bonus_small','Extra codes per small paid order','Default 2'],['bonus_big','Extra codes per big paid order','Default 4'],['buy_points_per_k','Points per 1,000 PKR of a paid order','Default 5. Under 1,000 = 5 points, 1,900 = 5, 2,000 = 10, 3,000 = 15.'],['level_step_pkr','PKR of paid orders for each level','Default 10000. Level 0 by default.'],['level_max','Highest level','Default 5'],['level_extra_days','Extra days points last per level','Default 7. Level 1 = 14 days, level 2 = 21 days.'],['ref_unlock_minutes','Points open after, for a reference join (minutes)','Default 40'],['big_order_pkr','A big order starts at (PKR)','Default 20000']];
    body='<div class="pt-rules">'+R.map(function(r){return '<div class="pt-rule"><label>'+r[1]+'<input data-pk="'+r[0]+'" value="'+esc(cfg[r[0]]||'')+'" inputmode="decimal"><small>'+r[2]+'</small></label><button class="btn btn-solid btn-sm" type="button" data-act="pt-save" data-k="'+r[0]+'">Save</button></div>'}).join('')+'<p class="ad-muted">A change applies to new codes and new orders only. The USD to PKR rate updates by itself every 6 hours from the live market.</p><div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-ghost btn-sm" type="button" data-act="pt-rate">Update the USD to PKR rate now</button></div></div>'}
  return h+'<div class="ad-kpis">'+k+'</div><div class="ad-card">'+tabs+body+'<div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-ghost btn-sm" type="button" data-act="pt-refresh">Refresh</button></div></div>';
}
/* ---------------- notifications (the bell on the website): post website updates ---------------- */
var NA_INFO={welcome:['Welcome message','Sent once, when a person first opens the website after joining.'],verify_email:['Verify-email reminder','Sent when someone joins and their email is not verified yet.'],reply:['Reply notice','Sent when you answer someone\'s comment or complaint. {kind} becomes comment or complaint.'],order_step:['Order progress update','Sent each time you add a step to an order. The customer keeps ONE message per order and each new step is added under it with date and time. {label} becomes the step name.'],delivered:['Order delivered','Sent when the order is marked delivered.'],files_ready:['Files ready to download','Sent when the finished files are uploaded for download.'],order_chat:['New order chat message','Sent when you write to the customer in the order chat. {order} becomes the order number.'],order_cancelled:['Order cancelled','Sent when an order is cancelled. {order} becomes the order number.'],eco_paid:['Edit request paid','Sent when the payment for an edit request arrives.'],eco_closed:['Edit request closed','Sent when an edit request is closed.'],phone_verified:['Phone number verified','Sent when a customer verifies their phone number.'],after_join:['Message after joining','Sent to people who join after you save it, this many hours after they join.']};
function naOpenSet(){try{return JSON.parse(localStorage.getItem('sk_na_cards')||'{}')||{}}catch(e){return {}}}
function naBtn(b){var m=/\[btn:([^\]]*)\]\s*$/.exec(b||''),p=m?m[1].split('|'):[];return {see:(p[0]||'').trim(),del:(p[1]||'').trim(),close:(p[2]||'').trim(),text:String(b||'').replace(/\s*\[btn:[^\]]*\]\s*$/,'')}}
function autoCard(r){
  var nb=naBtn(r.body);
  var id=r.id==null?'new':r.id,i=NA_INFO[r.ev]||NA_INFO.after_join,op=naOpenSet()[id]||id==='new';
  return '<div class="na-card'+(op?' open':'')+'" data-na="'+id+'"><div class="na-top" data-act="na-ct" role="button" tabindex="0" aria-expanded="'+(op?'true':'false')+'"><svg class="na-ar" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 10l4 4 4-4"/></svg><div><b>'+esc(r.title||i[0])+'</b><span>'+esc(i[0])+' &middot; '+esc(i[1])+'</span></div>'+
    '<div class="na-sw"><label class="na-chk"><input type="checkbox" id="na-on-'+id+'"'+(r.enabled?' checked':'')+'> Send</label>'+
    '<label class="na-chk imp"><input type="checkbox" id="na-im-'+id+'"'+(r.important?' checked':'')+'> Important</label></div></div>'+
    '<div class="na-body"><div class="na-bi"><div class="na-grid"><label class="f">Title<input id="na-t-'+id+'" maxlength="80" value="'+esc(r.title||'')+'" placeholder="Title"></label>'+
    '<label class="f">Link (optional)<input id="na-l-'+id+'" maxlength="200" value="'+esc(r.link||'')+'" placeholder="account.html, points, or https://..."></label>'+
    (r.ev==='after_join'?'<label class="f">Hours after joining<input id="na-d-'+id+'" type="number" min="0" max="8760" value="'+(r.delay_hours||0)+'"></label>':'')+
    '<label class="f na-wide">Message<textarea id="na-b-'+id+'" maxlength="400" rows="2" placeholder="Short message. {name} becomes the person\'s name.">'+esc(nb.text)+'</textarea></label>'+
    '<label class="f">Button 1 text<input id="na-bs-'+id+'" maxlength="20" value="'+esc(nb.see)+'" placeholder="See"></label><label class="f">Button 2 text<input id="na-bd-'+id+'" maxlength="20" value="'+esc(nb.del)+'" placeholder="Delete"></label><label class="f">Button 3 text<input id="na-bc-'+id+'" maxlength="20" value="'+esc(nb.close)+'" placeholder="Close"></label></div>'+
    '<div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid btn-sm" type="button" data-act="na-save" data-id="'+id+'" data-ev="'+esc(r.ev||'after_join')+'">Save</button>'+(r.ev==='after_join'?'<button class="btn btn-ghost btn-sm" type="button" data-act="na-del" data-id="'+id+'">Delete</button>':'')+'</div></div></div></div>';
}
function autoBlock(){
  if(NT.auto===null)return '<div class="ad-card"><h3>Automatic messages</h3><p class="ad-msg warn">Not installed yet. Run the newest <b>supabase-admin-access.sql</b> (UPDATE 30) in DBeaver, then press Refresh.</p></div>';
  if(!NT.auto)return '';
  var rows=NT.auto.slice();if(NT.draft)rows.push({id:null,ev:'after_join',enabled:true,important:false,title:'',body:'',link:'',delay_hours:24});
  var open=true;try{open=localStorage.getItem('sk_na_open')!=='0'}catch(e){}
  var imp=NT.auto.filter(function(r){return r.important}).length,on=NT.auto.filter(function(r){return r.enabled}).length;
  return '<div class="ad-card na-box'+(open?' open':'')+'"><button type="button" class="na-h" data-act="na-tg" aria-expanded="'+(open?'true':'false')+'"><span><h3>Automatic messages</h3><small>'+NT.auto.length+' messages &middot; '+on+' on &middot; '+imp+' important</small></span><svg class="na-ar" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 10l4 4 4-4"/></svg></button>'+
    '<div class="na-wrap"><div class="na-in"><p class="ad-muted">Press a message to open it. You decide what is <b>Important</b> (red, cannot be muted) and what is normal. Untick <b>Send</b> to stop a message.</p>'+
    '<div class="na-list">'+rows.map(autoCard).join('')+'</div><div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-ghost btn-sm" type="button" data-act="na-add">+ Add a message for new members</button></div></div></div></div>';
}
function loadNotify(){NT.state='loading';renderApp();uApi('admin_notify_auto_list').then(function(r){NT.auto=r||[]},function(){NT.auto=null}).then(function(){return uApi('admin_notify_list')}).then(function(r){NT.list=r||[];NT.state='ready';renderApp()},function(e){NT.state=(e.status===404?'nosql':'error');NT.err=e.message||'';renderApp()})}
function tabNotify(){
  var h='<div class="ad-head"><h1>Notifications</h1><p class="ad-muted">Post a website update, and control the automatic messages. Every logged-in user sees them in the bell icon next to their profile.</p></div>';
  if(NT.state==='idle'){loadNotify();return h+'<div class="ad-card"><p class="ad-muted">Loading…</p></div>'}
  if(NT.state==='loading')return h+'<div class="ad-card"><p class="ad-muted">Loading…</p></div>';
  if(NT.state==='error'&&NT.err==='noauth')return connectCard(h);
  if(NT.state!=='ready')return h+'<div class="ad-card"><p class="ad-msg warn">'+(NT.state==='nosql'?'Notifications are not installed yet. Run supabase-notifications.sql in the Supabase SQL Editor.':'Could not load. '+esc(NT.err))+'</p><div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid btn-sm" type="button" data-act="nt-refresh">Try again</button></div></div>';
  var dt=function(v){try{return new Date(v).toLocaleString(undefined,{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})}catch(e){return ''}};
  return h+autoBlock()+'<div class="ad-card"><h3>New notification</h3><div class="nt-form"><label class="f">Type<select id="nt-k"><option value="update">Normal website update</option><option value="important">Important notice (unmuted)</option></select></label>'+
    '<label class="f">Target user (optional)<input id="nt-u" maxlength="120" autocomplete="off" placeholder="Email or user ID — leave empty for everyone"></label>'+
    '<label class="f">Title<input id="nt-t" maxlength="80" autocomplete="off" placeholder="For example: Points are live"></label>'+
    '<label class="f">Message<textarea id="nt-b" maxlength="400" rows="3" placeholder="A short message (up to 400 characters)"></textarea></label>'+
    '<label class="f">Link (optional)<input id="nt-l" maxlength="200" autocomplete="off" placeholder="points, or https://..."></label>'+
    '<div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid btn-sm" type="button" data-act="nt-send">Send notification</button></div></div></div>'+
    '<div class="ad-card"><h3>Sent notifications</h3>'+(NT.list.length?'<div class="ad-tablewrap"><table class="ad-table u-table"><thead><tr><th>Message</th><th>Type</th><th>Link</th><th>Sent</th><th></th></tr></thead><tbody>'+NT.list.map(function(n){return '<tr><td><b>'+esc(n.title)+'</b><span>'+esc(n.body||'')+'</span></td><td><em class="chip'+(n.kind==='important'||n.kind==='warn'?' warn':'')+'">'+esc(n.kind||'update')+'</em></td><td>'+esc(n.link||'-')+'</td><td>'+esc(dt(n.created_at))+'</td><td><button class="btn btn-ghost btn-sm" type="button" data-act="nt-del" data-id="'+n.id+'">Delete</button></td></tr>'}).join('')+'</tbody></table></div>':'<p class="ad-muted">Nothing sent yet.</p>')+'</div>';
}

function ccoBrief(o){
  var x=O.extra&&O.extra[o.id];if(!x||!x.title)return '';
  return '<details class="od-brief"><summary>'+esc(x.title)+'</summary><p>'+esc(x.description)+'</p>'+((x.files||[]).length?'<ul>'+x.files.map(function(f){return '<li><a href="'+esc(f.url)+'" target="_blank" rel="noopener noreferrer">'+esc(f.name)+'</a> ('+Math.max(0.1,Math.round((+f.size||0)/104857.6)/10)+' MB)</li>'}).join('')+'</ul>':'<p class="ad-muted">No files.</p>')+'</details>';
}
function tabOrders(){
  if(O.cco){
    if(LV.state==='idle'){lvLoad();return '<div class="ad-head"><h1>CCO settings</h1></div><div class="ad-card"><p class="ad-muted">Loading…</p></div>'}
    if(LV.state!=='ready')return '<div class="ad-head"><h1>CCO settings</h1></div>'+stateCard('',LV.state,LV.err,'CCO settings','lv-refresh');
    return '<div class="ad-head"><h1>CCO settings</h1><p class="ad-muted">Prices, categories and the file storage address for Create Custom Order.</p></div><p id="lv-note" class="ad-msg" hidden></p><div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-ghost btn-sm" type="button" data-act="cco-back">&larr; Back to orders</button></div>'+lvCco();
  }
  var h='<div class="ad-head"><h1>Orders</h1><p class="ad-muted">Orders placed from the Buy now page. Mark them paid once you have checked the payment.</p>'+(O.state==='ready'&&!O.open?'<span class="od-hb"><button class="btn btn-ghost btn-sm" type="button" data-act="o-est">Delivery times</button><button class="btn btn-ghost btn-sm" type="button" data-act="o-hist">Order history</button></span>':'')+'</div>';
  if(O.state==='idle'){loadOrders();return h+'<div class="ad-card"><p class="ad-muted">Loading…</p></div>'}
  if(O.state==='loading')return h+'<div class="ad-card"><p class="ad-muted">Loading…</p></div>';
  if(O.state==='error'&&O.err==='noauth')return connectCard(h);
  if(O.state!=='ready')return h+'<div class="ad-card"><p class="ad-msg warn">'+(O.state==='nosql'?'Orders are not installed yet. Run supabase-admin.sql again in the Supabase SQL Editor.':(O.err==='noauth'?'Log in on the website with your admin Google account first, then try again.':'Could not load orders. '+esc(O.err)))+'</p><div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid btn-sm" type="button" data-act="o-refresh">Try again</button></div></div>';
    if(O.open&&O.list.some(function(r){return r.id===O.open}))return ordSide();
    if(O.hist)return h+ordHist();
    if(EC.state==='idle')ecoLoad();
    if(O.estv)return h+estView();
    if(O.ty==='eco')return h+ecoView();
    var isC=function(o){return o.item==='CCO'},ty=O.ty==='cco'?'cco':'common';
  var nC=O.list.filter(isC).length,nP=O.list.length-nC;
  var cnt=function(a,n){return a?'<i>'+n+'</i>':''};
  var stSel=sortSel('o-stsel',O.st,[['all','All Status'],['pending','Pending'],['paid','Paid'],['cancelled','Cancelled']],'Status');
  return h+'<div class="od-an">'+ordersPanel(true)+'</div>'+
    '<div class="ad-card"><div class="od-top"><div class="seg od-ty" role="group" aria-label="Order kind"><button type="button" data-act="o-ty" data-v="common"'+(ty==='common'?' aria-current="true"':'')+'>Common Orders'+cnt(true,nP)+'</button><button type="button" data-act="o-ty" data-v="cco"'+(ty==='cco'?' aria-current="true"':'')+'>Create Custom Order (CCO)'+cnt(true,nC)+'</button><button type="button" data-act="o-ty" data-v="eco">ECO'+ecoRd(ecoWait())+'</button></div>'+
    '<div class="od-bar2"><label class="od-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="o-q" type="search" autocomplete="off" placeholder="Search by name, e-mail, Order ID…" value="'+esc(O.q||'')+'"></label>'+stSel+
    '<button class="od-sort'+(O.sort==='old'?' old':'')+'" type="button" data-act="o-sort" aria-label="Sort" data-tip="'+(O.sort==='old'?'Oldest first':'Newest first')+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4v13M2.5 14.5L5 18l2.5-3.5"/><path d="M11 6h10M11 11h7.5M11 16h5M11 21h2.5"/></svg></button>'+
    '<button class="od-gear" type="button" data-act="cco-gear" aria-label="CCO settings" data-tip="CCO settings"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button></div></div>'+
    '<div id="o-tbl">'+ordTable()+'</div></div>';
}
/* the filtered list, one row, and the whole table (the search box redraws only this part, so typing never loses focus) */
function ordList(){
  var isC=function(o){return o.item==='CCO'},ty=O.ty==='cco'?'cco':'common',q=String(O.q||'').trim().toLowerCase();
  return O.list.filter(function(o){
    if((ty==='cco')!==isC(o))return false;if(O.st!=='all'&&o.status!==O.st)return false;
    if(q){var x=O.extra&&O.extra[o.id];if([o.id,o.name,o.email,ppl(o).email,o.plan,o.item,okey(o,x),x&&x.title].join(' ').toLowerCase().indexOf(q)<0)return false}
    return true}).sort(cmpDate('created_at',O.sort==='old'?'old':'new'));
}
function ppl(o){return (O.ppl||{})[o.id]||{}}
function orgBits(o){var g=(O.org||{})[o.id]||{};fxLoad();var sub='';if(g.cur&&g.cur!=='PKR'&&FX&&FX[g.cur]&&FX.PKR)sub=g.cur+' '+(Number(o.amount)/FX.PKR*FX[g.cur]).toLocaleString('en-US',{maximumFractionDigits:2});return {flag:g.country?flagOf(g.country):'',name:g.country?cName(g.country):'',sub:sub}}
function ordRow(o){
  var x=O.extra&&O.extra[o.id],p=ppl(o),b=orgBits(o),isC=o.item==='CCO',key=okey(o,x),title=isC?(x&&x.title?x.title:'Custom order'):o.item;
  return '<tr class="od-row" tabindex="0" data-act="o-open" data-id="'+o.id+'">'+
    '<td><b>#'+o.id+'</b>'+(key?'<small class="od-real">'+esc(key)+'</small>':'')+'</td>'+
    '<td><div class="u-who">'+avatarHtml(p.photo,o.name)+'<div><b class="u-name">'+esc(o.name)+'</b><span>'+esc(o.email)+'</span>'+(p.email?'<small class="od-real" title="The e-mail of his account (the one above was typed at checkout)">Account: '+esc(p.email)+'</small>':'')+'</div></div></td>'+
    '<td><div class="od-prod"><b>'+esc(title)+'</b><small>'+esc(o.plan||'')+'</small>'+(p.chat_n?'<em class="od-chat">Chat · '+p.chat_n+'</em>':'')+'</div></td>'+
    '<td><b>PKR '+Number(o.amount).toLocaleString('en-US')+'</b>'+(b.name?'<small class="od-real">'+b.flag+' '+esc(b.sub?'about '+b.sub:b.name)+'</small>':'')+'</td>'+
    '<td>'+chipText(o.status)+'</td><td class="od-when">'+esc(uAgo(o.created_at))+'</td><td><button class="btn btn-ghost btn-sm" type="button" data-act="o-open" data-id="'+o.id+'">Details</button></td></tr>';
}
function ordTable(){
  var OL=ordList();O.shown=OL.map(function(o){return o.id});
  var rows=OL.map(ordRow).join('')||'<tr><td colspan="7" class="ad-muted">'+(O.q?'Nothing matches your search.':'No orders here yet.')+'</td></tr>';
  return '<div class="ad-tablewrap"><table class="ad-table u-table od-table"><thead><tr><th>Order ID</th><th>Customer</th><th>Product</th><th>Amount</th><th>Status</th><th>Placed</th><th>Action</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+(OL.length?'<div class="ad-btns" style="justify-content:flex-end"><button class="ad-link u-danger" type="button" data-act="o-delall">Delete all shown ('+OL.length+')</button></div>':'')+'<p class="ad-muted od-hint">Click an order to open all its details.</p>';
}
/* the side panel with every detail of one order */
function okey(o,x){return (x&&x.order_key)||((O.org||{})[o.id]||{}).order_key||''}
function ordHist(){
  var b='<div class="ad-card"><div class="od-top"><button class="btn btn-ghost btn-sm" type="button" data-act="o-hist-x">&larr; Orders</button></div><p class="ad-muted">Every order ever placed is kept here with the customer details, even after it is deleted or hidden from the customer. It cannot be edited or deleted.</p>';
  if(!O.hl){uApi('admin_order_history').then(function(r){O.hl=r||[];renderApp()},function(e){O.hl=[];O.hlErr=e.status===404?'Run the V2 update 1 SQL first.':(e.message||'Failed');renderApp()});return b+'<p class="ad-muted">Loading…</p></div>'}
  var rows=O.hl.map(function(x){return '<tr><td><b>'+esc(x.order_key||('#'+x.order_id))+'</b></td><td><b>'+esc(x.name||'')+'</b><span>'+esc(x.email||'')+'</span></td><td>'+esc(x.item||'')+'<span>'+esc(x.plan||'')+'</span></td><td>'+esc(x.amount||'')+'</td><td>'+chipC2(x.status)+(x.deleted_at?' <em class="chip danger">deleted</em>':'')+'</td><td>'+(x.rating&&window.SKRATE?SKRATE.html(x.rating,13):'')+'</td><td class="od-when">'+esc(uAgo(x.created_at))+'</td></tr>'}).join('')||'<tr><td colspan="7" class="ad-muted">'+esc(O.hlErr||'Nothing yet.')+'</td></tr>';
  return b+'<div class="ad-tablewrap"><table class="ad-table u-table od-table"><thead><tr><th>Code</th><th>Customer</th><th>Item</th><th>Amount</th><th>Status</th><th>Rating</th><th>Placed</th></tr></thead><tbody>'+rows+'</tbody></table></div></div>';
}
function chipC2(st){return '<em class="chip'+(st==='paid'?' ok':st==='cancelled'?' danger':'')+'">'+esc(st||'')+'</em>'}

/* where the customer ordered from: flag + country on the left, his own currency (live rate) on the right when it differs from PKR */
var FX=null;
function fxLoad(){if(FX!==null)return;FX=false;try{fetch('https://open.er-api.com/v6/latest/USD').then(function(r){return r.ok?r.json():null}).then(function(j){if(j&&j.rates&&j.rates.PKR){FX=j.rates;if(ui.tab==='orders')renderApp()}}).catch(function(){})}catch(e){}}
function flagOf(cc){cc=String(cc||'').toLowerCase();return /^[a-z]{2}$/.test(cc)?'<img class="flg" src="https://flagcdn.com/w40/'+cc+'.png" srcset="https://flagcdn.com/w80/'+cc+'.png 2x" alt="" loading="lazy" onerror="this.remove()">':''}
function cName(cc){try{return new Intl.DisplayNames(['en'],{type:'region'}).of(String(cc).toUpperCase())||cc}catch(e){return cc}}
function originLine(o){var b=orgBits(o);
  return '<div class="op-org"><span>'+(b.name?b.flag+' '+esc(b.name):'<i class="ad-muted">Country not recorded</i>')+'</span><small>'+(b.sub?'about '+esc(b.sub):'')+'</small></div>';
}
function estAct(a,t){
  var id=+t.dataset.id,days=function(sel){var v=($(sel)||{}).value;v=String(v==null?'':v).trim();return v===''?null:Math.round(+v)};
  var done=function(msg){flash(msg);loadOrders(1)},bad=function(er){flash(er.status===404?'Run the V2 update 11 SQL in Supabase first.':(er.message||'Failed.'),'err');renderApp()};
  if(a==='es-order'){var d=days('#es-d');if(d==null||!(d>=0&&d<=365)){flash('Write the days (0 to 365).','err');renderApp();return}uApi('admin_order_est_set',{p_order:id,p_days:d}).then(function(){done('Delivery time saved for this order.')},bad);return}
  if(a==='es-clear'){uApi('admin_order_est_set',{p_order:id,p_days:null}).then(function(){done('This order now uses the rule of its skill.')},bad);return}
  if(a==='es-user'){var o=O.list.filter(function(r){return r.id===id})[0],d2=days('#es-d'),u=o&&ppl(o).user_id;if(d2==null||!(d2>=0&&d2<=365)||!u){flash('Write the days (0 to 365).','err');renderApp();return}
    uApi('admin_est_set',{p_skill:String(o.plan||'').split(' - ')[0].trim(),p_days:d2,p_user:u}).then(function(){uApi('admin_order_est_set',{p_order:id,p_days:null}).then(function(){done('Saved for all of this customer\'s orders of this skill.')},bad)},bad);return}
  var back=function(msg){O.estd=null;flash(msg);renderApp()};
  if(a==='es-def'){var d3=days('#es-k'+t.dataset.i);if(d3==null||!(d3>=0&&d3<=365)){flash('Write the days (0 to 365).','err');renderApp();return}uApi('admin_est_set',{p_skill:t.dataset.sk,p_days:d3,p_user:null}).then(function(){back('Saved.')},bad);return}
  if(a==='es-defx'){uApi('admin_est_set',{p_skill:t.dataset.sk,p_days:null,p_user:null}).then(function(){back('Removed.')},bad);return}
  if(a==='es-ux'){uApi('admin_est_set',{p_skill:t.dataset.sk,p_days:null,p_user:t.dataset.u}).then(function(){back('Removed.')},bad);return}
  if(a==='es-add'){var nm=(($('#es-new')||{}).value||'').trim(),d4=days('#es-newd');if(!nm||d4==null||!(d4>=0&&d4<=365)){flash('Write the skill name and the days.','err');renderApp();return}uApi('admin_est_set',{p_skill:nm,p_days:d4,p_user:null}).then(function(){back('Saved.')},bad)}
}
function chAct(a,t){
  var id=+t.dataset.id,s=chS(id),f=s.form;
  if(a==='oc-poll'){f.poll=!f.poll;if(f.poll&&f.opts.length<2)f.opts=['',''];renderApp();return}
  if(a==='oc-oadd'){if(f.opts.length<8)f.opts.push('');renderApp();return}
  if(a==='oc-orm'){f.opts.splice(+t.dataset.i,1);renderApp();return}
  if(a==='oc-frm'){f.files.splice(+t.dataset.i,1);renderApp();return}
  if(a==='oc-open'){var w=window.open('','_blank');dlPostTo('sk-chat',{a:'get',order:id,path:t.dataset.p}).then(function(r){if(w)w.location.href=r.url;else window.location.href=r.url},function(e){if(w)w.close();flash(/not found|404|Failed to fetch/i.test(e.message||'')?'The sk-chat function is not deployed yet.':(e.message||'Could not open the file.'),'err');renderApp()});return}
  if(a==='oc-del'){ask('Delete this message? The customer will not see it any more.','Delete',true).then(function(ok){if(!ok)return;
    uApi('admin_chat_delete',{p_id:+t.dataset.m}).then(function(fl){var ps=(fl||[]).map(function(x){return x.path}).filter(Boolean);if(ps.length)dlPostTo('sk-chat',{a:'del',order:id,paths:ps}).catch(function(){});flash('Message deleted.');chLoad(id);renderApp()},function(e){flash(e.message||'Failed.','err');renderApp()})});return}
  if(a==='oc-send'){
    if(s.busy)return;var opts=f.poll?f.opts.map(function(v){return String(v||'').trim()}).filter(Boolean):[],n=f.files.length;
    if(f.poll&&opts.length<2){s.err='A poll needs at least 2 answers.';renderApp();return}
    if(!f.text.trim()&&!opts.length&&!n){s.err='Write a message first.';renderApp();return}
    s.busy='Sending…';s.err='';renderApp();
    var paths=[],chain=Promise.resolve();
    f.files.forEach(function(file,i){chain=chain.then(function(){s.busy='File '+(i+1)+' of '+n+'…';var b=$('[data-act="oc-send"]');if(b)b.textContent=s.busy;
      return dlPostTo('sk-chat',{a:'put',order:id,name:file.name,size:file.size,count:n}).then(function(r){return dlPut(r.put_url,file,function(pc){var b2=$('[data-act="oc-send"]');if(b2)b2.textContent='File '+(i+1)+' of '+n+' · '+pc+'%'}).then(function(){paths.push({path:r.path,name:file.name,size:file.size,type:file.type})})})})});
    chain.then(function(){return uApi('admin_chat_send',{p_order:id,p_body:f.text.trim(),p_poll:opts.length?opts:null,p_multi:!!f.multi&&opts.length>0,p_files:paths})}).then(function(){s.form=chNew();s.busy='';flash('Message sent. The customer sees a red dot on his order.');loadOrders(1);chLoad(id);renderApp()},function(e){s.busy='';s.err=e.status===404?'Run the V2 update 11 SQL in Supabase first.':(/not found|404|Failed to fetch/i.test(e.message||'')?'The sk-chat function is not deployed yet.':(e.message||'Could not send.'));renderApp()});
  }
}
function ordPick(cur){
  var k=O.pk||'all';
  return '<div class="opg-pk">'+sortSel('o-pk',k,[['all','All orders'],['common','Common orders'],['cco','CCO orders']],'Kind')+'<button class="btn btn-ghost btn-sm" type="button" data-act="o-sw">'+(O.sw?'Hide the list':'Switch order')+'</button></div>';
}
function ordSwitch(cur){
  if(!O.sw)return '';
  var L=O.list.slice().sort(cmpDate('created_at','new')),k=O.pk||'all',isC=function(o){return o.item==='CCO'};
  var f=L.filter(function(o){return k==='all'||(k==='cco')===isC(o)});
  return '<div class="opg-sw ad-tablewrap"><table class="ad-table u-table od-table"><thead><tr><th>Order ID</th><th>Customer</th><th>Product</th><th>Amount</th><th>Status</th><th>Placed</th><th></th></tr></thead><tbody>'+f.map(function(o){return ordRow(o).replace('class="od-row"','class="od-row'+(o.id===cur.id?' od-cur':'')+'"')}).join('')+'</tbody></table></div>';
}
function ordSide(){
  var o=O.open&&O.list.filter(function(r){return r.id===O.open})[0];if(!o)return '';
  var x=(O.extra&&O.extra[o.id])||null,p=ppl(o),m=function(l,v){return v?'<div class="op-f"><span>'+l+'</span><b>'+v+'</b></div>':''},isC=o.item==='CCO';
  var files=x&&x.files||[],img=/\.(png|jpe?g|gif|webp|avif|svg)$/i,pics=files.filter(function(f){return img.test(f.name||'')}),oth=files.filter(function(f){return !img.test(f.name||'')});
  var mb=function(f){return Math.max(0.1,Math.round((+f.size||0)/104857.6)/10)+' MB'};
  var acts='<div class="opg-act">'+(o.status!=='paid'?'<button class="btn btn-solid btn-sm" type="button" data-act="o-set" data-id="'+o.id+'" data-s="paid">Mark paid</button>':'')+(o.status!=='cancelled'?'<button class="btn btn-ghost btn-sm" type="button" data-act="o-set" data-id="'+o.id+'" data-s="cancelled">Cancel order</button>':'')+'<button class="btn btn-ghost btn-sm u-danger" type="button" data-act="o-del" data-id="'+o.id+'">Delete</button></div>';
  return '<div class="opg"><div class="opg-h"><div class="opg-t"><h2>Order #'+o.id+'</h2><p>'+esc(uAgo(o.created_at))+(okey(o,x)?' · '+esc(okey(o,x)):'')+'</p></div>'+chipText(o.status)+acts+ordPick(o)+'</div>'+ordSwitch(o)+'<div class="op-b"><div class="op-l">'+
   '<section><h4>Customer</h4><div class="op-who">'+avatarHtml(p.photo,o.name)+'<div><b>'+esc(o.name)+'</b><small class="od-real">'+(p.email?'Account: '+esc(p.email):'Account e-mail not available')+'</small></div></div><div class="op-g">'+m('Name',esc(o.name))+m('Email (typed at checkout)',esc(o.email))+(p.email?'<div class="op-f dim"><span>Account e-mail</span><b>'+esc(p.email)+'</b></div>':'')+m('Phone',esc(o.phone))+'</div></section>'+
   '<section><h4>Payment</h4><div class="op-g">'+m('Total','PKR '+Number(o.amount).toLocaleString('en-US'))+m('Method',esc(o.method))+m('Reference',esc(o.reference))+(o.points_used?m('Points used',o.points_used+' (PKR '+Number(o.discount).toLocaleString('en-US')+' off)'):'')+'</div>'+originLine(o)+'</section>'+
   '<section><h4>Order</h4><div class="op-g">'+m('Kind',isC?'Create Custom Order':'Common order')+m('Item',esc(o.plan))+m('Order Key',okey(o,x)?'<code>'+esc(okey(o,x))+'</code>':'')+m('Note',esc(o.note))+(x&&x.cancel_reason?m('Cancelled by customer',esc(x.cancel_reason)):'')+(x&&x.rating?m('Customer rating',(window.SKRATE?SKRATE.html(x.rating,15)+' ':'')+x.rating):'')+(x&&x.rating_comment?m('Rating comment',esc(x.rating_comment)):'')+'</div></section>'+
   '</div><div class="op-r">'+estSec(o)+
   (isC&&x?'<section><h4>Custom order brief</h4><p class="op-t">'+esc(x.title||'')+'</p><p class="op-d">'+esc(x.description||'')+'</p>'+
     '<h4>Uploaded files'+(files.length?' ('+files.length+')':'')+'</h4>'+(files.length?(pics.length?'<div class="op-pics">'+pics.map(function(f){return '<a href="'+esc(f.url)+'" target="_blank" rel="noopener noreferrer" title="'+esc(f.name)+'"><img src="'+esc(f.url)+'" alt="'+esc(f.name)+'" loading="lazy"></a>'}).join('')+'</div>':'')+(oth.length?'<ul class="op-files">'+oth.map(function(f){return '<li><a href="'+esc(f.url)+'" target="_blank" rel="noopener noreferrer"><b>'+esc(f.name)+'</b><span>'+mb(f)+'</span></a></li>'}).join('')+'</ul>':''):'<p class="ad-muted">No files were uploaded.</p>')+'</section>':'')+
   '<section><h4>Files for the customer</h4>'+(isC?'<p class="op-d">Upload the finished files here. Then press <b>Send download link</b>.</p>':'<p class="op-d">Projects bought: <span class="dl-items" data-oi="'+o.id+'">…</span>. Their files are packed into a zip automatically. You can add extra files here too.</p>')+dlBox('order',String(o.id),'Orders/order-'+((x&&x.order_key)||o.id))+(o.status==='paid'?'<div class="ad-btns" style="justify-content:flex-start;margin-top:.6rem"><button class="btn btn-solid btn-sm" type="button" data-act="o-sendfiles" data-id="'+o.id+'">Send download link</button></div>':'<p class="op-d">Mark the order paid first, then you can send the download link.</p>')+'</section>'+
   '<section><h4>Tracking steps</h4>'+trkCell(o)+'</section>'+
   chatSec(o)+'</div></div></div>';
}
/* delivery time of one order (the customer sees "Estimated delivery") */
function estSec(o){
  var p=ppl(o),sk=String(o.plan||'').split(' - ')[0].trim(),own=p.est_days!=null,eff=p.est;
  return '<section><h4>Delivery time</h4><p class="op-d">The customer sees this as <b>Estimated delivery</b>. Now: '+(eff!=null?'<b>'+eff+' day'+(+eff===1?'':'s')+'</b> '+(own?'(set for this order)':'(from your rule for this skill)'):'<b>not set</b>')+'.</p>'+
    '<div class="est-f"><input type="number" id="es-d" min="0" max="365" inputmode="numeric" placeholder="Days" value="'+(eff!=null?eff:'')+'"><button class="btn btn-solid btn-sm" type="button" data-act="es-order" data-id="'+o.id+'">Save for this order</button>'+
    (p.user_id&&sk?'<button class="btn btn-ghost btn-sm" type="button" data-act="es-user" data-id="'+o.id+'">All &ldquo;'+esc(sk)+'&rdquo; orders of this customer</button>':'')+(own?'<button class="ad-link" type="button" data-act="es-clear" data-id="'+o.id+'">Clear</button>':'')+'</div></section>';
}
/* every skill: default delivery time, and rules for single customers */
function estView(){
  var b='<div class="ad-card"><div class="od-top"><button class="btn btn-ghost btn-sm" type="button" data-act="o-est-x">&larr; Orders</button></div><p class="ad-muted">The default delivery time of each skill. Customers see it on their order as <b>Estimated delivery</b> (counted from the day they ordered). You can still change it for one order or one customer inside the order.</p>';
  if(!O.estd){uApi('admin_est_list').then(function(r){O.estd=r||{skills:[],rows:[]};renderApp()},function(e){O.estd={skills:[],rows:[],err:e.status===404?'Run the V2 update 11 SQL first.':(e.message||'Failed')};renderApp()});return b+'<p class="ad-muted">Loading…</p></div>'}
  var D=O.estd,def={},users=[];(D.rows||[]).forEach(function(r){if(r.user_id)users.push(r);else def[r.skill]=r.days});
  var names=(D.skills||[]).slice();Object.keys(def).forEach(function(k){if(!names.some(function(n){return n.toLowerCase()===k}))names.push(k)});
  var rows=names.map(function(n,i){var k=n.toLowerCase(),v=def[k];return '<tr><td><b>'+esc(n)+'</b></td><td><input type="number" class="es-in" id="es-k'+i+'" min="0" max="365" inputmode="numeric" placeholder="Not set" value="'+(v!=null?v:'')+'"> <span class="ad-muted">days</span></td><td><button class="btn btn-solid btn-sm" type="button" data-act="es-def" data-sk="'+esc(n)+'" data-i="'+i+'">Save</button>'+(v!=null?' <button class="ad-link" type="button" data-act="es-defx" data-sk="'+esc(n)+'">Remove</button>':'')+'</td></tr>'}).join('')||'<tr><td colspan="3" class="ad-muted">No skills have been ordered yet. Add one below.</td></tr>';
  var ur=users.map(function(r){return '<tr><td><b>'+esc(r.email||r.user_id)+'</b></td><td>'+esc(r.skill)+'</td><td>'+r.days+' days</td><td><button class="ad-link u-danger" type="button" data-act="es-ux" data-sk="'+esc(r.skill)+'" data-u="'+esc(r.user_id)+'">Remove</button></td></tr>'}).join('');
  return b+(D.err?'<p class="ad-msg warn">'+esc(D.err)+'</p>':'')+'<div class="ad-tablewrap"><table class="ad-table u-table"><thead><tr><th>Skill</th><th>Default delivery time</th><th></th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
    '<div class="est-f" style="margin-top:.8rem"><input type="text" id="es-new" maxlength="60" placeholder="Another skill name"><input type="number" id="es-newd" min="0" max="365" inputmode="numeric" placeholder="Days"><button class="btn btn-ghost btn-sm" type="button" data-act="es-add">Add</button></div>'+
    (ur?'<h4 class="est-h">Rules for single customers</h4><div class="ad-tablewrap"><table class="ad-table u-table"><thead><tr><th>Customer</th><th>Skill</th><th>Time</th><th></th></tr></thead><tbody>'+ur+'</tbody></table></div>':'')+'</div>';
}
/* ---------------- the order chat: only the admin writes ---------------- */
var CH={};
function chNew(){return {text:'',poll:false,opts:['',''],multi:false,files:[]}}
function chS(id){return CH[id]||(CH[id]={list:undefined,form:chNew(),busy:'',err:''})}
function chLoad(id){var s=chS(id);s.list=null;uApi('admin_chat_list',{p_order:id}).then(function(r){s.list=r||[];s.err='';if(O.open===id&&ui.tab==='orders')renderApp()},function(e){s.list=[];s.err=e.status===404?'Run the V2 update 11 SQL first.':(e.message||'Could not load the chat.');if(O.open===id&&ui.tab==='orders')renderApp()})}
/* the customer's poll answers: re-read the open order's chat every 15 s (no flicker, only repaint when something changed) */
setInterval(function(){try{if(document.hidden||!loggedIn()||ui.tab!=='orders'||!O.open)return;var id=O.open,s=chS(id);if(!s||!Array.isArray(s.list))return;
  if(document.activeElement&&/^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName)&&document.activeElement.value)return;
  uApi('admin_chat_list',{p_order:id}).then(function(r){r=r||[];if(O.open!==id||JSON.stringify(r)===JSON.stringify(s.list))return;s.list=r;renderApp()},function(){})}catch(e){}},6000);
function chMsg(o,m){
  var h='<div class="ch2-m"><div class="ch2-b">'+(m.body?'<p>'+esc(m.body)+'</p>':'');
  if(m.files&&m.files.length)h+='<div class="ch2-f">'+m.files.map(function(f){return '<button type="button" class="ch2-file" data-act="oc-open" data-id="'+o.id+'" data-p="'+esc(f.path)+'">'+esc(f.name)+' <small>'+fsize(f.size)+'</small></button>'}).join('')+'</div>';
  if(m.kind==='poll'){var pk=m.picks||[];h+='<div class="ch2-poll"><small>'+(m.multi?'The customer can choose more than one answer':'The customer can choose one answer')+'</small>'+(m.options||[]).map(function(t,i){var on=pk.indexOf(i)>-1;return '<div class="ch2-o'+(on?' on':'')+'"><span>'+(on?'<svg class="ch2-tk" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11"/><path d="M7 12.5l3.2 3.2L17 9"/></svg>':'')+esc(t)+'</span><b>'+(on?'Chosen'+(m.picked_at?' · '+esc(dtFmt(m.picked_at)):''):'')+'</b></div>'}).join('')+'<small>'+(m.picks?'The customer answered: <b>'+m.picks.map(function(i){return esc((m.options||[])[i]||'')}).join(', ')+'</b>':'No answer yet. This updates by itself every few seconds.')+'</small></div>'}
  return h+'</div><footer><small>'+esc(dtFmt(m.created_at))+'</small><button class="ad-link u-danger" type="button" data-act="oc-del" data-id="'+o.id+'" data-m="'+m.id+'">Delete</button></footer></div>';
}
function chatSec(o){
  var s=chS(o.id);if(s.list===undefined)chLoad(o.id);var f=s.form;
  var msgs=s.list===undefined||s.list===null?'<p class="ad-muted">Loading…</p>':(s.list.length?s.list.map(function(m){return chMsg(o,m)}).join(''):'<p class="ad-muted">No message yet.</p>');
  var poll=f.poll?'<div class="ch2-pl"><p class="ad-muted">The text above is the question. Write the answers:</p>'+f.opts.map(function(v,i){return '<div class="ch2-oi"><input type="text" class="ch-o" data-i="'+i+'" maxlength="80" placeholder="Answer '+(i+1)+'" value="'+esc(v)+'">'+(f.opts.length>2?'<button type="button" class="ad-link" data-act="oc-orm" data-id="'+o.id+'" data-i="'+i+'" aria-label="Remove answer">&times;</button>':'')+'</div>'}).join('')+(f.opts.length<8?'<button type="button" class="ad-link" data-act="oc-oadd" data-id="'+o.id+'">+ Add an answer</button>':'')+
    '<div class="ch2-mu"><label><input type="radio" name="ch-mu" value="0"'+(f.multi?'':' checked')+'> One answer</label><label><input type="radio" name="ch-mu" value="1"'+(f.multi?' checked':'')+'> More than one answer</label></div></div>':'';
  var chips=f.files.length?'<div class="ch2-f">'+f.files.map(function(x,i){return '<span class="ch2-file">'+esc(x.name)+' <small>'+fsize(x.size)+'</small> <button type="button" class="ad-link" data-act="oc-frm" data-id="'+o.id+'" data-i="'+i+'" aria-label="Remove file">&times;</button></span>'}).join('')+'</div>':'';
  return '<section class="op-wide ch2"><h4>Automate ECO chat</h4><p class="op-d">You write to the customer here. He sees a red dot on his order, opens it, and reads your message. He cannot write back, but he can answer your polls. Pictures and videos go to Cloudflare in <code>chat/chat-order-'+esc(okey(o,O.extra&&O.extra[o.id])||'code')+'-number of files</code>.</p>'+
    '<div class="ch2-l">'+msgs+'</div>'+
    '<div class="ch2-c"><textarea id="ch-t" maxlength="1500" rows="3" placeholder="Write a message to the customer">'+esc(f.text)+'</textarea>'+poll+chips+
    '<div class="ch2-bar"><label class="btn btn-ghost btn-sm">Add pictures or videos<input type="file" id="ch-f" multiple accept="image/*,video/*" hidden></label><button type="button" class="btn btn-ghost btn-sm" data-act="oc-poll" data-id="'+o.id+'">'+(f.poll?'Remove poll':'Add poll')+'</button><button type="button" class="btn btn-solid btn-sm" data-act="oc-send" data-id="'+o.id+'"'+(s.busy?' disabled':'')+'>'+(s.busy||'Send')+'</button></div>'+
    '<p class="ad-msg'+(s.err?' warn':'')+'" id="ch-m">'+esc(s.err||'')+'</p></div></section>';
}
function chipText(st){return '<em class="chip'+(st==='paid'?' ok':st==='cancelled'?' danger':'')+'">'+esc(st)+'</em>'}
/* ---------------- feedback: comments, complaints and appeals ---------------- */
var F={state:'idle',list:[],ap:[],err:'',kind:'all',reply:null,av:'open',sort:'new'};
function fbSort(L){return L.slice().sort(F.sort==='old'?cmpDate('created_at','old'):F.sort==='high'?function(a,b){return (b.rating||0)-(a.rating||0)||cmpDate('created_at','new')(a,b)}:F.sort==='low'?function(a,b){return (a.rating||9)-(b.rating||9)||cmpDate('created_at','new')(a,b)}:cmpDate('created_at','new'))}
function starsHtml(n){n=+n;if(!(n>=0))n=0;if(window.SKRATE)return SKRATE.html(n,16);var f=Math.round(n),o='';for(var i=0;i<5;i++)o+=i<f?'★':'☆';return '<span class="rt-fb" title="'+n+' / 5">'+o+'</span>'}
function loadFeedback(quiet){
  if(!quiet){F.state='loading';renderApp()}
  Promise.all([uApi('admin_list_feedback'),uApi('admin_list_appeals').catch(function(){return []}),uApi('admin_feedback_x').catch(function(){return []})]).then(function(r){F.list=r[0]||[];var fx={};(r[2]||[]).forEach(function(z){fx[z.id]=z.rating_x});F.list.forEach(function(f){if(fx[f.id]!=null)f.rating=+fx[f.id]});F.ap=r[1]||[];F.state='ready';renderApp()},
    function(e){F.state=(e.status===404?'nosql':(e.message==='noauth'?'noauth':'error'));F.err=e.message||'';renderApp()});
}
function fbStamp(){var m=0;F.list.concat(F.ap.filter(function(x){return x.status==='open'})).forEach(function(z){var t=+new Date(z.created_at)||0;if(t>m)m=t});return m}
function fbNew(){var s;try{s=localStorage.getItem('sk_fb_seen')}catch(e){}if(s==null)return false;s=+s||0;return fbStamp()>s}
function fbSeen(){try{localStorage.setItem('sk_fb_seen',String(fbStamp()||Date.now()))}catch(e){}}
function fbPoll(){
  if(!ME||ME.review||document.hidden||!canTab('feedback')||!loggedIn())return;
  var was=fbNew();
  Promise.all([uApi('admin_list_feedback'),uApi('admin_list_appeals').catch(function(){return []})]).then(function(r){
    F.list=r[0]||[];F.ap=r[1]||[];if(F.state==='idle')F.state='ready';
    try{if(localStorage.getItem('sk_fb_seen')==null)fbSeen()}catch(e){}
    if(ui.tab==='feedback')fbSeen();
    if(fbNew()!==was&&ui.tab!=='feedback'&&!(document.activeElement&&/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)))renderApp()
  },function(){})
}
setTimeout(fbPoll,5000);setInterval(fbPoll,60000);
function fsize(n){n=+n||0;return n>=1048576?(n/1048576).toFixed(n>=10485760?0:1)+' MB':Math.max(1,Math.round(n/1024))+' KB'}
function openFile(path,name){
  var S=window.skUser;if(!S)return;
  S.token().then(function(t){return S.api('/storage/v1/object/sign/feedback-files/'+path.split('/').map(encodeURIComponent).join('/'),{method:'POST',token:t,body:{expiresIn:300}})}).then(function(j){
    var base=(window.SK_CFG.url||'').replace(/\/+$/,'')+'/storage/v1';
    var a=document.createElement('a');a.href=base+j.signedURL+'&download='+encodeURIComponent(name||'file');a.rel='noopener';document.body.appendChild(a);a.click();a.remove();
  },function(){flash('Could not open the file. Run supabase-files.sql in Supabase first.','err');renderApp()});
}
function fbCard(f){
  var mail='mailto:'+encodeURIComponent(f.email)+'?subject='+encodeURIComponent('Re: your '+f.kind+' on SkillsKnowledge');
  return '<article class="fb'+(f.status==='done'?' done':'')+'"><header><em class="chip '+(f.kind==='complaint'?'danger':'ok')+'">'+esc(f.kind)+'</em>'+(f.rating?starsHtml(f.rating):'')+'<span class="fb-from">'+esc(f.email)+'</span><span class="fb-date">'+esc(uAgo(f.created_at))+'</span><em class="chip'+(f.status==='done'?' ok':f.status==='read'?'':' warn')+'">'+esc(f.status==='new'?'New':f.status==='read'?'Read':'Done')+'</em></header>'+
    (function(){var m=/^Title: ([^\n]*)\n\n([\s\S]*)$/.exec(f.message||'');return m?'<h4 class="fb-title">'+esc(m[1])+'</h4><p class="fb-msg">'+esc(m[2])+'</p>':'<p class="fb-msg">'+esc(f.message)+'</p>'})()+
    (f.files&&f.files.length?'<ul class="fb-files" aria-label="Attachments">'+f.files.map(function(x){return '<li><button type="button" class="fb-file" data-act="f-file" data-path="'+esc(x.path)+'" data-name="'+esc(x.name)+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.5l-8.5 8.5a5.5 5.5 0 01-7.8-7.8l9-9a3.7 3.7 0 015.2 5.2l-9 9a1.8 1.8 0 01-2.6-2.6l8.3-8.3"/></svg><span>'+esc(x.name)+'</span><em>'+fsize(x.size)+'</em></button></li>'}).join('')+'</ul>':'')+
    (f.reply?'<div class="fb-reply"><b>Your reply</b><p>'+esc(f.reply)+'</p></div>':'')+
    (F.reply===f.id?'<form class="fb-form" data-id="'+f.id+'"><textarea id="f-text" rows="4" maxlength="1000" placeholder="Write your reply" aria-label="Your reply">'+esc(f.reply||'')+'</textarea><div class="ad-btns"><button class="btn btn-solid btn-sm" type="submit">Save reply</button><a class="btn btn-ghost btn-sm" href="'+mail+'" data-act="f-mail" data-id="'+f.id+'">Send by email</a><button class="btn btn-ghost btn-sm" type="button" data-act="f-reply" data-id="">Cancel</button></div></form>':
     '<footer><button class="ad-link" type="button" data-act="f-reply" data-id="'+f.id+'">'+(f.reply?'Edit reply':'Reply')+'</button><button class="dd-btn" type="button" data-act="f-menu" data-id="'+f.id+'"><span>Actions</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button></footer>')+'</article>';
}
function appealCard(x){
  var n=x.display_name||(x.email||'').split('@')[0],open=x.status==='open';
  return '<div class="u-appeal"><div><b>'+esc(n)+'</b> <span>'+(x.username?'@'+esc(x.username)+' · ':'')+esc(x.email)+' · '+esc(uAgo(x.created_at))+'</span>'+' <em class="chip'+(x.kind==='email'?'':' bad')+'">'+({points:'Points blocked',orders:'Orders blocked',email:'Email not verified'}[x.kind]||'Account blocked')+'</em>'+(x.code?' <em class="chip">Code '+esc(x.code)+'</em>':'')+(open?'':' <em class="chip">Closed</em>')+'</div><p>'+esc(x.message)+'</p>'+
    (open?'<div class="u-act"><button class="ad-link" type="button" data-act="u-appeal-ok" data-id="'+esc(x.id)+'" data-uid="'+esc(x.user_id)+'" data-kind="'+esc(x.kind||'account')+'" data-code="'+esc(x.code||'')+'">'+({points:'Unblock Points and close',orders:'Unblock orders and close',email:'Verify email and close'}[x.kind]||'Unblock and close')+'</button><button class="ad-link u-danger" type="button" data-act="u-appeal-no" data-id="'+esc(x.id)+'">Reject</button></div>':'')+'</div>';
}
function tabFeedback(){
  fbSeen();
  var h='<div class="ad-head"><div><h1>Feedback</h1><p class="ad-muted">Comments with a rating, complaints and appeals from the website.</p></div></div>';
  if(F.state==='idle'){loadFeedback();return stateCard(h,'loading')}
  if(F.state!=='ready')return stateCard(h,F.state,F.err,'Feedback','f-refresh');
  var cm=F.list.filter(function(f){return f.kind==='comment'}),cp=F.list.filter(function(f){return f.kind==='complaint'}),rated=cm.filter(function(f){return f.rating}),
      avg=rated.length?(rated.reduce(function(a,f){return a+f.rating},0)/rated.length).toFixed(1):'-',openAp=F.ap.filter(function(x){return x.status==='open'}).length;
  var segs=[['all','All',F.list.length],['comment','Comments',cm.length],['complaint','Complaints',cp.length],['appeal','Appeals',openAp]];
  var body;
  if(F.kind==='appeal'){
    var cur=F.ap.filter(function(x){return x.status==='open'}),old=F.ap.filter(function(x){return x.status!=='open'}),L=fbSort(F.av==='closed'?old:cur);
    body='<div class="seg seg-sub" role="tablist" aria-label="Appeals">'+[['open','Current',cur.length],['closed','Closed',old.length]].map(function(s){return '<button type="button" role="tab" data-act="f-av" data-v="'+s[0]+'"'+(F.av===s[0]?' aria-current="true"':'')+'>'+s[1]+cnt(F.av===s[0],s[2])+'</button>'}).join('')+'</div>'+
      (L.length?'<div class="u-appeals">'+L.map(appealCard).join('')+'</div>':'<p class="ad-muted ad-empty">'+(F.av==='closed'?'No closed appeals.':'No current appeals.')+'</p>')}
  else{var all=F.list.filter(function(f){return F.kind==='all'||f.kind===F.kind}),cur2=all.filter(function(f){return f.status!=='done'}),old2=all.filter(function(f){return f.status==='done'}),shown=fbSort(F.av==='closed'?old2:cur2);
    body='<div class="seg seg-sub" role="tablist" aria-label="Status">'+[['open','Current',cur2.length],['closed','Done',old2.length]].map(function(s){return '<button type="button" role="tab" data-act="f-av" data-v="'+s[0]+'"'+(F.av===s[0]?' aria-current="true"':'')+'>'+s[1]+cnt(F.av===s[0],s[2])+'</button>'}).join('')+'</div>'+
      (shown.length?'<div class="fb-list">'+shown.map(fbCard).join('')+'</div>':'<p class="ad-muted ad-empty">'+(F.av==='closed'?'Nothing marked done yet.':'Nothing waiting for you.')+'</p>')}
  return h+'<div class="ad-kpis">'+[['Comments',cm.length],['Average rating',avg],['Complaints',cp.length],['Open appeals',openAp]].map(function(k){return '<div class="ad-kpi"><div><span>'+k[0]+'</span><b>'+k[1]+'</b></div></div>'}).join('')+'</div>'+
    '<div class="ad-card"><div class="seg" role="tablist" aria-label="Show">'+segs.map(function(s){return '<button type="button" role="tab" data-act="f-kind" data-v="'+s[0]+'"'+(F.kind===s[0]?' aria-current="true"':'')+'>'+s[1]+cnt(F.kind===s[0],s[2])+'</button>'}).join('')+'</div>'+
    '<div class="fb-part"><div class="u-bar fb-sortbar"><span class="ad-muted">Sort</span>'+sortSel('f-sort',F.sort,[['new','Newest first'],['old','Oldest first']].concat(F.kind==='appeal'?[]:[['high','Highest rating'],['low','Lowest rating']]),'Sort feedback')+'</div>'+body+'</div></div>';
}
function fbMenu(btn,id){
  var f=F.list.filter(function(x){return x.id===id})[0];if(!f)return;
  var it=[];
  if(f.status==='new')it.push({v:'read',t:'Mark as read'});
  if(f.status!=='done')it.push({v:'done',t:'Mark as done'});else it.push({v:'new',t:'Reopen as new'});
  it.push({v:'copy',t:'Copy email address'},{v:'del',t:'Delete',danger:true});
  pop(btn,it,function(v){
    if(v==='copy'){(navigator.clipboard?navigator.clipboard.writeText(f.email):Promise.reject()).then(function(){flash('Email address copied.');renderApp()},function(){flash(f.email);renderApp()});return}
    if(v==='del'){ask('Delete this message for good?','Delete',true).then(function(ok){if(ok)uApi('admin_delete_feedback',{p_id:id}).then(function(){(f.files||[]).forEach(function(x){var S=window.skUser;S.token().then(function(tk){return S.api('/storage/v1/object/feedback-files/'+x.path.split('/').map(encodeURIComponent).join('/'),{method:'DELETE',token:tk})}).catch(function(){})});flash('Deleted.');loadFeedback(true)},function(e){flash(e.message||'Failed.','err');renderApp()})});return}
    uApi('admin_set_feedback',{p_id:id,p_status:v}).then(function(){loadFeedback(true)},function(e){flash(e.message||'Failed.','err');renderApp()});
  });
}
function cnt(on,n){return on&&n>0?'<i>'+n+'</i>':''}
var TABS=[['overview','Overview'],['analysis','Analysis'],['orders','Orders'],['fees','Charges / Fees'],['points','Points'],['notify','Notifications'],['feedback','Feedback'],['app','App'],['store','Apps'],['users','Users'],['chat','Chat'],['requests','Requests'],['team','Team'],['live','Website control'],['uploads','Uploads'],['activity','Activity'],['admins','Owner and admins'],['security','Security'],['reset','Reset and backup']];
NAVI.reset='<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>';NAVI.uploads='<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M3 15l5-4 4 3 3-2 6 5M12 21v-3"/>';NAVI.chat='<path d="M4 5h16v11H9l-5 4z"/>';NAVI.requests='<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 13h5"/>';NAVI.live='<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>';NAVI.team='<circle cx="9" cy="8" r="3"/><path d="M3 20c0-4 3-6 6-6s6 2 6 6"/><circle cx="17" cy="9" r="2.5"/>';NAVI.profile='<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.5 3.6-7 8-7s8 2.5 8 7"/>';
var TABPERM={uploads:['content'],analysis:['analysis','orders','points'],orders:['orders'],fees:['orders'],points:['points'],notify:['notify'],feedback:['feedback'],content:['content'],pages:['pages'],app:['app'],store:['store'],users:['users'],settings:['pages'],publish:['content','pages'],live:['content','pages']};
/* the owner sees everything; an admin sees only the sections the owner switched on; owner pages are never shown to admins */
function canTab(id){
  if(ME&&ME.is_owner)return id!=='team';
  if(id==='reset')return !!(RS.acc&&(RS.acc.l1||RS.acc.l2||RS.acc.l3||(RS.acc.sec||[]).length));
  if(id==='admins'||id==='security')return false;
  if(id==='overview'||id==='chat'||id==='requests'||id==='profile'||id==='activity')return !(ME&&ME.review);
  if(id==='team')return rankOf()==='aadmin';
  var need=TABPERM[id]||[],have=(ME&&ME.perms)||[];
  return need.some(function(p){return have.indexOf(p)>-1});
}
var ACC={state:'idle',list:[],err:'',open:null};
var RD=null; /* default rights of each rank, set by the owner (falls back to the built-in lists until loaded) */
function rankDef(r){return (RD&&RD[r])||RCAP[r]||[]}
var animT=0;
/* how the admin page looks for this person: size and the side panel (kept in this browser only) */
var VW={z:'s',nav:true,th:'',col:'',cm:'a'};
try{var vv=JSON.parse(localStorage.getItem('sk_adm_view')||'null');if(vv){if(/^[sml]$/.test(vv.z))VW.z=vv.z;VW.nav=vv.nav!==false;if(vv.th==='dark'||vv.th==='light')VW.th=vv.th;if(/^#[0-9a-f]{6}$/i.test(vv.col||''))VW.col=vv.col;if(/^[bia]$/.test(vv.cm||''))VW.cm=vv.cm}}catch(e){}
function saveView(){try{localStorage.setItem('sk_adm_view',JSON.stringify(VW))}catch(e){}}
function themeNow(){return VW.th||((window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light')}
var PAL=[['#7c3aed','Purple'],['#2563eb','Blue'],['#0891b2','Teal'],['#16a34a','Green'],['#ea580c','Orange'],['#dc2626','Red'],['#db2777','Pink'],['#111827','Black']];
function applyColour(){var b=document.body.style,c=VW.col;['--acc','--on-acc','--ic'].forEach(function(k){b.removeProperty(k)});if(!c)return;
  var r=parseInt(c.slice(1,3),16),g=parseInt(c.slice(3,5),16),bl=parseInt(c.slice(5,7),16),lum=(0.299*r+0.587*g+0.114*bl)/255,dark=themeNow()==='dark',base=dark?'#9d6cff':'#7c3aed';
  if(VW.cm!=='i'){b.setProperty('--acc',c);b.setProperty('--on-acc',lum>0.62?'#0b0b0e':'#fff')}
  b.setProperty('--ic',VW.cm==='b'?base:c)}
function palPop(btn){var o=document.getElementById('pal-pop');if(o){o.remove();return}
  o=document.createElement('div');o.id='pal-pop';o.className='pal';o.setAttribute('role','dialog');o.setAttribute('aria-label','Admin colours');
  var draw=function(){o.innerHTML='<p class="pal-t">Admin colour</p><div class="pal-sw">'+PAL.map(function(p){return '<button type="button" class="pal-c'+(VW.col===p[0]?' on':'')+'" data-pc="'+p[0]+'" style="background:'+p[0]+'" title="'+p[1]+'" aria-label="'+p[1]+'"></button>'}).join('')+'</div><div class="seg pal-m" role="group" aria-label="Where to use it">'+[['b','Buttons'],['i','Icons'],['a','Both']].map(function(m){return '<button type="button" data-pm="'+m[0]+'"'+(VW.cm===m[0]?' aria-current="true"':'')+'>'+m[1]+'</button>'}).join('')+'</div><button type="button" class="ad-link" data-pc="">Back to the original purple</button>'};
  draw();document.body.appendChild(o);
  o.addEventListener('click',function(e){var c=e.target.closest('[data-pc]'),m=e.target.closest('[data-pm]');if(c){VW.col=c.dataset.pc;saveView();applyColour();draw()}if(m){VW.cm=m.dataset.pm;saveView();applyColour();draw()}});
  setTimeout(function(){document.addEventListener('click',function f(e){if(!o.contains(e.target)&&!btn.contains(e.target)){o.remove();document.removeEventListener('click',f)}})},0)}
function applyView(){document.body.dataset.z=VW.z;document.body.classList.toggle('nav-off',!VW.nav);document.documentElement.dataset.theme=document.body.dataset.v==='app'?themeNow():'light';applyColour()}
/* only the part under a heading fades; the rest of the page and the side panel stay still */
function smoothPart(fn,sel){
  clearTimeout(animT);
  var el=app.querySelector(sel);
  if(!el||(window.matchMedia&&matchMedia('(prefers-reduced-motion:reduce)').matches)){fn();renderApp();return}
  el.classList.add('pt-out');
  animT=setTimeout(function(){fn();renderApp();var n=app.querySelector(sel);if(n){n.classList.add('pt-in');setTimeout(function(){n.classList.remove('pt-in')},700)}},180);
}
/* a look-only visit: only a short home page, no side panel, nothing to touch */
function renderReview(){
  acts.innerHTML='<button class="btn btn-ghost btn-sm" type="button" data-act="logout">Log out</button>';
  app.dataset.shell='';
  var rv=reviewInfo(),left=rv?Math.max(0,Math.ceil((rv.until-Date.now())/1000)):0;
  app.innerHTML='<div class="rv"><section class="rv-card"><p class="rv-eye">Under verification</p><h1>Your account is being checked</h1>'+
    '<p class="rv-p">You can look around, but nothing can be opened or changed. When the time ends you are logged out and this code stops working.</p>'+
    '<div class="rv-time"><b id="rv-left">'+Math.floor(left/60)+':'+('0'+left%60).slice(-2)+'</b><span>left</span></div>'+
    '<div class="ow-rows"><div class="cc-r"><span>Email</span><b>'+esc(ME.email||'')+'</b></div><div class="cc-r"><span>Username</span><b>'+esc(ME.username?'@'+ME.username:'Not set')+'</b></div><div class="cc-r"><span>Last login</span><b>'+(ME.last_login?esc(dtFmt(ME.last_login)):'First time')+'</b></div></div></section></div>';
}
/* fade the old view out, then draw the new one and let it fade in (about 0.8 s in total) */
function smooth(fn){
  clearTimeout(animT);
  if(window.matchMedia&&matchMedia('(prefers-reduced-motion:reduce)').matches){fn();return}
  var m=app.querySelector('.ad-main');if(m)m.classList.add('ad-out');
  animT=setTimeout(function(){fn();ui.anim=1;renderApp();ui.anim=0;app.classList.add('ad-anim');setTimeout(function(){app.classList.remove('ad-anim')},1200)},m?240:0);
}
function goTab(t){
  if(t==='content'&&ui.tab!=='content'){ideEnter(function(){ui.tab='content';ui.edit=null;renderApp()});return}
  var go=function(){
    ui.tab=t;ui.edit=null;try{if(t!=='content')sessionStorage.setItem('sk_adm_tab',t)}catch(e){}
    if((t==='users'||t==='admins')&&U.state!=='ready')U.state='idle';
  };
  if(ui.tab==='content'||t==='content'){go();renderApp();return}
  smooth(go);
}
function brand(name,role){var o=document.querySelector('.ad-owner');if(!o)return;var b=o.querySelector('b'),e=o.querySelector('em');if(b)b.textContent=name;if(e)e.textContent=role;var sv=o.querySelector('svg.vb');if(sv)sv.setAttribute('class','vb vb-'+(role==='vAdmin'?'v':role==='S Admin'?'s':'a'))}
var BELL_ON=false;function pollBellOnce(){if(!BELL_ON){BELL_ON=true;pollBell()}}
function renderApp(){
  pingAdmin();
  applyView();brand(meName(),ME&&ME.review?'Checking':RANKN[rankOf()]);if(!ME||!ME.review)pollBellOnce();
  if(ME&&ME.review){renderReview();return}
  var pend=false;
  if(!canTab(ui.tab)){if(ME&&!ME.limited)ui.tab='overview';else pend=true}
  if(!pend&&ui.tab==='content'&&renderStudio())return;
  delete document.body.dataset.studio;
  acts.innerHTML='<a class="btn btn-ghost btn-sm" href="'+SITE+'" target="_blank" rel="noopener">Preview site</a><button class="btn btn-solid btn-sm" type="button" data-act="publish" title="Choose where to save the file that makes your changes live">'+(rankOf()==='vadmin'?'Send for approval':'Publish')+(dirty()?' •':'')+'</button><button class="btn btn-ghost btn-sm" type="button" data-act="logout">Log out</button>';
  var oldBk=document.getElementById('up-bk');if(oldBk)oldBk.remove();
  if(ui.tab==='orders'&&O.open){var ob=document.querySelector('.ad-bar');if(ob)ob.insertAdjacentHTML('afterbegin','<button class="up-bk up-bk-t" id="up-bk" type="button" data-act="o-close" aria-label="Back to all orders"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>All orders</span></button>')}
  if(ui.tab==='uploads'&&LV.state==='ready'&&Object.keys(UP.open).some(function(k){return UP.open[k]})){var bb=document.querySelector('.ad-bar');if(bb)bb.insertAdjacentHTML('afterbegin','<button class="up-bk" id="up-bk" type="button" data-act="up-closeall" aria-label="Back to the card list" title="Back to the card list"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>')}
  acts.insertAdjacentHTML('afterbegin','<button class="th-sw" type="button" data-act="v-pal" aria-label="Admin colours" title="Admin colours"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.7-.8 1.7-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H17a4 4 0 0 0 4-4c0-4.4-4-8.2-9-8.2z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7" r="1"/></svg></button><button class="th-sw" type="button" data-act="v-theme" aria-label="Switch between light and dark" title="Light or dark"><svg class="sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/></svg><svg class="moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg></button>'+bellBtn()+'<button class="btn btn-ghost btn-sm" type="button" data-act="v-size" title="Make the admin page smaller or bigger">Size</button>');
  var ptl=document.getElementById('ad-pt');if(ptl){var tt=TABS.filter(function(t){return t[0]===ui.tab})[0];ptl.textContent=tt?tt[1]:'Profile'}
  var GRP=[['Overview',['overview','analysis']],['Business',['orders','fees','points','store','app']],['People',['users','chat','requests','feedback','notify','team']],['Website',['live','uploads']],['Account',['activity','admins','security','reset']]];
  var navBadge=function(id){var cn=id==='chat'?chatUnread():0;if(cn)return '<em class="cn">'+cn+'</em>';if(id==='orders'&&ui.tab!=='orders'&&EC.list&&ecoWait())return '<em class="bd"></em>';if(id==='feedback'&&ui.tab!=='feedback'&&fbNew())return '<em class="dot">•</em>';return (id==='live'&&dirty())?'<em class="dot">•</em>':(id==='admins'&&ME&&ME.is_owner&&accAlerts()?'<em>'+accAlerts()+'</em>':'')};
  var logoSvg=(document.querySelector('.ad-logo svg')||{outerHTML:''}).outerHTML;
  var nav='<aside class="ad-nav" aria-label="Admin sections"><div class="sb-top"><a class="sb-logo" href="#" data-tab="overview" aria-label="SK, home">'+logoSvg+'<span class="sb-name"><b>SkillsKnowledge</b><small>Admin</small></span></a>'+
    '<button type="button" class="sb-tg" data-act="v-nav" aria-label="'+(VW.nav?'Hide the side panel':'Show the side panel')+'" title="'+(VW.nav?'Hide the side panel':'Show the side panel')+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button></div>'+
    '<div class="sb-scroll">'+GRP.map(function(g){var items=g[1].map(function(id){return TABS.filter(function(t){return t[0]===id&&canTab(id)})[0]}).filter(Boolean);if(!items.length)return '';
      return '<div class="sb-g"><p class="sb-l">'+g[0]+'</p>'+items.map(function(t){return '<button type="button" class="sb-i" data-tab="'+t[0]+'" title="'+esc(t[1])+'"'+(ui.tab===t[0]?' aria-current="true"':'')+'><svg viewBox="0 0 24 24" aria-hidden="true">'+NAVI[t[0]]+'</svg><span>'+esc(t[1])+'</span>'+navBadge(t[0])+'</button>'}).join('')+'</div>'}).join('')+'</div>'+
    (canTab('content')?'<div class="sb-ideg"><button type="button" class="sb-i sb-ide" data-tab="content" title="IDE: lists, texts and code of the website"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/></svg><span>IDE</span></button></div>':'')+
    '<button type="button" class="sb-me" data-tab="profile" title="'+esc(ME.last_login?'Last login '+dtFmt(ME.last_login):'First login')+'" aria-label="Profile settings">'+avatarHtml(PRF.av!==undefined?PRF.av:(PRF.d&&PRF.d.avatar)||'',meName())+'<span><b>'+esc(meName())+'</b><small>'+esc(RANKN[rankOf()])+'</small></span></button></aside>';
  var main=pend?'<div class="ad-card"><p class="ad-muted">Loading…</p></div>':msgHtml()+({overview:tabOverview,content:tabContent,pages:tabPages,app:tabApp,store:tabStore,users:tabUsers,analysis:function(){return tabAnalysis()},orders:tabOrders,fees:tabFees,points:tabPoints,notify:tabNotify,feedback:tabFeedback,settings:tabSettings,publish:tabPublish,admins:tabAdmins,activity:tabActivity,security:tabSecurity,reset:tabReset,chat:tabChat,requests:tabRequests,team:tabTeam,live:tabLive,uploads:tabUploads,profile:tabProfile})[ui.tab]();
  var shell=app.querySelector('.ad-shell'),oldNav=shell&&shell.querySelector('.ad-nav'),mainEl=shell&&shell.querySelector('.ad-main');
  if(oldNav&&mainEl&&app.dataset.shell==='1'){
    /* the side panel is only touched when its own text changed, so it never jumps */
    var key=nav.replace(/ aria-current="true"/g,'');
    if(app.__navkey!==key){app.__navkey=key;var oS=oldNav.querySelector('.sb-scroll'),st=oS?oS.scrollTop:0;var tmp=document.createElement('div');tmp.innerHTML=nav;oldNav.replaceWith(tmp.firstChild);var nn=shell.querySelector('.sb-scroll');if(nn)nn.scrollTop=st}
    else{[].forEach.call(oldNav.querySelectorAll('.sb-i[data-tab]'),function(bt){if(bt.dataset.tab===ui.tab)bt.setAttribute('aria-current','true');else bt.removeAttribute('aria-current')})}
    var vkey=ui.tab+(ui.tab==='orders'?'|'+(O.open||'')+'|'+(O.ty==='eco'?'eco':'')+'|'+(O.hist?'h':'')+(O.estv?'e':''):''),y0=window.scrollY,same=app.__tab===vkey;
    if(same){var hh=mainEl.offsetHeight;if(hh>(app.__mh||0))app.__mh=hh;mainEl.style.minHeight=app.__mh+'px'}else{app.__mh=0;mainEl.style.minHeight=''}
    mainEl.classList.remove('ad-out');mainEl.innerHTML=main;
    window.scrollTo(0,same?y0:0);
  }else{app.innerHTML='<div class="ad-shell">'+nav+'<div class="ad-main">'+main+'</div></div>';app.dataset.shell='1';app.__navkey=nav.replace(/ aria-current="true"/g,'')}
  app.__tab=vkey;
  enhance(app);lnSync();ideAfter();upPvSync();dlScan();
  var gf=$('#gate-form');if(gf)gf.addEventListener('submit',function(e){e.preventDefault();
    var em=$('#g-e').value.trim(),us=$('#g-u').value.trim(),p=$('#g-p').value,p2=$('#g-p2').value,er=$('#g-err');
    function bad(t){er.textContent=t;er.hidden=false}er.hidden=true;
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em))return bad('Enter a valid email address.');
    if(us.length<3)return bad('The username needs at least 3 characters.');
    if(p.length<12)return bad('The password needs at least 12 characters.');
    if(p!==p2)return bad('The two passwords do not match.');
    uApi('admin_gate_set',{p_email:em,p_user:us,p_pw:p}).then(function(){gf.reset();flash('Saved. Use the new details the next time you log in.')},function(x){bad(x.message||'It could not be saved.')});
  });
}

function ovExtra(rows,pagesOn){
  var can=function(t){return canTab(t)},go=function(sub,label,d,ic){return '<button type="button" class="ov-act" data-tab="live" data-sub="'+sub+'"><svg viewBox="0 0 24 24" aria-hidden="true">'+ic+'</svg><span><b>'+label+'</b><small>'+d+'</small></span></button>'};
  var A=[];
  if(can('live')){A.push(go('show','Show or hide pages','Turn pages and sections on or off','<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'));
    A.push(go('texts','Edit texts','Main wording and skills count','<path d="M5 6h14M12 6v13M8 19h8"/>'));
    A.push('<button type="button" class="ov-act" data-tab="content"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/></svg><span><b>Open the IDE</b><small>Lists, texts and code with a live preview</small></span></button>');
    A.push(go('publish','Publish','Send your draft to the live site','<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>'))}
  var N=[],off=PAGES.filter(function(p){return (draft.settings.pages||{})[p[0]]===false});
  if(dirty())N.push(['warn','You have unpublished changes.','publish','Publish now']);
  if(off.length)N.push(['warn',off.length+' page'+(off.length>1?'s are':' is')+' switched off: '+off.map(function(p){return p[1]}).join(', ')+'.','show','Change']);
  var hid=rows.filter(function(r){return r.off});if(hid.length)N.push(['warn',hid.reduce(function(s,r){return s+r.off},0)+' item(s) are hidden in '+hid.map(function(r){return r.c.label}).join(', ')+'.','editor','Open IDE']);
  if(!N.length)N.push(['ok','Nothing needs your attention. The website is live and up to date.']);
  return (A.length?'<div class="ad-card" style="margin-bottom:12px"><h2>Quick actions</h2><div class="ov-acts">'+A.join('')+'</div></div>':'')+
    '<div class="ad-card" style="margin-bottom:12px"><h2>Needs attention</h2><ul class="ov-need">'+N.map(function(n){return '<li class="'+n[0]+'"><i></i><span>'+esc(n[1])+'</span>'+(n[2]&&can('live')?'<button type="button" class="ad-link" data-tab="live" data-sub="'+n[2]+'">'+n[3]+'</button>':'')+'</li>'}).join('')+'</ul></div>'+
    '<div class="ad-card" style="margin-bottom:12px"><h2>Pages</h2><div class="ov-pages">'+PAGES.map(function(p){var on=(draft.settings.pages||{})[p[0]]!==false;return '<span class="chip '+(on?'ok':'warn')+'">'+esc(p[1])+' · '+(on?'on':'off')+'</span>'}).join('')+'</div></div>';
}
function ovData(){
  var C=SK.counts(),pagesOn=PAGES.filter(function(p){return (draft.settings.pages||{})[p[0]]!==false}),pOn=pagesOn.length,pAll=PAGES.length;
  var rows=COLS.map(function(c){var L=listOf(c.id),off=L.filter(function(x){return x._off}).length;return {c:c,n:L.length,off:off}});
  var total=rows.reduce(function(s,r){return s+r.n},0),hidden=rows.reduce(function(s,r){return s+r.off},0);
  var secOn=SECTIONS.filter(function(s){return (draft.settings.sections||{})[s[0]]!==false}).length;
  return {C:C,pOn:pOn,pAll:pAll,rows:rows,total:total,hidden:hidden,secOn:secOn,pagesOn:pagesOn};
}
/* big round progress ring (thick, like a donut) */
function ring(p,mid){return '<span class="rg" style="--p:'+Math.max(0,Math.min(100,p))+'"><b>'+mid+'</b></span>'}
function tabOverview(){
  var o=ovData(),C=o.C,rows=o.rows,first=(meName()||'').split(' ')[0]||'there';
  var kp=function(p,mid,label,big,sub,c){return '<div class="ad-kpi rgk '+c+'">'+ring(p,mid)+'<div><span>'+label+'</span><b>'+big+'</b><small>'+sub+'</small></div></div>'};
  return '<header class="ad-head"><div><h1>Hi, '+esc(first)+'!</h1><p>'+new Date().toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long',year:'numeric'})+'. Here is what needs you today.</p></div>'+
   '<span class="chip '+(dirty()?'warn':'ok')+' big">'+(dirty()?'Unpublished changes':'Everything is published')+'</span></header>'+
   '<div class="ad-kpis">'+
   kp(100,esc(C.n+C.suffix),'Skills shown',esc(C.n+C.suffix)+' skills',(SK.setting&&SK.setting('skillsCount')?'set by hand':'counted automatically'),'k1')+
   kp(Math.round(o.pOn/o.pAll*100),o.pOn+'/'+o.pAll,'Pages on',o.pOn+' of '+o.pAll,(o.pAll-o.pOn?(o.pAll-o.pOn)+' switched off':'all switched on'),'k2')+
   kp(Math.round(o.secOn/SECTIONS.length*100),o.secOn+'/'+SECTIONS.length,'Home sections on',o.secOn+' of '+SECTIONS.length,(SECTIONS.length-o.secOn?(SECTIONS.length-o.secOn)+' hidden':'all showing'),'k3')+
   kp(o.total?Math.round((o.total-o.hidden)/o.total*100):100,(o.total-o.hidden)+'','Items visible',o.total+' items',o.hidden+' hidden of '+o.total,'k4')+'</div>'+
   ovGlance()+ovExtra(rows,o.pagesOn);
}
function lvLists(){
  var o=ovData(),rows=o.rows,pct=Math.round(o.pOn/o.pAll*100),max=Math.max.apply(null,rows.map(function(r){return r.n}).concat([1]));
  var bars=rows.slice().sort(function(x,y){return y.n-x.n}).slice(0,8).map(function(r){return '<li><span>'+esc(r.c.label)+' <small>'+esc(r.c.page)+'</small></span><i><u style="width:'+Math.max(4,Math.round(r.n/max*100))+'%"></u></i><b>'+r.n+'</b></li>'}).join('');
  var trs=rows.map(function(r){return '<tr><td><b>'+esc(r.c.label)+'</b><span>'+esc(r.c.page)+'</span></td><td>'+r.n+'</td><td>'+(r.off?'<em class="chip warn">'+r.off+' hidden</em>':'<em class="chip ok">All visible</em>')+'</td><td><button type="button" class="ad-link" data-act="goto-col" data-col="'+esc(r.c.id)+'">Edit</button></td></tr>'}).join('');
  return '<div class="ad-cols"><div class="ad-card"><h2>Items per list</h2><ul class="ad-bars">'+bars+'</ul></div>'+
   '<div class="ad-card"><h2>Pages switched on</h2><div class="ad-donut">'+ring(pct,pct+'%')+'<ul><li><i class="d1"></i>On <b>'+o.pOn+'</b></li><li><i class="d2"></i>Off <b>'+(o.pAll-o.pOn)+'</b></li></ul></div></div></div>'+
   '<div class="ad-card"><h2>Your lists</h2><div class="ad-tablewrap"><table class="ad-table"><thead><tr><th>List</th><th>Items</th><th>Status</th><th></th></tr></thead><tbody>'+trs+'</tbody></table></div></div>';
}


/* ---------------- content studio: the Content tab as a small editor (list on the left, live site and its code on the right) ---------------- */
var PVFILE={home:'index.html',graphics:'graphics.html',video:'video.html',code:'code.html',about:'about.html'};
var PVNAME=[['home','Home'],['graphics','Graphics'],['video','Video'],['code','Code'],['about','About']];
var DEVW={desktop:1280,tablet:768,phone:390},stT=0,stWired=false;
/* the live site is on another address, so the draft travels via verified postMessage to SITE's exact origin */
function pvLoad(f,file){
  var n=document.createElement('iframe');n.id='st-frame';n.title='Your website';n.dataset.f=file;
  n.addEventListener('load',function(){
    var target='*';try{target=new URL(SITE).origin}catch(e){return}
    var send=function(tok){try{if(n.contentWindow)n.contentWindow.postMessage({type:'sk-preview-draft',draft:draft,token:tok||''},target)}catch(e){}};
    if(window.skUser&&window.skUser.token)window.skUser.token().then(send,function(){send('')});else send('');
  });
  if(f.parentNode)f.parentNode.replaceChild(n,f);
  n.src=SITE+file;fitFrame();
}
function colOf(){return COLS.filter(function(x){return x.id===ui.col})[0]||COLS[0]}
function pvKey(c){return ui.pv||c.id.split(':')[0]}
function hl(j){
  return esc(j).replace(/(&quot;(?:[^&]|&(?!quot;))*&quot;)(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?)/g,function(m,str,colon,kw,num){
    if(str)return colon?'<i class="k">'+str+'</i>'+colon:'<i class="s">'+str+'</i>';
    if(kw)return '<i class="b">'+kw+'</i>';return '<i class="n">'+num+'</i>';
  });
}
function codeHtml(c){
  var L=listOf(c.id);if(!L.length)return '[]';
  return '[\n'+L.map(function(it,i){return '<span class="cd-it'+(ui.edit===i?' cur':'')+'">'+hl(JSON.stringify(it,null,2).replace(/^/gm,'  '))+'</span>'}).join(',\n')+'\n]';
}
function treeHtml(){
  var groups=[],seen={};COLS.forEach(function(c){if(!seen[c.page]){seen[c.page]=[];groups.push(c.page)}seen[c.page].push(c)});
  return groups.map(function(g){return '<h4>'+esc(g)+'</h4>'+seen[g].map(function(c){var edited=Array.isArray(draft.lists[c.id]);return '<button type="button" data-col="'+c.id+'"'+(ui.col===c.id?' aria-current="true"':'')+'><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg><span>'+esc(c.label)+'</span>'+(edited?'<em>edited</em>':'')+'</button>'}).join('')}).join('');
}
function shellHtml(){
  return '<div class="st" id="studio"><header class="st-bar"><button type="button" class="st-back" data-tab="overview"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>Admin</button>'+
    '<b class="st-title">IDE</b><div class="seg st-mode" role="group" aria-label="IDE mode"><button type="button" data-act="st-mode" data-v="lists">Lists and texts</button><button type="button" data-act="st-mode" data-v="code">Code</button></div><span class="st-status" id="st-status"></span><span class="st-sp"></span>'+
    '<button type="button" class="btn btn-solid btn-sm" data-tab="live" data-sub="publish">Publish…</button></header>'+
   '<div class="st-body" id="st-body"><section class="st-left" aria-label="Content"><nav class="st-tree" id="st-tree" aria-label="Lists"></nav><div class="st-edit" id="st-edit"></div></section>'+
   '<div class="st-vs" id="st-vs" role="separator" aria-orientation="vertical" aria-label="Resize panels"></div>'+
   '<section class="st-right"><div class="st-pv"><div class="st-pvbar"><select id="st-page" data-dd aria-label="Page to show">'+PVNAME.map(function(p){return '<option value="'+p[0]+'">'+p[1]+'</option>'}).join('')+'</select><span class="st-sp"></span>'+
     ['desktop','tablet','phone'].map(function(d){return '<button type="button" class="st-ic" data-act="st-dev" data-v="'+d+'" aria-label="'+d+' size" title="'+d+'"><svg viewBox="0 0 24 24" aria-hidden="true">'+({desktop:'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',tablet:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M11 18h2"/>',phone:'<rect x="8" y="3" width="8" height="18" rx="2"/><path d="M11 18h2"/>'})[d]+'</svg></button>'}).join('')+
     '<button type="button" class="st-ic" data-act="st-reload" aria-label="Reload preview" title="Reload"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 11-2.4-5.7M20 4v5h-5"/></svg></button></div>'+
     '<div class="st-frame" id="st-framebox"><iframe id="st-frame" title="Your website"></iframe></div></div>'+
   '<div class="st-hs" id="st-hs" role="separator" aria-orientation="horizontal" aria-label="Resize panels"></div>'+
   '<div class="st-code"><div class="st-codebar"><span id="st-file"></span><span class="st-sp"></span><button type="button" class="st-copy" data-act="st-copy">Copy</button></div><pre id="st-pre" tabindex="0" aria-label="Code of the selected list"></pre></div></section></div></div>';
}
function fitFrame(){
  var box=$('#st-framebox'),f=$('#st-frame');if(!box||!f)return;
  var w=DEVW[ui.dev]||1280,bw=box.clientWidth,bh=box.clientHeight,k=Math.min(1,bw/w);
  f.style.width=w+'px';f.style.height=Math.ceil(bh/k)+'px';f.style.transform='scale('+k+')';f.style.marginLeft=Math.max(0,(bw-w*k)/2)+'px';
}
function stReload(now){
  clearTimeout(stT);
  var go=function(){var f=$('#st-frame');if(f&&f.dataset.f)pvLoad(f,f.dataset.f)};
  if(now)go();else stT=setTimeout(go,350);
}
window.stReload=function(){if(ui.tab==='content'&&$('#studio'))stReload(false)};
function wireStudio(){
  var body=$('#st-body');
  function drag(h,move){h.addEventListener('pointerdown',function(e){e.preventDefault();h.setPointerCapture(e.pointerId);body.classList.add('drag');
    var mv=function(ev){move(ev,body.getBoundingClientRect(),$('.st-right').getBoundingClientRect())},up=function(){h.removeEventListener('pointermove',mv);h.removeEventListener('pointerup',up);body.classList.remove('drag');fitFrame()};
    h.addEventListener('pointermove',mv);h.addEventListener('pointerup',up)})}
  drag($('#st-vs'),function(ev,b){var w=Math.max(360,Math.min(b.width-360,ev.clientX-b.left));body.style.setProperty('--lw',w+'px');fitFrame()});
  drag($('#st-hs'),function(ev,b,r){var p=Math.max(25,Math.min(80,(ev.clientY-r.top)/r.height*100));body.style.setProperty('--ph',p+'%');fitFrame()});
  if(window.ResizeObserver)new ResizeObserver(fitFrame).observe($('#st-framebox'));else addEventListener('resize',fitFrame);
}
function renderStudio(){
  if(!draft)return false;
  document.body.dataset.studio='1';
  var c=colOf(),sh=$('#studio');
  if(!sh){app.dataset.shell='';app.innerHTML=shellHtml();wireStudio();enhance($('.st-pvbar'))}
  [].forEach.call(document.querySelectorAll('.st-mode button'),function(b){if(b.dataset.v===(ui.stmode==='code'?'code':'lists'))b.setAttribute('aria-current','true');else b.removeAttribute('aria-current')});
  if(ui.stmode==='code'){var bd=$('#st-body');if(bd){bd.className='st-body code';bd.innerHTML='<div class="id-wrap">'+ideView(true)+'</div>';ideAfter();var s0=$('#st-status');if(s0){var d0=dirty();s0.textContent=d0?'Unpublished changes':'Everything is published';s0.className='st-status '+(d0?'warn':'ok')}}return true}
  if(sh&&!$('#st-tree')){sh.remove();app.innerHTML=shellHtml();wireStudio();enhance($('.st-pvbar'));sh=$('#studio')}
  var ed=$('#st-edit'),top=ed?ed.scrollTop:0;
  $('#st-tree').innerHTML=treeHtml();
  ed.innerHTML=msgHtml()+(ui.edit!==null?editorHtml(c):listHtml(c));enhance(ed);ed.scrollTop=ui.edit!==null?0:top;
  var d=dirty(),st=$('#st-status');st.textContent=d?'Unpublished changes':'Everything is published';st.className='st-status '+(d?'warn':'ok');
  var key=pvKey(c),file=PVFILE[key]||'index.html',f=$('#st-frame');
  var pg=$('#st-page');if(pg&&pg.value!==key){pg.value=key;pg.dispatchEvent(new Event('sk-sync'))}
  if(f.dataset.f!==file){f.dataset.f=file;pvLoad(f,file)}
  [].forEach.call(document.querySelectorAll('.st-ic[data-v]'),function(b){b.setAttribute('aria-pressed',b.dataset.v===ui.dev?'true':'false')});
  $('#st-file').textContent=c.id.replace(':','/')+'.json';
  $('#st-pre').innerHTML=codeHtml(c);
  var cur=$('#st-pre .cur');if(cur)cur.scrollIntoView({block:'nearest'});
  fitFrame();
  return true;
}

function tabContent(){
  var groups=[],seen={};COLS.forEach(function(c){if(!seen[c.page]){seen[c.page]=[];groups.push(c.page)}seen[c.page].push(c)});
  var side='<div class="ad-side">'+groups.map(function(g){return '<h4>'+esc(g)+'</h4>'+seen[g].map(function(c){var edited=Array.isArray(draft.lists[c.id]);return '<button type="button" data-col="'+c.id+'"'+(ui.col===c.id?' aria-current="true"':'')+'>'+esc(c.label)+(edited?'<em>edited</em>':'')+'</button>'}).join('')}).join('')+'</div>';
  var c=COLS.filter(function(x){return x.id===ui.col})[0]||COLS[0];
  return '<div class="ad-split">'+side+'<div>'+(ui.edit!==null?editorHtml(c):listHtml(c))+'</div></div>';
}
function titleOf(it){return it.title||it.name||it.when||'Untitled'}
function subOf(it){return it.text||it.kind||it.note||(it.items&&it.items.join(', '))||it.href||''}
function listHtml(c){
  var L=listOf(c.id),off=L.filter(function(x){return x._off}).length;
  var h='<div class="ad-top"><div><h2 style="margin:0">'+esc(c.label)+'</h2><span class="ad-muted" style="font-size:.84rem">'+L.length+' item'+(L.length===1?'':'s')+(off?', '+off+' hidden':'')+'</span></div>'+
    '<div class="ad-btns"><button type="button" class="btn btn-solid btn-sm" data-act="add">+ Add new</button>'+(Array.isArray(draft.lists[c.id])?'<button type="button" class="btn btn-ghost btn-sm" data-act="reset-col">Reset to defaults</button>':'')+'</div></div>';
  if(c.note)h+='<p class="ad-msg warn">'+esc(c.note)+'</p>';
  if(c.id==='home:svc-list'&&L.some(function(x){return x.placeholder}))h+='<p class="ad-msg">The item named "Coming Soon" is a placeholder for a skill that is on its way. It counts as a skill. Edit it to make it real, or delete it to lower the count.</p>';
  h+='<div class="ad-rows">'+(L.length?L.map(function(it,i){
    return '<div class="ad-row'+(it._off?' off':'')+'"><div class="ad-ord"><button type="button" data-act="up" data-i="'+i+'" aria-label="Move up"'+(i===0?' disabled':'')+'>▲</button><button type="button" data-act="down" data-i="'+i+'" aria-label="Move down"'+(i===L.length-1?' disabled':'')+'>▼</button></div>'+
      '<div class="t"><b>'+esc(titleOf(it))+(it._off?' (hidden)':'')+'</b><span>'+esc(subOf(it))+'</span></div>'+
      '<div class="ad-btns"><button type="button" data-act="toggle" data-i="'+i+'">'+(it._off?'Show':'Hide')+'</button><button type="button" data-act="edit" data-i="'+i+'">Edit</button><button type="button" class="danger" data-act="del" data-i="'+i+'">Delete</button></div></div>';
  }).join(''):'<p class="ad-muted ad-empty">Nothing here yet. Use "Add new".</p>')+'</div>';
  return h;
}
function editorHtml(c){
  var L=listOf(c.id),it=L[ui.edit]||{},isNew=ui.edit>=L.length;
  var used=c.types?L.map(function(x){return x.type}).filter(function(v,i,a){return v&&a.indexOf(v)===i}):[];
  var h='<div class="ad-top"><h2 style="margin:0">'+(isNew?'Add to':'Edit in')+' '+esc(c.label)+'</h2></div><form class="ad-form ad-card" id="item-form" novalidate>';
  h+=c.fields.map(function(f){
    var v=it[f.k],id='f_'+f.k,hint=f.h?' <small>'+esc(f.h)+'</small>':'';
    if(f.t==='bool')return '<label class="chk"><input type="checkbox" id="'+id+'"'+(v?' checked':'')+'>'+esc(f.l)+'</label>';
    var inner;
    if(f.t==='area')inner='<textarea id="'+id+'">'+esc(v)+'</textarea>';
    else if(f.t==='raw')inner='<textarea class="mono" id="'+id+'" spellcheck="false">'+esc(v)+'</textarea>';
    else if(f.t==='csv')inner='<input type="text" id="'+id+'" value="'+esc((v||[]).join(', '))+'">';
    else if(f.t==='num')inner='<input type="number" min="0" max="100" id="'+id+'" value="'+esc(v==null?0:v)+'">';
    else if(f.t==='icon'){var ic=(D._icons||{})[f.page]||[];inner='<select id="'+id+'" data-dd>'+ic.map(function(n){return '<option'+(n===(v||ic[0])?' selected':'')+'>'+esc(n)+'</option>'}).join('')+'</select>'}
    else inner='<input type="text" id="'+id+'" value="'+esc(v)+'">'+(f.k==='type'&&used.length?'<span class="sg">'+used.map(function(u){return '<button type="button" data-act="sg" data-v="'+esc(u)+'">'+esc(u)+'</button>'}).join('')+'</span>':'');
    return '<label class="f">'+esc(f.l)+hint+inner+'</label>';
  }).join('');
  h+='<p class="ad-msg err" id="it-err" role="alert" hidden></p><div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid btn-sm" type="submit">Save</button><button class="btn btn-ghost btn-sm" type="button" data-act="cancel">Cancel</button></div></form>';
  return h;
}
function saveItem(c){
  var L=listOf(c.id),i=ui.edit,isNew=i>=L.length,it=isNew?c.add():clone(L[i]);
  var first=c.fields[0];
  c.fields.forEach(function(f){
    var el=$('#f_'+f.k);if(!el)return;
    if(f.t==='bool'){it[f.k]=el.checked}
    else if(f.t==='csv'){it[f.k]=el.value.split(',').map(function(s){return s.trim()}).filter(Boolean)}
    else if(f.t==='num'){it[f.k]=Math.max(0,Math.min(100,Number(el.value)||0))}
    else it[f.k]=el.value;
  });
  var err=$('#it-err');
  if(!String(it[first.k]||'').trim()){err.textContent='Please fill in the '+first.l.toLowerCase()+'.';err.hidden=false;return false}
  if(it.placeholder&&it.title&&it.title.trim()!=='.')delete it.placeholder;
  editList(c.id,function(l){if(isNew)l.push(it);else l[i]=it});
  flash((isNew?'Added and saved.':'Saved.')+' Press Publish at the top when you want it live.');
  return true;
}

function tabPages(){
  var st=draft.settings,pg=st.pages||{},sc=st.sections||{};
  function tg(kind,id,label,sub,on){return '<div class="ad-toggle"><div><b>'+esc(label)+'</b><span>'+esc(sub)+'</span></div><label class="ad-sw"><input type="checkbox" name="'+kind+':'+id+'"'+(on?' checked':'')+' aria-label="'+esc(label)+' on or off"><i></i></label></div>'}
  return '<form id="pages-form" class="ad-form" novalidate><div class="ad-card"><h2>Pages</h2><p>Switch a page off to remove it from the menu and from every link that points to it. Visitors who open its address are sent to the home page.</p><div class="ad-rows">'+
    PAGES.map(function(p){return tg('page',p[0],p[1],p[2],pg[p[0]]!==false)}).join('')+'</div></div>'+
   '<div class="ad-card"><h2>Home page sections</h2><p>Switch a section off to hide it and its menu link.</p><div class="ad-rows">'+
    SECTIONS.map(function(s){return tg('section',s[0],s[1],'#'+s[0],sc[s[0]]!==false)}).join('')+'</div></div>'+
   '<div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid" type="submit">Save</button></div></form>';
}
var APP_DEF={appLogo:'',appName:'SK App',appSubtitle:'B&W Mobile Edition',maintenance:false,maintenanceMsg:'SK App is undergoing quick maintenance. Please check back shortly.',announcementOn:false,announcementTitle:'',announcementText:'',defaultCurrency:'PKR',minVersion:'1.0.0',supportEmail:'skillsknowledge.site@gmail.com',sections:{home:true,portfolio:true,about:true,video:true,graphics:true,code:true,checkout:true,points:true,account:true}};
var APP_SEC=[['home','Home','Main welcome overview & highlights'],['portfolio','Portfolio','Case studies & website preview'],['about','About SK','Profile story & credentials'],['video','Video Editing','Reels, editing timelines & specs'],['graphics','Graphics Design','Brand identity & artwork studio'],['code','Coding Lab','Web engineering & interactive builds'],['checkout','Checkout','Project orders & packages'],['points','Points & Rewards','Coins, codes & referral rewards'],['account','Account & Settings','Profile, username, phone & notifications']];
var APP_CFG={state:'idle',d:null,err:''};
function loadAppConfig(){
  APP_CFG.state='loading';renderApp();
  uApi('get_app_config').then(function(r){
    var merged=Object.assign({},APP_DEF,r||{});
    merged.sections=Object.assign({},APP_DEF.sections,(r&&r.sections)||{});
    APP_CFG.d=merged;APP_CFG.state='ready';renderApp();
  },function(e){
    APP_CFG.state=e.message==='noauth'?'noauth':(e.status===404?'nosql':'error');
    APP_CFG.err=e.message||'Failed';
    if(APP_CFG.state==='nosql'&&!APP_CFG.d){APP_CFG.d=clone(APP_DEF)}
    renderApp();
  });
}

/* ---------------- Apps store (needs supabase-store.sql) ---------------- */
var ST={state:'idle',list:[],err:'',cur:null,busy:'',msg:''};
function loadStore(){ST.state='loading';renderApp();uApi('admin_store_list').then(function(r){ST.list=r||[];ST.state='ready';renderApp()},function(e){ST.state=e.message==='noauth'?'noauth':(e.status===404?'nosql':'error');ST.err=e.message||'';renderApp()})}
function storeBlank(){return {_new:true,id:'',name:'',tagline:'',category:'Apps',version:'1.0.0',size_text:'',description:'',icon:'',shots:[],apk_url:'',featured:false,published:true,sort:0}}
function readStoreForm(){
  var f=$('#store-form');if(!f||!ST.cur)return;
  var g=function(n){return f.elements[n]};
  ['name','tagline','category','version','size_text','description','apk_url'].forEach(function(n){if(g(n))ST.cur[n]=g(n).value});
  if(g('sort'))ST.cur.sort=parseInt(g('sort').value,10)||0;
  if(g('published'))ST.cur.published=g('published').checked;
  if(g('featured'))ST.cur.featured=g('featured').checked;
}
function tabStore(){
  var h='<div class="ad-head"><div><h1>Apps</h1><p class="ad-muted">The apps shown on the SK Apps page of your website. Add an app, upload its file, and switch it on when it is ready.</p></div>'+
    '<div class="ad-btns"><button type="button" class="btn btn-ghost btn-sm" data-act="st-refresh">Refresh</button>'+(ST.cur?'':'<button type="button" class="btn btn-solid btn-sm" data-act="st-new">Add app</button>')+'</div></div>';
  if(ST.state==='idle'){loadStore();return h+'<div class="ad-card"><p class="ad-muted">Loading…</p></div>'}
  if(ST.state==='loading'&&!ST.list.length)return h+'<div class="ad-card"><p class="ad-muted">Loading…</p></div>';
  if(ST.state==='noauth')return connectCard(h);
  if(ST.state==='nosql')return h+'<div class="ad-card"><p class="ad-msg warn">The apps database part is not installed yet. Open Supabase, then SQL Editor, and run <b>supabase-store.sql</b> once. Then press Refresh.</p></div>';
  if(ST.state==='error')return h+'<div class="ad-card"><p class="ad-msg err">'+esc(ST.err)+'</p></div>';
  var note=ST.msg?'<p class="ad-msg '+(ST.msg.err?'err':'ok')+'">'+esc(ST.msg.t)+'</p>':'';
  if(ST.cur)return h+note+storeForm();
  if(!ST.list.length)return h+note+'<div class="ad-card"><p class="ad-muted">No apps yet. Press <b>Add app</b> to list your first one.</p></div>';
  return h+note+'<div class="ad-card sa-list">'+ST.list.map(function(a,i){
    return '<div class="sa-row"><span class="sa-ic">'+(a.icon?'<img src="'+esc(a.icon)+'" alt="">':esc((a.name||'?').charAt(0).toUpperCase()))+'</span>'+
      '<div class="sa-main"><b>'+esc(a.name)+'</b><span>'+esc(a.tagline||'No short line')+'</span>'+
      '<em>'+(a.published?'<u class="on">Live</u>':'<u>Hidden</u>')+(a.featured?'<u class="on">Featured</u>':'')+esc([a.category,a.version?'v'+a.version:'',a.size_text,(a.downloads||0)+' downloads'].filter(Boolean).join(' · '))+'</em></div>'+
      '<div class="sa-btns"><button type="button" class="btn btn-ghost btn-sm" data-act="st-edit" data-i="'+i+'">Edit</button>'+
      '<button type="button" class="btn btn-ghost btn-sm" data-act="st-toggle" data-i="'+i+'">'+(a.published?'Hide':'Show')+'</button>'+
      '<button type="button" class="btn btn-ghost btn-sm sa-del" data-act="st-del" data-i="'+i+'">Delete</button></div></div>'}).join('')+'</div>';
}
function storeForm(){
  var a=ST.cur,B=ST.busy;
  return '<form id="store-form" class="ad-form" novalidate><div class="ad-card"><h2>'+(a._new?'New app':'Edit app')+'</h2><div class="ad-grid2">'+
    '<label class="f">App name<input type="text" name="name" maxlength="60" value="'+esc(a.name)+'" required></label>'+
    '<label class="f">Short line<input type="text" name="tagline" maxlength="120" value="'+esc(a.tagline)+'" placeholder="One sentence about the app"></label>'+
    '<label class="f">Category<input type="text" name="category" maxlength="30" value="'+esc(a.category)+'" placeholder="Tools, Games…"></label>'+
    '<label class="f">Version<input type="text" name="version" maxlength="20" value="'+esc(a.version)+'"></label>'+
    '<label class="f">File size<input type="text" name="size_text" maxlength="20" value="'+esc(a.size_text)+'" placeholder="Filled in when you upload"></label>'+
    '<label class="f">Order (small number shows first)<input type="number" name="sort" value="'+esc(a.sort)+'"></label>'+
    '</div><label class="f">Description<textarea name="description" rows="5" maxlength="4000">'+esc(a.description)+'</textarea></label></div>'+
    '<div class="ad-card"><h2>Pictures</h2><div class="f"><span>App icon</span><div class="al-row"><span class="al-box">'+(a.icon?'<img alt="" src="'+esc(a.icon)+'">':'<i>No icon</i>')+'</span>'+
      '<input type="file" id="sa-ic" accept="image/*" hidden><label class="btn btn-ghost btn-sm" for="sa-ic">Choose icon</label>'+(a.icon?'<button type="button" class="btn btn-ghost btn-sm" data-act="st-ic-clear">Remove</button>':'')+'</div></div>'+
      '<div class="f"><span>Screenshots (up to 5)</span><div class="sa-shots">'+a.shots.map(function(u,i){return '<span class="sa-sh"><img alt="" src="'+esc(u)+'"><button type="button" data-act="st-sh-rm" data-i="'+i+'" aria-label="Remove screenshot">&times;</button></span>'}).join('')+
      (a.shots.length<5?'<input type="file" id="sa-sh" accept="image/*" multiple hidden><label class="sa-add" for="sa-sh">+ Add</label>':'')+'</div></div></div>'+
    '<div class="ad-card"><h2>Download file</h2><p class="ad-muted">Upload the APK here (up to 50 MB), or paste a link to the file if it is stored somewhere else.</p>'+
      '<div class="al-row"><input type="file" id="sa-apk" accept=".apk,application/vnd.android.package-archive" hidden><label class="btn btn-ghost btn-sm" for="sa-apk">'+(B==='apk'?'Uploading…':'Upload APK')+'</label><span class="ad-muted" id="sa-apk-st">'+(a.apk_url?'A file is set.':'No file yet.')+'</span>'+(storagePath(a.apk_url)?'<button type="button" class="btn btn-ghost btn-sm sa-del" data-act="st-apk-rm">Remove file</button>':'')+'</div>'+
      '<label class="f">File link<input type="url" name="apk_url" value="'+esc(a.apk_url)+'" placeholder="https://…"></label></div>'+
    '<div class="ad-card"><div class="ad-toggle"><div><b>Show on the website</b><span>Turn off to keep it hidden while you work on it.</span></div><label class="ad-sw"><input type="checkbox" name="published"'+(a.published?' checked':'')+' aria-label="Show on the website"><i></i></label></div>'+
      '<div class="ad-toggle"><div><b>Featured</b><span>Shows it in the big row at the top of the page.</span></div><label class="ad-sw"><input type="checkbox" name="featured"'+(a.featured?' checked':'')+' aria-label="Featured"><i></i></label></div></div>'+
    '<div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid" type="submit"'+(B?' disabled':'')+'>'+(B==='save'?'Saving…':'Save app')+'</button><button type="button" class="btn btn-ghost" data-act="st-cancel">Cancel</button></div></form>';
}
function storeAct(a,t){
  var i=+t.dataset.i;
  if(a==='st-refresh'){ST.msg='';loadStore();return}
  if(a==='st-new'){ST.cur=storeBlank();ST.msg='';renderApp();return}
  if(a==='st-edit'){var o=ST.list[i];ST.cur=Object.assign(storeBlank(),o,{shots:(o.shots||[]).slice()});ST.msg='';renderApp();return}
  if(a==='st-cancel'){ST.cur=null;renderApp();return}
  if(a==='st-apk-rm'){readStoreForm();ask('Delete the uploaded file from storage? People will not be able to download it until you upload a new one.','Delete file',true).then(function(ok){if(!ok)return;var u=ST.cur.apk_url;ST.cur.apk_url='';ST.cur.size_text='';deleteStored(u);ST.msg={t:'File deleted. Press Save app to finish.'};renderApp()});return}
  if(a==='st-ic-clear'){readStoreForm();ST.cur.icon='';renderApp();return}
  if(a==='st-sh-rm'){readStoreForm();ST.cur.shots.splice(i,1);renderApp();return}
  if(a==='st-toggle'){var x=ST.list[i];uApi('admin_store_save',{p:{id:x.id,published:!x.published}}).then(function(){ST.msg={t:x.published?'Hidden from the website.':'Now live on the website.'};loadStore()},function(er){ST.msg={t:er.message||'Failed.',err:1};renderApp()});return}
  if(a==='st-del'){var d=ST.list[i];ask('Delete "'+d.name+'"? This cannot be undone.','Delete',true).then(function(ok){if(ok)uApi('admin_store_delete',{p_id:d.id}).then(function(){deleteStored(d.apk_url);ST.msg={t:'Deleted.'};loadStore()},function(er){ST.msg={t:er.message||'Failed.',err:1};renderApp()})});return}
}
function saveStore(f){
  readStoreForm();var a=ST.cur;
  if(!a.name.trim()){ST.msg={t:'Please write the app name.',err:1};renderApp();return}
  ST.busy='save';renderApp();
  var p=Object.assign({},a);delete p._new;if(!p.id)delete p.id;
  uApi('admin_store_save',{p:p}).then(function(){ST.busy='';ST.cur=null;ST.msg={t:'Saved.'};loadStore()},function(er){ST.busy='';ST.msg={t:er.status===404?'Run supabase-store.sql in Supabase first.':(er.message||'Could not save.'),err:1};renderApp()});
}
function resizeImg(file,max,mode){return new Promise(function(ok,no){
  var r=new FileReader();r.onload=function(){var im=new Image();im.onload=function(){
    var c=document.createElement('canvas'),w,h;
    if(mode==='sq'){var m=Math.min(im.width,im.height);c.width=c.height=max;c.getContext('2d').drawImage(im,(im.width-m)/2,(im.height-m)/2,m,m,0,0,max,max);ok(c.toDataURL('image/png'));return}
    var k=Math.min(1,max/Math.max(im.width,im.height));w=Math.round(im.width*k);h=Math.round(im.height*k);c.width=w;c.height=h;c.getContext('2d').drawImage(im,0,0,w,h);ok(c.toDataURL('image/jpeg',.82))};
    im.onerror=no;im.src=r.result};r.onerror=no;r.readAsDataURL(file)})}
function uploadApk(file){
  var C=window.SK_CFG||{},S=window.skUser;
  return S.token().then(function(t){if(!t)throw new Error('Please connect first.');
    if(!ST.cur.id)ST.cur.id=(window.crypto&&crypto.randomUUID)?crypto.randomUUID():'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,function(c){var r=Math.random()*16|0;return (c==='x'?r:(r&3|8)).toString(16)});
    var path='apk/'+ST.cur.id+'.apk';
    return fetch(C.url.replace(/\/+$/,'')+'/storage/v1/object/sk-apps/'+path,{method:'POST',headers:{apikey:C.anon,Authorization:'Bearer '+t,'Content-Type':file.type||'application/vnd.android.package-archive','x-upsert':'true'},body:file})
      .then(function(r){if(!r.ok)return r.text().then(function(x){var m='Upload failed.';try{m=JSON.parse(x).message||m}catch(e){}if(r.status===404||/bucket/i.test(m))m='Run supabase-store.sql first (it creates the file storage).';if(r.status===413)m='The file is too big (50 MB is the limit).';throw new Error(m)});
        return C.url.replace(/\/+$/,'')+'/storage/v1/object/public/sk-apps/'+path+'?v='+Date.now()})})}
function storagePath(u){var m=String(u||'').match(/\/storage\/v1\/object\/public\/sk-apps\/([^?#]+)/);return m?decodeURIComponent(m[1]):''}
function deleteStored(u){var p=storagePath(u),C=window.SK_CFG||{},S=window.skUser;if(!p||!S)return Promise.resolve();return S.token().then(function(t){if(!t)return;return fetch(C.url.replace(/\/+$/,'')+'/storage/v1/object/sk-apps/'+p.split('/').map(encodeURIComponent).join('/'),{method:'DELETE',headers:{apikey:C.anon,Authorization:'Bearer '+t}})}).catch(function(){})}
app.addEventListener('change',function(e){
  var t=e.target;if(!ST.cur)return;
  if(t.id==='sa-ic'&&t.files[0]){var icf=t.files[0];t.value='';if(!/^image\//.test(icf.type)){flash('Please choose an image file.','err');return}readStoreForm();editImage(icf,192).then(function(u){if(u){ST.cur.icon=u}renderApp()});return}
  if(t.id==='sa-sh'&&t.files.length){readStoreForm();var fs=[].slice.call(t.files).slice(0,5-ST.cur.shots.length);
    Promise.all(fs.map(function(f){return resizeImg(f,720,'fit')})).then(function(us){ST.cur.shots=ST.cur.shots.concat(us);renderApp()},function(){flash('An image could not be read.','err')});return}
  if(t.id==='sa-apk'&&t.files[0]){var f=t.files[0];t.value='';
    if(f.size>50*1048576){flash('The file is over 50 MB. Upload it somewhere else and paste the link.','err');return}
    readStoreForm();
    var go=function(){ST.busy='apk';renderApp();
      uploadApk(f).then(function(u){var old=ST.cur.apk_url;ST.cur.apk_url=u;ST.cur.size_text=(f.size/1048576).toFixed(1)+' MB';
        if(old&&storagePath(old)&&storagePath(old)!==storagePath(u))deleteStored(old);
        ST.busy='';ST.msg={t:'File uploaded'+(old?' and the old one replaced':'')+'. Press Save app.'};renderApp()},function(er){ST.busy='';ST.msg={t:er.message||'Upload failed.',err:1};renderApp()})};
    if(ST.cur.apk_url)ask('This app already has a file'+(ST.cur.version?' (version '+ST.cur.version+')':'')+'. The new file will replace it and the old one will be deleted. Continue?','Replace file',true).then(function(ok){if(ok)go()});else go();
    return}
});

function tabApp(){
  var h='<div class="ad-head"><div><h1>Mobile App Infrastructure</h1><p class="ad-muted">Control live Android SK App configuration, sections, banners, and maintenance directly from Supabase.</p></div>'+
    '<button type="button" class="btn btn-ghost btn-sm" data-act="app-refresh">Refresh</button></div>';
  if(APP_CFG.state==='idle'){loadAppConfig();return h+'<div class="ad-card"><p class="ad-muted">Loading app configuration…</p></div>'}
  if(APP_CFG.state==='loading'&&!APP_CFG.d)return h+'<div class="ad-card"><p class="ad-muted">Loading app configuration…</p></div>';
  if(APP_CFG.state==='noauth')return h+stateCard('','noauth',APP_CFG.err,'App configuration','app-refresh');
  var c=Object.assign({},APP_DEF,APP_CFG.d||{});
  c.sections=Object.assign({},APP_DEF.sections,(c.sections)||{});
  var warn=APP_CFG.state==='nosql'?'<p class="ad-msg warn">App settings cannot be saved yet because the database part is missing. Open Supabase, then SQL Editor, and run <b>supabase-notifications.sql</b> once. Then press Refresh.</p>':(APP_CFG.state==='error'?'<p class="ad-msg err">'+esc(APP_CFG.err)+'</p>':'');
  function tg(id,label,sub,on){return '<div class="ad-toggle"><div><b>'+esc(label)+'</b><span>'+esc(sub)+'</span></div><label class="ad-sw"><input type="checkbox" name="sec:'+esc(id)+'"'+(on?' checked':'')+' aria-label="'+esc(label)+'"><i></i></label></div>'}
  return h+warn+'<form id="app-cfg-form" class="ad-form" novalidate>'+
    '<div class="ad-card"><h2>Branding & Defaults</h2><div class="ad-grid2">'+
      '<div class="f app-logo"><span>App Logo</span><div class="al-row"><span class="al-box"><img id="al-img" alt="" src="'+(c.appLogo?esc(c.appLogo):'')+'"'+(c.appLogo?'':' hidden')+'><i id="al-none"'+(c.appLogo?' hidden':'')+'>No logo</i></span><input type="hidden" name="appLogo" value="'+esc(c.appLogo||'')+'"><div class="al-btns"><label class="btn btn-ghost btn-sm">Choose image<input type="file" id="al-file" accept="image/*" hidden></label><button type="button" class="btn btn-ghost btn-sm" data-act="al-clear">Remove</button></div></div><small>A square picture works best. It is shown inside the app. The icon on the phone home screen changes only when the app is built again.</small></div>'+
      '<label class="f">App Title<input type="text" name="appName" maxlength="40" value="'+esc(c.appName)+'"></label>'+
      '<label class="f">App Subtitle<input type="text" name="appSubtitle" maxlength="60" value="'+esc(c.appSubtitle)+'"></label>'+
      '<label class="f">Support Email<input type="email" name="supportEmail" maxlength="100" value="'+esc(c.supportEmail)+'"></label>'+
      '<label class="f">Minimum App Version<input type="text" name="minVersion" maxlength="16" value="'+esc(c.minVersion)+'"></label>'+
      '<label class="f">Default Currency<select name="defaultCurrency" data-dd><option value="PKR"'+(c.defaultCurrency==='PKR'?' selected':'')+'>PKR</option><option value="USD"'+(c.defaultCurrency==='USD'?' selected':'')+'>USD</option><option value="SAR"'+(c.defaultCurrency==='SAR'?' selected':'')+'>SAR</option></select></label>'+
    '</div></div>'+
    '<div class="ad-card"><h2>Maintenance & Live Banner</h2><div class="ad-rows" style="margin-bottom:12px">'+
      '<div class="ad-toggle"><div><b>Maintenance Mode</b><span>Pause normal app browsing and display a maintenance notice</span></div><label class="ad-sw"><input type="checkbox" name="maintenance"'+(c.maintenance?' checked':'')+'><i></i></label></div>'+
      '<div class="ad-toggle"><div><b>Announcement Banner</b><span>Show an important notice strip inside the SK App</span></div><label class="ad-sw"><input type="checkbox" name="announcementOn"'+(c.announcementOn?' checked':'')+'><i></i></label></div>'+
    '</div><div class="ad-form">'+
      '<label class="f">Maintenance Message<input type="text" name="maintenanceMsg" maxlength="200" value="'+esc(c.maintenanceMsg)+'"></label>'+
      '<label class="f">Announcement Title<input type="text" name="announcementTitle" maxlength="80" value="'+esc(c.announcementTitle)+'"></label>'+
      '<label class="f">Announcement Text<textarea name="announcementText" maxlength="240">'+esc(c.announcementText)+'</textarea></label>'+
    '</div></div>'+
    '<div class="ad-card"><h2>App Sections Visibility</h2><p>Choose which screens appear inside the Android mobile app. Existing database accounts, points, orders, and notifications stay unchanged.</p><div class="ad-rows">'+
      APP_SEC.map(function(s){return tg(s[0],s[1],s[2],c.sections[s[0]]!==false)}).join('')+
    '</div></div>'+
    '<div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid" type="submit" id="app-cfg-save">Save App Infrastructure</button></div>'+
  '</form>';
}
function stCols(){try{var n=+localStorage.getItem('sk_adm_stcols');return n>=1&&n<=3?n:2}catch(e){return 2}}
function tabSettings(){
  var st=draft.settings,autoN=SK.list('home:svc-list').length,tx=st.texts||{},dt=D._texts||{};
  return '<form id="settings-form" class="ad-form" novalidate><div class="ad-card"><h2>Skills count</h2>'+
   '<p>Leave the number box <b>empty</b> and the site counts the items in the Home skills list for you (right now <b>'+autoN+'</b>), so adding a skill raises it everywhere. Type a number to use your own instead.</p>'+
   '<div class="ad-grid2"><label class="f">Number <small>empty = automatic</small><input type="number" min="0" max="99" name="skillsManual" placeholder="Automatic ('+autoN+')" value="'+esc(st.skillsManual!=null?st.skillsManual:'')+'"></label>'+
   '<label class="f">Sign after the number<input type="text" maxlength="3" name="skillsSuffix" value="'+esc(st.skillsSuffix!=null?st.skillsSuffix:'+')+'"></label></div></div>'+
   '<div class="ad-card"><div class="st-colhead"><div><h2>Main texts</h2><p>Leave a box empty to keep the original wording.</p></div><div class="seg st-cols" role="group" aria-label="Columns">'+[1,2,3].map(function(n){return '<button type="button" data-act="lv-stcols" data-n="'+n+'"'+(stCols()===n?' aria-current="true"':'')+'>'+n+' col'+(n>1?'s':'')+'</button>'}).join('')+'</div></div><div class="st-grid c'+stCols()+'" id="st-grid">'+
   TEXTS.map(function(t){return '<label class="f'+(t[2]==='area'?' wide':'')+'">'+esc(t[1])+(t[2]==='area'?'<textarea name="t_'+t[0]+'" placeholder="'+esc(dt[t[0]]||'')+'">'+esc(tx[t[0]]||'')+'</textarea>':'<input type="text" name="t_'+t[0]+'" placeholder="'+esc(dt[t[0]]||'')+'" value="'+esc(tx[t[0]]||'')+'">')+'</label>'}).join('')+'</div></div>'+
   '<p class="ad-msg err" id="st-err" role="alert" hidden></p><div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid" type="submit">Save</button></div></form>';
}
function tabPublish(){
  var lists=Object.keys(draft.lists);
  return '<div class="ad-card"><h2>Publish your changes</h2>'+
   (dirty()?'<p class="ad-msg warn">You have saved changes that are not published yet ('+lists.length+' edited list'+(lists.length===1?'':'s')+(Object.keys(draft.settings).length?' and changed settings':'')+'). Only you can see them right now.</p>':'<p class="ad-msg ok">Nothing waiting to be published.</p>')+
   '<ol class="ad-steps"><li>Keep editing and pressing <b>Save</b>. Nothing is downloaded while you do.</li><li>When you are finished, press the <b>Publish</b> button at the top right. It downloads <b>site-data.js</b>.</li><li>Put that file in your website folder in place of the old <b>site-data.js</b> and upload the folder.</li></ol></div>'+
   '<div class="ad-card" style="margin-top:14px"><h2>Bring in a saved file</h2><p>Load a <b>site-data.js</b> (or a .json backup) as your draft, for example on a new computer.</p><label class="f">Choose file<input type="file" accept=".js,.json,application/json,text/javascript" id="imp"></label></div>'+
   '<div class="ad-card" style="margin-top:14px"><h2>Start over</h2><p>Throw away your saved changes and go back to what visitors currently see.</p><div><button class="btn btn-ghost btn-sm" type="button" data-act="discard">Discard my changes</button></div></div>';
}
var SHOWN={};   /* codes made in this visit, kept in memory only; they are not stored in a readable form anywhere */
function loadAcc(){
  ACC.state='loading';
  uApi('admin_rank_defaults_get').then(function(d){if(d)RD=d},function(){}).then(function(){return uApi('admin_access_list')}).then(function(r){ACC.list=r||[];ACC.state='ready';renderApp()},function(e){ACC.state=e.status===404?'nosql':'error';ACC.err=e.message||'';renderApp()});
}
var RDE=false;
function defCard(){
  var R=[['vadmin','vAdmin'],['sadmin','S Admin'],['aadmin','A Admin']];
  return '<div class="ad-card" style="margin-top:14px"><h2>Default rights for each rank</h2><p class="ad-muted">Tick what each rank starts with. New admins and rank changes use these ticks. It does not change admins you already set up. On any admin\'s own card you can still tick extra rights, even ones their rank does not have by default.</p>'+
    '<div class="rd-t'+(RDE?'':' lock')+'"'+(RDE?'':' aria-disabled="true"')+'><div class="rd-r rd-h"><span></span>'+R.map(function(r){return '<b>'+r[1]+'</b>'}).join('')+'</div>'+
    RIGHTS.map(function(p){return '<div class="rd-r"><span><b>'+p[1]+'</b></span>'+R.map(function(r){return '<label class="rd-c" aria-label="'+esc(p[1]+' for '+r[1])+'"><input type="checkbox" data-rd="'+r[0]+'" data-p="'+p[0]+'"'+(rankDef(r[0]).indexOf(p[0])>-1?' checked':'')+(RDE?'':' disabled')+'></label>'}).join('')+'</div>'}).join('')+'</div>'+
    '<div class="ad-btns" style="justify-content:flex-start">'+(RDE?'<button class="btn btn-solid btn-sm" type="button" data-act="rd-save">Save default rights</button><button class="btn btn-ghost btn-sm" type="button" data-act="rd-cancel">Cancel</button>':'<button class="btn btn-solid btn-sm" type="button" data-act="rd-edit">Edit default rights</button><span class="ad-muted rd-hint">Locked. Press Edit to change these.</span>')+'</div></div>';
}
function accAlerts(){return (ACC.list||[]).filter(function(x){return x.alert}).length}
function rowsHtml(a){return '<div class="ow-rows">'+a.map(function(r){return '<div class="cc-r"><span>'+r[0]+'</span><b>'+r[1]+'</b></div>'}).join('')+'</div>'}
function codeBox(id){
  var c=SHOWN[id];if(!c)return '';
  return '<div class="ow-code"><span>Code (shown now, stays on this page until you reload)</span><b>'+esc(c)+'</b><button class="btn btn-ghost btn-sm" type="button" data-act="acc-copy" data-id="'+esc(id)+'">Copy</button></div>';
}
function tabAdmins(){
  if(!ME.is_owner)return '';
  var h='<div class="ad-head"><div><h1>Owner and admins</h1><p class="ad-muted">Who runs this site, what each admin may open, and the codes they log in with.</p></div></div>';
  var owner='<div class="ad-card ow"><div class="ow-name"><b>SkillsKnowledge</b>'+VB+'<em class="chip dark">Owner</em></div>'+
    '<p>You are the owner'+(ME.email?' ('+esc(ME.email)+')':'')+'. Nobody else can remove you, block you, change your access or see your details, and only you can add or remove admins.</p>'+codeBox('self')+
    '<div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-ghost btn-sm" type="button" data-act="acc-self">Make a new code for me</button></div></div>';
  if(ACC.state==='idle'){loadAcc();return h+owner+'<div class="ad-card"><p class="ad-muted">Loading…</p></div>'}
  if(ACC.state==='loading')return h+owner+'<div class="ad-card"><p class="ad-muted">Loading…</p></div>';
  if(ACC.state!=='ready')return h+owner+stateCard('',ACC.state,ACC.err,'The admin list','acc-refresh');
  var ads=ACC.list;
  var how='<div class="ad-card" style="margin-top:14px"><h2>How Admin Rights work</h2><p><b>Ranks.</b> (Built-in starting rights. The table above changes them.) <b>vAdmin</b> sees traffic and server load, can see Pages and Content, and sends every change as a request instead of publishing. <b>S Admin</b> also handles Orders, Feedback, Apps, the App and can look at users, but cannot block, delete or promote anyone. <b>A Admin</b> can do everything except owner things: block and delete users, send notifications, promote a vAdmin to S Admin and remove a vAdmin. Only you can remove or demote S and A Admins.</p><p>Every admin gets only the sections you tick. A section that is not ticked is hidden from that admin <b>and</b> refused by the server, so it cannot be opened in another way. You can change the ticks at any time; they apply the next time that admin opens a page.</p>'+
    '<ul class="ow-ul"><li><b>Tick</b> = the admin may open that section and do everything written next to it.</li><li><b>No tick</b> = the section does not show for them at all.</li><li>Admins <b>never</b> get Owner and admins, Security, handover, admin codes, or the power to make or remove other admins.</li><li>Their code is scrambled in your database. It is shown once, right after you make it.</li></ul></div>';
  var cards=ads.length?ads.map(function(x){
    var open=ACC.open===x.id,n=(x.perms||[]).length,alert=x.alert==='recover'?'Asked for help with the code':x.alert==='not_me'?'Pressed &ldquo;not me&rdquo;, locked':'';
    var ri=x.recover_info,same=function(a,b){a=(a||[]).slice().sort().join();b=(b||[]).slice().sort().join();return a===b},
        mk=function(ok){return ok?' <em class="ow-yes">matches</em>':' <em class="ow-no">differs</em>'},
        rinfo=(x.alert==='recover'&&ri)?'<div class="ow-ri"><b>What they told us</b>'+rowsHtml([['Username',esc(ri.username?'@'+ri.username:'Not given')+(ri.username?mk(String(x.username||'').toLowerCase()===String(ri.username).toLowerCase()):'')],['Last login',esc(ri.last_login||'Not given')+(x.last_login?' <em class="ow-hint">real: '+esc(dtFmt(x.last_login))+'</em>':'')],['Rights',esc((ri.rights||[]).map(rightName).join(', ')||'None picked')+mk(same(ri.rights,x.perms))]])+'</div>':'';
    var al=x.alert?'<div class="ow-alert '+(x.alert==='not_me'?'bad':'')+'"><b>'+(x.alert==='recover'?'Recovery requested':'Account locked')+'</b><span>'+(x.alert==='recover'?'This admin forgot the code and is waiting. They were only told it is being processed.':'Someone pressed &ldquo;No, it is not me&rdquo; after typing this admin\'s code, so the account was locked and the code changed.')+' &middot; '+esc(dtFmt(x.alert_at))+'</span>'+rinfo+'<div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid btn-sm" type="button" data-act="acc-code" data-id="'+esc(x.id)+'">Make new code</button>'+(x.alert==='recover'?'<button class="btn btn-ghost btn-sm" type="button" data-act="acc-dismiss" data-id="'+esc(x.id)+'">Dismiss</button>':'')+'</div></div>':'';
    var df=rankDef(x.rank||'vadmin');
    var perms=RIGHTS.map(function(p){var on=(x.perms||[]).indexOf(p[0])>-1,ex=on&&df.indexOf(p[0])<0;return '<label class="acc-p"><input type="checkbox" data-perm="'+p[0]+'"'+(on?' checked':'')+'><span><b>'+p[1]+(ex?' <em class="acc-x">extra</em>':'')+'</b><small>'+p[2]+'</small></span></label>'}).join('');
    return '<div class="ad-card acc'+(open?' open':'')+'" data-id="'+esc(x.id)+'" style="margin-top:14px"><button type="button" class="acc-sum" data-act="acc-open" data-id="'+esc(x.id)+'" aria-expanded="'+open+'"><span class="ow-name"><b>'+esc(x.name||x.email)+'</b>'+vbOf(x.rank)+rankChip(x.rank)+(x.alert?'<em class="chip warn">'+alert+'</em>':'')+'</span><span class="acc-meta"><i class="on-dot'+(isOnline(x)?' on':'')+'"></i>'+(isOnline(x)?'Online':esc(uAgo(x.last_seen||x.last_login)))+' &middot; '+n+' of '+RIGHTS.length+' rights</span><i class="acc-ch" aria-hidden="true"></i></button>'+
      (open?'<div class="acc-body">'+al+rowsHtml([['Email',esc(x.email)],['Username',x.username?'@'+esc(x.username):'Not set'],['Last online',isOnline(x)?'<em class="chip ok">Online now</em>':esc(uAgo(x.last_seen||x.last_login))],['Last login',x.last_login?esc(dtFmt(x.last_login)):'Never'],['Rights',n?esc((x.perms||[]).map(rightName).join(', ')):'None yet']])+
      '<h3 class="acc-h">Rank</h3><p class="ad-muted">The rank sets the starting rights. Changing it gives them the default rights of that rank (set above); you can then tick or untick anything for this person. They log in again to see it.</p><div class="ad-btns" style="justify-content:flex-start">'+[['vadmin','vAdmin'],['sadmin','S Admin'],['aadmin','A Admin']].map(function(r){return '<button class="btn btn-sm '+((x.rank||'vadmin')===r[0]?'btn-solid':'btn-ghost')+'" type="button" data-act="acc-rank" data-id="'+esc(x.id)+'" data-r="'+r[0]+'">'+r[1]+'</button>'}).join('')+'</div>'+
      '<h3 class="acc-h">Admin Rights</h3><div class="acc-perms">'+perms+'</div>'+
      '<div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid btn-sm" type="button" data-act="acc-save" data-id="'+esc(x.id)+'">Save rights</button></div>'+
      '<h3 class="acc-h">Login code</h3><p class="ad-muted">'+(x.has_code?'A code was made '+esc(uAgo(x.code_set_at))+'. It is scrambled, so it cannot be shown again.':'No code yet.')+'</p>'+codeBox(x.id)+
      '<div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-ghost btn-sm" type="button" data-act="acc-code" data-id="'+esc(x.id)+'">'+(x.has_code?'Make new code':'Make code')+'</button><button class="btn btn-ghost btn-sm" type="button" data-act="u-admin" data-id="'+esc(x.id)+'" data-flag="0">Remove admin</button></div></div>':'')+'</div>'}).join(''):
    '<div class="ad-card" style="margin-top:14px"><p class="ad-muted">No other admins. To add one, open <b>Users</b>, press Details on that person and choose <b>Make admin</b>.</p></div>';
  var ho=ME.handover,hoEnd=ho&&ho.ends?new Date(ho.ends).toLocaleString('en-GB',{day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'}):'';
  var hoCard=ho?'<div class="ad-card"><h2>Ownership handover running</h2>'+(ho.state==='leaving'?'<p>The new owner already has full owner rights. You keep yours until <b>'+esc(hoEnd)+'</b>, then you become a normal admin. If this was not you, or you changed your mind, cancel it now and everything returns to you.</p><div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-danger btn-sm" type="button" data-act="x-cancel">Cancel handover</button></div>':'<p>You are the owner now. The previous owner keeps owner rights until <b>'+esc(hoEnd)+'</b> and may cancel the handover before then.</p>')+'</div>':'';
  var xfer=ho?'':ads.length?'<div class="ad-card" style="margin-top:14px"><h2>Hand over ownership</h2><p>Choose an admin to become the new owner. They get owner rights at once. You keep yours for 3 more days, so you can cancel if something is wrong, then you become a normal admin.</p>'+
    '<div class="ad-row2"><select id="x-to" data-dd aria-label="New owner">'+ads.map(function(x){return '<option value="'+esc(x.id)+'">'+esc(x.name||x.email)+' ('+esc(x.email)+')</option>'}).join('')+'</select><button class="btn btn-danger btn-sm" type="button" data-act="x-owner">Hand over ownership</button></div></div>':'';
  return h+owner+hoCard+defCard()+how+cards+xfer;
}

/* ---------------- activity: last online and important changes ---------------- */
var AC={state:'idle',who:null,pres:[],list:[],err:'',marks:[]};
function loadAct(){
  AC.state='loading';
  Promise.all([uApi('admin_presence_list'),uApi('admin_activity_list',{p_admin:AC.who||null,p_limit:150}),uApi('admin_activity_marks').catch(function(){return []})]).then(function(r){AC.pres=r[0]||[];AC.marks=r[2]||[];var meP=AC.pres.filter(function(p){return p.me})[0],tid=AC.who||(meP&&meP.id),mk=AC.marks.filter(function(m){return m.admin===tid})[0];AC.list=(r[1]||[]).filter(function(x){return !mk||new Date(x.created_at)>new Date(mk.at)});AC.state='ready';if(ui.tab==='activity')renderApp()},
    function(e){AC.state=e.status===404||/does not exist|schema cache/i.test(e.message||'')?'nosql':'error';AC.err=e.message||'';if(ui.tab==='activity')renderApp()});
}
function tabActivity(){
  var h='<header class="ad-head"><div><h1>Activity</h1><p class="ad-muted">When admins were last online and the important changes they made. You always see your own.'+(can('activity')?' You may also see the other admins.':'')+'</p></div><button class="btn btn-ghost btn-sm" type="button" data-act="ac-refresh">Refresh</button></header>';
  if(AC.state==='idle'){loadAct();return h+'<div class="ad-card"><p class="ad-muted">Loading…</p></div>'}
  if(AC.state==='loading')return h+'<div class="ad-card"><p class="ad-muted">Loading…</p></div>';
  if(AC.state==='nosql')return h+'<div class="ad-card"><p class="ad-msg warn">Activity is not installed yet. Run supabase-admin-activity.sql once in the Supabase SQL Editor.</p></div>';
  if(AC.state!=='ready')return h+'<div class="ad-card"><p class="ad-msg warn">Could not load activity. '+esc(AC.err)+'</p></div>';
  var P=AC.pres,cur=P.filter(function(p){return AC.who?p.id===AC.who:p.me})[0]||P[0]||{name:'You'};
  var who=P.length>1?'<div class="ad-card"><h2>Admins</h2><ul class="ac-who">'+P.map(function(p){var on=isOnline(p),sel=(AC.who?AC.who===p.id:p.me);
    return '<li><button type="button" class="ac-p'+(sel?' sel':'')+'" data-act="ac-pick" data-id="'+(p.me?'':esc(p.id))+'"><span class="ac-av">'+esc((p.name||'?').slice(0,1).toUpperCase())+'<i class="on-dot'+(on?' on':'')+'"></i></span><span class="ac-n"><b>'+esc(p.name)+(p.me?' (you)':'')+(p.owner?' &middot; Owner':'')+'</b><small>'+(on?'Online now':'Last online '+esc(uAgo(p.last_seen)))+'</small></span></button></li>'}).join('')+'</ul></div>':'';
  var L=AC.list,rows=L.length?'<ul class="ac-tl">'+L.map(function(x){return '<li><i></i><div><b>'+esc(x.action)+'</b>'+(x.detail?'<span>'+esc(x.detail)+'</span>':'')+'<small>'+esc(dtFmt(x.created_at))+' &middot; '+esc(uAgo(x.created_at))+'</small></div></li>'}).join('')+'</ul>':'<p class="ad-muted">No important changes recorded yet.</p>';
  return h+who+'<div class="ad-card"><div class="ad-btns" style="justify-content:space-between;margin:0"><h2 style="margin:0">History'+(AC.who&&cur?' of '+esc(cur.name):'')+'</h2>'+(L.length?'<button class="btn btn-ghost btn-sm u-danger" type="button" data-act="ac-clear">Clear history</button>':'')+'</div><p class="ad-muted">Important changes only: blocks, rights, orders, points, publishing and similar. Newest first.</p>'+rows+'</div>';
}

/* ---------------- security tab (owner only): the first login screen ---------------- */
/* ================= Reset and backup ================= */
var RS={acc:null,me:null,state:'idle',err:'',admins:null,pv:{}},RF=null;
var RSL=[
 {n:1,t:'Reset site cache',tag:'Light',tone:'blue',d:'Clears traffic, notifications, recent admin activity and the changes you have not published yet.',keep:'Users, orders, points, admins and all settings stay.',ic:'<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>'},
 {n:2,t:'Reset management',tag:'Medium',tone:'amber',d:'Everything in Reset site cache, plus all feedback, complaints and appeals, admin requests, admin chat and notes. Every admin loses the rights and becomes a normal user.',keep:'You stay the owner. Users, orders and points stay.',ic:'<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>'},
 {n:3,t:'Factory reset',tag:'Everything',tone:'red',d:'Everything in Reset management, plus all users, orders, custom orders, points, apps and chats, and every file in Supabase Storage and Cloudflare.',keep:'Your owner account, site settings, prices and the Cloudflare folder setup stay.',ic:'<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4"/><path d="M12 17.5v.01"/>'},
 {n:11,sec:1,t:'Reset Orders',tag:'One part',tone:'amber',d:'All orders, custom orders (CCO), edit requests (ECO), order chats, order steps, ratings and delivery records. Bought projects are marked unsold again.',keep:'Users, points, feedback, notifications, settings and files in Cloudflare stay.',ic:'<path d="M6 6h15l-2 9H8z"/><path d="M6 6L5 3H2"/><circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>'},
 {n:12,sec:1,t:'Reset Feedback',tag:'One part',tone:'amber',d:'All feedback, comments, complaints and appeals, and their files.',keep:'Everything else stays.',ic:'<path d="M4 5h16v11H9l-5 4z"/>'},
 {n:13,sec:1,t:'Reset Analysis',tag:'One part',tone:'blue',d:'Website visits and the live view records (the numbers on the Analysis page).',keep:'Everything else stays.',ic:'<path d="M3 17l5-6 4 4 8-9"/><path d="M15 6h5v5"/>'},
 {n:14,sec:1,t:'Reset Notifications',tag:'One part',tone:'blue',d:'All notifications, read marks, deleted marks and mutes.',keep:'Everything else stays.',ic:'<path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7z"/><path d="M10 20a2 2 0 0 0 4 0"/>'},
 {n:15,sec:1,t:'Reset Points',tag:'One part',tone:'amber',d:'All points, bonus points, point history, referrals and reference codes.',keep:'Everything else stays.',ic:'<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9 10h5a2 2 0 0 1 0 4H9"/>'},
 {n:16,sec:1,t:'Reset Projects',tag:'One part',tone:'amber',d:'Everything on the Projects pages that you published (all project cards and the Bought list).',keep:'Everything else stays. The picture files stay in storage.',ic:'<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M3 15l5-4 4 3 3-2 6 5"/>'},
 {n:17,sec:1,t:'Reset Users',tag:'One part',tone:'red',d:'All user accounts (you stay) with their orders, custom orders, points, notifications, feedback and Skaiya profiles. Everyone has to sign up again.',keep:'Admins, site settings, prices, apps, fees and your owner account stay.',ic:'<circle cx="9" cy="8" r="3"/><path d="M3 20c0-4 3-6 6-6s6 2 6 6"/><circle cx="17" cy="9" r="2.5"/>'},
 {n:18,sec:1,t:'Reset Apps',tag:'One part',tone:'amber',d:'All apps in the App Store page and their files in storage.',keep:'Everything else stays.',ic:'<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'},
 {n:19,sec:1,t:'Reset Chats',tag:'One part',tone:'amber',d:'All order chats and poll answers, and the admin chat messages with its blocks and reports.',keep:'Orders, users and everything else stay.',ic:'<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>'},
 {n:20,sec:1,t:'Reset Fees and charges',tag:'One part',tone:'amber',d:'All fee and charge rules of the Charges / Fees page. Checkout shows no fees afterwards until you add new ones.',keep:'Everything else stays.',ic:'<path d="M12 3v18"/><path d="M16 7H10a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6H8"/>'}];
function rsFind(n){return RSL.filter(function(L){return L.n===n})[0]||RSL[0]}
var RSW={1:'CACHE',2:'MANAGEMENT',3:'FACTORY',11:'ORDERS',12:'FEEDBACK',13:'ANALYSIS',14:'NOTIFICATIONS',15:'POINTS',16:'PROJECTS',17:'USERS',18:'APPS',19:'CHATS',20:'FEES'},RSF={1:'cache',2:'management',3:'factory',11:'orders',12:'feedback',13:'analysis',14:'notifications',15:'points',16:'projects',17:'users',18:'apps',19:'chats',20:'fees'};
var RSN={visits:['Website visits','Traffic'],tv_view:['Live view records','Traffic'],notifications:['Notifications','Notifications'],notification_reads:['Notification read marks','Notifications'],notification_deleted:['Deleted notification marks','Notifications'],notification_item_reads:['Notification item reads','Notifications'],notification_mutes:['Notification mutes','Notifications'],admin_activity:['Admin activity log','Admin'],admin_presence:['Admins online status','Admin'],
 feedback:['Feedback and comments','Feedback'],appeals:['Appeals','Feedback'],admin_requests:['Admin requests','Admin'],admin_msgs:['Admin chat messages','Admin'],admin_notes:['Admin notes','Admin'],admin_reads:['Admin read marks','Admin'],admin_group_members:['Admin group members','Admin'],admin_groups:['Admin groups','Admin'],admin_passes:['Admin passes','Admin'],admin_tickets:['Admin tickets','Admin'],admin_tries:['Admin login tries','Admin'],admins:['Admins (rights removed)','Admin'],admin_access:['Admin access rights','Admin'],admin_profiles:['Admin profiles','Admin'],admin_sessions:['Admin sessions','Admin'],
 orders:['Orders','Orders'],order_items:['Order items','Orders'],order_steps:['Order steps','Orders'],order_history:['Order history','Orders'],order_chat:['Order chat','Orders'],order_chat_votes:['Order chat votes','Orders'],order_chat_seen:['Order chat seen marks','Orders'],order_blocks:['Order blocks','Orders'],order_cleanup:['Order cleanup','Orders'],order_ratings:['Order ratings','Orders'],order_user_hidden:['Hidden orders','Orders'],cco_orders:['Custom orders (CCO)','Orders'],cco_keys:['Custom order keys','Orders'],delivery_files:['Delivery files','Orders'],eco_grants:['ECO grants','Orders'],eco_log:['ECO log','Orders'],eco_requests:['ECO requests','Orders'],
 point_lots:['Points lots','Points'],point_spends:['Points spent','Points'],points_blocks:['Points blocks','Points'],points_bonus:['Bonus points','Points'],points_hidden:['Hidden points','Points'],points_history:['Points history','Points'],referrals:['Referrals','Points'],reference_codes:['Reference codes','Points'],store_apps:['Store apps','Apps'],skaiya_profiles:['Skaiya profiles','Users'],profiles:['User profiles','Users']};
var RSG=['Traffic','Notifications','Feedback','Admin','Orders','Points','Apps','Users'];
var RSI={Traffic:'<path d="M3 17l5-6 4 4 8-9"/><path d="M15 6h5v5"/>',Notifications:'<path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7z"/><path d="M10 20a2 2 0 0 0 4 0"/>',Feedback:'<path d="M4 5h16v11H9l-5 4z"/>',Admin:'<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',Orders:'<path d="M6 6h15l-2 9H8z"/><path d="M6 6L5 3H2"/><circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>',Points:'<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9 10h5a2 2 0 0 1 0 4H9"/>',Apps:'<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',Users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 5a3.5 3.5 0 0 1 0 7M18 20a6 6 0 0 0-2.5-5"/>'};
function rsIc(d,c){return '<svg class="'+(c||'rs-ic')+'" viewBox="0 0 24 24" aria-hidden="true">'+d+'</svg>'}
function rsLogo(){var l=document.querySelector('.ad-logo svg');return l?'<span class="rs-logo">'+l.outerHTML+'</span>':''}
function rsLoad(){
  RS.state='loading';
  dlPostTo('sk-reset',{a:'me'}).then(function(r){RS.me=r;RS.state='ready';if(ui.tab==='reset')renderApp()},
    function(e){RS.state='error';RS.err=/not found|404|Failed to fetch/i.test(e.message||'')?'The sk-reset function is not deployed yet. Deploy it from the SERVER zip first.':(e.message||'Could not load.');if(ui.tab==='reset')renderApp()});
  if(ME&&ME.is_owner)uApi('reset_admins').then(function(x){RS.admins=x||[];if(ui.tab==='reset')renderApp()},function(){RS.admins=[]});
}
function tabReset(){
  var h='<div class="ad-head"><div><h1>Reset and backup</h1><p class="ad-muted">Three big resets and one-part resets. Each one first saves everything it removes: the data as a CSV file you download, and the files in your private Backblaze. A backup file can put everything back.</p></div></div>';
  if(RS.state==='idle'){rsLoad();return h+'<div class="ad-card"><p class="ad-muted">Loading…</p></div>'}
  if(RS.state==='loading')return h+'<div class="ad-card"><p class="ad-muted">Loading…</p></div>';
  if(RS.state==='error')return h+'<div class="ad-card"><p class="ad-msg warn">'+esc(RS.err)+'</p><div class="ad-btns"><button class="btn btn-ghost btn-sm" type="button" data-act="rs-reload">Try again</button></div></div>';
  var acc=RS.me.access||{},RSS=0;
  h+='<div class="rs-status">'+rsIc('<path d="M6 18a4 4 0 0 1-.5-7.97A6 6 0 0 1 17.2 8.6 4.5 4.5 0 0 1 17 18z"/>')+'<div><b>Backblaze backup storage</b><span>'+(RS.me.b2?'Private bucket, region '+esc(RS.me.b2_region):'Add the five Backblaze secrets first (see the README). Resets stay switched off until then.')+'</span></div><em class="rs-pill '+(RS.me.b2?'ok':'warn')+'">'+(RS.me.b2?'Connected':'Not set up')+'</em></div>';
  h+='<div class="rs-grid">';
  RSL.forEach(function(L){
    if(L.sec&&!RSS){RSS=1;h+='</div><h2 class="rs-sech">Reset one part only</h2><p class="ad-muted" style="margin:0 0 .8rem">Each one backs up first (CSV + files), then clears only that part. The owner can give each admin single parts below.</p><div class="rs-grid">'}
    var can=L.sec?!!(acc.owner||acc.l3||(acc.sec||[]).indexOf(L.n)>-1):!!acc['l'+L.n],pv=RS.pv[L.n];
    h+='<section class="rs-card '+L.tone+'"><div class="rs-top">'+rsIc(L.ic,'rs-big')+'<div><h3>'+esc(L.t)+'</h3><span class="rs-tag">'+esc(L.tag)+'</span></div></div><p>'+esc(L.d)+'</p><p class="rs-keep">'+rsIc('<path d="M5 12l4 4 10-10"/>','rs-sm')+esc(L.keep)+'</p>'+
      '<div class="rs-btns"><button class="btn btn-ghost btn-sm" type="button" data-act="rs-pv" data-n="'+L.n+'"'+(can?'':' disabled')+'>Preview (changes nothing)</button><button class="btn btn-danger btn-sm" type="button" data-act="rs-go" data-n="'+L.n+'"'+(can&&RS.me.b2?'':' disabled')+'>Backup and reset…</button></div>'+
      (can?'':'<p class="ad-muted">You do not have access to this reset.</p>')+(pv?rsPreview(pv):'')+'</section>';
  });
  h+='</div><section class="rs-card plain"><div class="rs-top">'+rsIc('<path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M4 20h16"/>','rs-big')+'<div><h3>Restore from a backup file</h3><span class="rs-tag">Brings everything back</span></div></div><p>Choose the CSV that a reset gave you. Everything in it comes back as it was: users with their passwords, orders, chats, points and the files. If a person already signed up again with the same e-mail, his old data moves onto his new account.</p><div class="rs-btns"><label class="btn btn-solid btn-sm">Choose backup CSV<input type="file" id="rs-file" accept=".csv,text/csv" hidden></label></div></section>';
  if(ME&&ME.is_owner)h+=rsAccess();
  return h;
}
function rsPreview(pv){
  var P=pv.preview,T=P.tables||{},G={},tot=0,f=pv.files||{};
  Object.keys(T).forEach(function(k){if(!(T[k].rows>0))return;var nm=RSN[k]||[k.replace(/_/g,' '),'Other'];(G[nm[1]]=G[nm[1]]||[]).push({l:nm[0],n:T[k].rows,o:T[k].mode==='notowner'});tot+=T[k].rows});
  if(P.users)(G.Users=G.Users||[]).push({l:'User accounts (you stay)',n:P.users});
  var grp=RSG.concat(Object.keys(G).filter(function(g){return RSG.indexOf(g)<0})).filter(function(g){return G[g]}).map(function(g){
    return '<div class="rs-g"><h4>'+rsIc(RSI[g]||RSI.Admin,'rs-sm')+esc(g)+'</h4><ul>'+G[g].map(function(x){return '<li><span>'+esc(x.l)+(x.o?' <small>(not yours)</small>':'')+'</span><b>'+num(x.n)+'</b></li>'}).join('')+'</ul></div>'}).join('');
  var fl=[];if(f.sb&&f.sb.n)fl.push(['Supabase Storage',f.sb.n,f.sb.bytes]);if(f.r2&&f.r2.n)fl.push(['Cloudflare',f.r2.n,f.r2.bytes]);
  var fh=fl.length?'<div class="rs-g"><h4>'+rsIc('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>','rs-sm')+'Files</h4><ul>'+fl.map(function(x){return '<li><span>'+x[0]+'</span><b>'+num(x[1])+' · '+fsize(x[2])+'</b></li>'}).join('')+'</ul></div>':'';
  return '<div class="rs-pv"><div class="rs-pvh"><b>This reset would remove</b><span>'+num(tot)+' rows'+(fl.length?' and '+num(fl.reduce(function(t,x){return t+x[1]},0))+' files':'')+'</span></div>'+(grp||fh?grp+fh:'<p class="ad-muted">Nothing to remove right now.</p>')+
    ((P.missing||[]).length?'<p class="ad-muted rs-miss">Not in your database, skipped: '+esc(P.missing.join(', '))+'</p>':'')+'<p class="rs-word">To run it you will type the word <b>'+esc(pv.word)+'</b>.</p></div>';
}
var RSS_N=[[11, "Orders"], [12, "Feedback"], [13, "Analysis"], [14, "Notifications"], [15, "Points"], [16, "Projects"], [17, "Users"], [18, "Apps"], [19, "Chats"], [20, "Fees"]];
function rsAccess(){
  var A=RS.admins;
  if(A===null)return '<section class="rs-card plain"><p class="ad-muted">Loading admins…</p></section>';
  return '<section class="rs-card plain"><div class="rs-top">'+rsIc(RSI.Admin,'rs-big')+'<div><h3>Who may use the resets</h3><span class="rs-tag">Owner only setting</span></div></div><p>Only you by default. Tick what each admin may use.</p>'+
    (A.length?'<div class="ad-tablewrap"><table class="ad-table u-table"><thead><tr><th>Admin</th><th>1 Site cache</th><th>2 Management</th><th>3 Factory</th>'+RSS_N.map(function(q){return '<th>'+q[1]+'</th>'}).join('')+'<th></th></tr></thead><tbody>'+
      A.map(function(x){return '<tr data-rs-u="'+esc(x.id)+'"><td>'+esc(x.email||x.id)+'</td>'+[1,2,3].map(function(n){return '<td><input type="checkbox" class="rs-ck" data-n="'+n+'"'+(x['l'+n]?' checked':'')+' aria-label="Level '+n+'"></td>'}).join('')+RSS_N.map(function(q){return '<td><input type="checkbox" class="rs-ck" data-n="'+q[0]+'"'+((x.sec||[]).indexOf(q[0])>-1?' checked':'')+' aria-label="'+q[1]+'"></td>'}).join('')+'<td><button class="btn btn-ghost btn-sm" type="button" data-act="rs-acc" data-id="'+esc(x.id)+'">Save</button></td></tr>'}).join('')+'</tbody></table></div>':'<p class="ad-muted">There are no other admins.</p>')+'</section>';
}
/* ---- csv ---- */
function csvq(v){v=String(v);return /[",\r\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v}
function rsCsv(bk,level,draft){
  var R=[['kind','name','data']];
  R.push(['meta','backup',JSON.stringify({app:'SK',version:1,level:level,at:bk.db.meta.at,job:bk.job,tables:bk.db.meta.tables,counts:bk.db.meta.counts,users:bk.db.meta.users,files:bk.files.length,draft:!!draft})]);
  Object.keys(bk.db.tables).forEach(function(t){bk.db.tables[t].forEach(function(r){R.push(['row',t,JSON.stringify(r)])})});
  ((bk.db.auth&&bk.db.auth.users)||[]).forEach(function(u){R.push(['auth_user',u.email||'',JSON.stringify(u)])});
  ((bk.db.auth&&bk.db.auth.identities)||[]).forEach(function(i){R.push(['auth_identity',i.provider||'',JSON.stringify(i)])});
  bk.files.forEach(function(f){R.push(['file',f.s,JSON.stringify(f)])});
  if(draft)R.push(['draft','site',JSON.stringify(draft)]);
  R.push(['end','lines',String(R.length)]);
  return R.map(function(r){return r.map(csvq).join(',')}).join('\r\n');
}
function csvParse(t){
  var rows=[],row=[],f='',q=false,i=0,c;
  if(t.charCodeAt(0)===0xFEFF)t=t.slice(1);
  for(;i<t.length;i++){c=t[i];
    if(q){if(c==='"'){if(t[i+1]==='"'){f+='"';i++}else q=false}else f+=c}
    else if(c==='"')q=true;
    else if(c===','){row.push(f);f=''}
    else if(c==='\n'||c==='\r'){if(c==='\r'&&t[i+1]==='\n')i++;row.push(f);f='';rows.push(row);row=[]}
    else f+=c}
  if(f!==''||row.length){row.push(f);rows.push(row)}
  return rows;
}
function rsRead(text){
  var R=csvParse(text).filter(function(r){return r.length>=3||(r.length===1&&r[0]==='')===false&&r.length>1});
  if(!R.length||R[0][0]!=='kind')throw new Error('This is not a backup file from this site.');
  var end=R[R.length-1];if(end[0]!=='end'||+end[2]!==R.length-1)throw new Error('The file is incomplete or damaged ('+(end[0]==='end'?'line count does not match':'the last line is missing')+'). Nothing was changed.');
  var meta=null,P={meta:null,tables:{},auth:{users:[],identities:[]}},files=[],draft=null;
  R.slice(1,-1).forEach(function(r){var k=r[0],d;
    if(k==='meta'){meta=JSON.parse(r[2])}
    else if(k==='row'){d=JSON.parse(r[2]);(P.tables[r[1]]=P.tables[r[1]]||[]).push(d)}
    else if(k==='auth_user')P.auth.users.push(JSON.parse(r[2]));
    else if(k==='auth_identity')P.auth.identities.push(JSON.parse(r[2]));
    else if(k==='file')files.push(JSON.parse(r[2]));
    else if(k==='draft')draft=JSON.parse(r[2])});
  if(!meta||meta.app!=='SK')throw new Error('This is not a backup file from this site.');
  P.meta=meta;
  return {payload:P,files:files,draft:draft};
}
function rsDownload(name,text){var b=new Blob(['\ufeff'+text],{type:'text/csv;charset=utf-8'}),a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=name;document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},4000)}
/* ---- the flow window ---- */
function rsBox(){
  var o=document.getElementById('rs-box');
  if(!o){o=document.createElement('div');o.id='rs-box';o.className='md-back rs-back';document.body.appendChild(o);
    o.addEventListener('click',function(e){var t=e.target.closest('[data-rf]');if(!t)return;rfAct(t.getAttribute('data-rf'),t)});
    o.addEventListener('input',function(e){if(e.target.id==='rf-w'||e.target.id==='rf-ck')rfConfirmState()});
  }
  return o;
}
function rfConfirmState(){var w=document.getElementById('rf-w'),c=document.getElementById('rf-ck'),b=document.getElementById('rf-run');if(w&&c&&b)b.disabled=!(c.checked&&String(w.value).trim().toUpperCase()===RF.word)}
var RFTICK='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
function rfSteps(list,at,fail){return '<ol class="rf-s">'+list.map(function(t,i){var c=i<at?'done':i===at?(fail?'bad':'now'):'';return '<li class="'+c+'"><span class="rf-n">'+(i<at?RFTICK:fail&&i===at?'!':(c==='now'?'<b class="rf-spin"></b>':i+1))+'</span><span class="rf-t">'+esc(t)+'</span></li>'}).join('')+'</ol>'}
function rfPaint(){
  var o=rsBox(),rest=RF.kind==='restore',L=rest?null:rsFind(RF.level),tone=rest?'blue':L.tone;
  var h='<div class="rs-box '+tone+'" role="dialog" aria-modal="true"><div class="rs-bh">'+rsLogo()+'<div><h3>'+esc(rest?'Restore a backup':L.t)+'</h3><span>'+(rest?'Put everything back from a CSV file':'Backup first, then reset')+'</span></div></div><div class="rs-bb">';
  if(rest){
    h+=rfSteps(['Check the file','Put the data back','Put the files back','Done'],RF.at,RF.err);
    if(RF.at===0&&RF.info)h+='<div class="rf-info">'+RF.info+'</div><label class="rf-ckl"><input type="checkbox" id="rf-ck"> I want to restore this file now</label><div class="rs-act"><button class="btn btn-ghost" type="button" data-rf="close">Cancel</button><button class="btn btn-solid" id="rf-run" type="button" data-rf="restore-go">Restore now</button></div>';
  }else{
    h+=rfSteps(['Collect the data','Copy the files to Backblaze','Save the CSV file','Confirm','Reset','Done'],RF.at,RF.err);
    if(RF.bk&&RF.bk.fold)h+='<div class="rf-where">'+rsIc('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>','rs-sm')+'<div><small>Backup folder in Backblaze</small><b>'+esc(RF.bk.fold)+'</b></div></div>';
  }
  if(RF.msg)h+='<p class="rf-m'+(RF.err?' err':'')+'">'+esc(RF.msg)+'</p>';
  if(RF.pct!=null&&!RF.err&&RF.busy)h+='<div class="rf-bar"><i style="width:'+Math.round(RF.pct)+'%"></i></div><div class="rf-pc">'+Math.round(RF.pct)+'%</div>';
  if(!rest&&RF.at===3&&!RF.err&&!RF.done)h+='<div class="rf-warn">'+rsIc('<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4"/><path d="M12 17.5v.01"/>','rs-big')+'<div><b>This removes data from your live site.</b><span>It can only be brought back with the CSV file below and the Backblaze backup. Make sure the CSV is saved safely before you go on.</span></div></div>'+
    '<div class="rf-csv">'+rsIc('<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/>','rs-big')+'<div><b>'+esc(RF.csvName)+'</b><span>Downloaded. It contains your users\' password hashes, so keep it private.</span></div><button class="btn btn-ghost btn-sm" type="button" data-rf="again">Download again</button></div>'+
    '<label class="rf-f"><span>Type <b>'+esc(RF.word)+'</b> to continue</span><input id="rf-w" type="text" autocomplete="off" spellcheck="false" placeholder="'+esc(RF.word)+'"></label><label class="rf-ckl"><input type="checkbox" id="rf-ck"> I saved the CSV file in a safe place</label><div class="rs-act"><button class="btn btn-ghost" type="button" data-rf="close">Cancel, remove nothing</button><button class="btn btn-danger" id="rf-run" type="button" data-rf="run" disabled>Reset now</button></div>';
  if(RF.done)h+='<div class="rf-info ok">'+RF.done+'</div><div class="rs-act"><button class="btn btn-solid" type="button" data-rf="finish">Close and reload</button></div>';
  else if(RF.err)h+='<div class="rs-act"><button class="btn btn-ghost" type="button" data-rf="close">Close</button></div>';
  o.innerHTML=h+'</div></div>';
}
function rfFail(e,extra){RF.err=true;RF.busy=false;RF.msg=(e&&e.message?e.message:String(e))+(extra?' '+extra:'');rfPaint()}
function rsGo(level){
  RF={kind:'reset',level:level,at:0,pct:null,busy:true,msg:'Collecting the data…',word:RSW[level]};rfPaint();
  dlPostTo('sk-reset',{a:'prepare',level:level,who:{rank:({owner:'o',aadmin:'aa',sadmin:'sa',vadmin:'va'})[rankOf()]||'va',name:meName()}}).then(function(bk){
    RF.bk=bk;RF.word=bk.word||RF.word;RF.at=1;RF.pct=0;RF.msg='Copying '+bk.total+' file'+(bk.total===1?'':'s')+' ('+fsize(bk.bytes)+') to Backblaze…';rfPaint();
    if(!bk.total)return rfCsv();
    (function loop(from,st,tries){
      dlPostTo('sk-reset',{a:'copy',job:bk.job,from:from,st:st||{}}).then(function(r){RF.pct=r.total?r.next/r.total*100:100;RF.msg='Copied '+r.next+' of '+r.total+' files'+(r.part?' (a big file is in progress)':'')+'…';rfPaint();if(r.next<r.total||r.part)loop(r.next,r.part?r.st:null,0);else rfCsv()},
        function(e){var n=tries||0;if(n<5&&!/not allowed|not found/i.test(e.message||'')){RF.msg='A file did not copy, trying again ('+(n+1)+' of 5)…';rfPaint();setTimeout(function(){loop(from,e.st||st,n+1)},2500*(n+1));return}rfFail(e,'Nothing was removed.')});
    })(0,null,0);
  },function(e){rfFail(e,'Nothing was removed.')});
}
function rfCsv(){
  var dr=null;try{dr=store.get(SK.DRAFT_KEY)}catch(x){}
  var text=rsCsv(RF.bk,RF.level,dr);RF.csvText=text;RF.csvName='SK-backup-'+RSF[RF.level]+'-'+new Date().toISOString().slice(0,16).replace(/[:T]/g,'-')+'.csv';
  rsDownload(RF.csvName,text);RF.at=3;RF.busy=false;RF.pct=null;RF.msg='The data and '+RF.bk.total+' file'+(RF.bk.total===1?' is':'s are')+' backed up. Nothing has been removed yet.';rfPaint();
}
function rfRun(){
  var w=document.getElementById('rf-w');RF.at=4;RF.busy=true;RF.pct=null;RF.msg='Resetting…';rfPaint();
  dlPostTo('sk-reset',{a:'execute',job:RF.bk.job,word:w?w.value:''}).then(function(r){
    RF.done0=r;var total=r.total||0;
    if(RF.level>=1&&RF.level<=3){try{store.del(SK.DRAFT_KEY);draft=null;loadDraft()}catch(x){}}
    if(RF.level===3||RF.level===16||RF.level===17){rsCaches();try{LV.state='idle';LV.d={};UP={draft:null,open:{},busy:'',pg:'all',sold:null}}catch(x){}}
    if(!total)return rfFinish(r);
    RF.pct=0;RF.msg='Removing the files…';rfPaint();
    (function loop(from){dlPostTo('sk-reset',{a:'purge',job:RF.bk.job,from:from}).then(function(p){RF.pct=p.total?p.next/p.total*100:100;RF.msg='Removed '+p.next+' of '+p.total+' files…';rfPaint();if(p.next<p.total)loop(p.next);else rfFinish(r)},function(e){rfFail(e,'The data reset is done. Press Reset again later to finish the files; they are safe in Backblaze.')})})(0);
  },function(e){rfFail(e)});
}
/* after a reset the browser must forget what it kept: saved site data, drafts and counters (the login stays) */
function rsCaches(){try{['sk_live_v1','sk_sd','sk_authcfg','sk_tries','sk_locallock','sk_haspw'].forEach(function(k){localStorage.removeItem(k)});Object.keys(localStorage).forEach(function(k){if(/^(sk_live|sk_cache|sk_draft|sk_uploads|sk_proj)/i.test(k))localStorage.removeItem(k)});sessionStorage.clear()}catch(x){}}
function rfFinish(r){
  var T=(r.done&&r.done.tables)||{},n=Object.keys(T).reduce(function(t,k){return t+(+T[k]||0)},0);
  RF.at=5;RF.busy=false;RF.err=false;RF.msg='';RF.done='<p><b>Done.</b> '+n+' rows'+(r.done&&r.done.users?' and '+r.done.users+' users':'')+' removed'+(RF.bk.total?', '+RF.bk.total+' files moved to Backblaze':'')+'.</p><p class="ad-muted">Restore everything any time with the CSV and “Restore from a backup file”.</p>';rfPaint();
}
function rsRestorePick(file){
  RF={kind:'restore',at:0,busy:true,msg:'Reading the file…'};rfPaint();
  var rd=new FileReader();rd.onerror=function(){rfFail(new Error('Could not read the file.'))};
  rd.onload=function(){try{
    var x=rsRead(String(rd.result));RF.parsed=x;var m=x.payload.meta,rows=Object.keys(x.payload.tables).reduce(function(t,k){return t+x.payload.tables[k].length},0);
    RF.level=m.level;RF.busy=false;RF.msg='';
    RF.info='<p><b>'+esc(rsFind(m.level).t)+'</b> backup from '+esc(dtFmt(m.at))+'</p><ul><li>'+rows+' data rows in '+Object.keys(x.payload.tables).length+' tables</li><li>'+x.payload.auth.users.length+' users</li><li>'+x.files.length+' files</li>'+(x.draft?'<li>your unpublished site changes</li>':'')+'</ul>';
    rfPaint();
  }catch(e){rfFail(e)}};
  rd.readAsText(file);
}
function rfRestore(){
  var x=RF.parsed;RF.at=1;RF.busy=true;RF.pct=null;RF.msg='Putting the data back…';rfPaint();
  dlPostTo('sk-reset',{a:'restore_db',payload:x.payload}).then(function(r){
    RF.rep=r.report;
    var done=function(){
      if(x.draft){try{store.put(SK.DRAFT_KEY,x.draft);draft=null;loadDraft()}catch(e){}}
      RF.at=3;RF.busy=false;RF.msg='';
      var rp=RF.rep||{},T=rp.tables||{},put=Object.keys(T).reduce(function(t,k){return t+(+T[k].put||0)},0),sk=Object.keys(T).reduce(function(t,k){return t+(+T[k].skipped||0)},0);
      RF.done='<p><b>Restored.</b></p><ul><li>Users brought back: '+(rp.users_created||0)+', matched to an account that already exists: '+(rp.users_matched||0)+(rp.users_skipped?', skipped: '+rp.users_skipped:'')+'</li><li>Rows put back: '+put+(sk?', already there or skipped: '+sk:'')+'</li><li>Files put back: '+(RF.filesDone||0)+'</li></ul>'+((rp.errors||[]).length?'<p class="rf-m err">Some parts could not be restored: '+esc(rp.errors.slice(0,5).join(' | '))+'</p>':'');
      rfPaint();
    };
    var files=x.files;if(!files.length)return done();
    RF.at=2;RF.pct=0;RF.msg='Putting '+files.length+' files back…';rfPaint();
    (function chunk(from){
      var part=files.slice(from,from+25);
      (function loop(i,st,tries){dlPostTo('sk-reset',{a:'restore_files',files:part,from:i,st:st||{}}).then(function(p){RF.filesDone=from+p.next;RF.pct=(RF.filesDone)/files.length*100;RF.msg='Put back '+RF.filesDone+' of '+files.length+' files'+(p.part?' (a big file is in progress)':'')+'…';rfPaint();
        if(p.next<part.length||p.part)loop(p.next,p.part?p.st:null,0);else if(from+25<files.length)chunk(from+25);else done()},function(e){var n=tries||0;if(n<5&&!/not allowed/i.test(e.message||'')){RF.msg='A file did not copy, trying again ('+(n+1)+' of 5)…';rfPaint();setTimeout(function(){loop(i,e.st||st,n+1)},2500*(n+1));return}rfFail(e,'The data is restored; run the restore again to finish the files.')})})(0,null,0);
    })(0);
  },function(e){rfFail(e)});
}
function rfAct(a,t){
  if(a==='close'){var o=document.getElementById('rs-box');if(o)o.remove();RF=null;return}
  if(a==='finish'){location.reload();return}
  if(a==='again'){if(RF&&RF.csvText)rsDownload(RF.csvName,RF.csvText);return}
  if(a==='run'){rfRun();return}
  if(a==='restore-go'){var c=document.getElementById('rf-ck');if(!c||!c.checked){RF.msg='Tick the box first.';rfPaint();return}rfRestore();return}
}
function rsAct(a,t){
  if(a==='rs-reload'){RS.state='idle';renderApp();return}
  if(a==='rs-pv'){var n=+t.dataset.n;t.disabled=true;t.textContent='Checking…';dlPostTo('sk-reset',{a:'plan',level:n}).then(function(r){RS.pv[n]=r;renderApp()},function(e){flash(e.message||'Failed.','err');renderApp()});return}
  if(a==='rs-go'){rsGo(+t.dataset.n);return}
  if(a==='rs-acc'){var row=t.closest('tr'),on=function(n){var c=row.querySelector('.rs-ck[data-n="'+n+'"]');return !!(c&&c.checked)},v=[1,2,3].map(on),sec=RSS_N.map(function(q){return q[0]}).filter(on);
    uApi('reset_access_set',{p_user:t.dataset.id,p_l1:v[0],p_l2:v[1],p_l3:v[2]}).then(function(){return uApi('reset_access_sec_set',{p_user:t.dataset.id,p_sec:sec})}).then(function(){var x=(RS.admins||[]).filter(function(q){return q.id===t.dataset.id})[0];if(x){x.l1=v[0];x.l2=v[1];x.l3=v[2];x.sec=sec}flash('Saved.');renderApp()},function(e){flash(e.status===404?'Run the V2 update 47 SQL first.':(e.message||'Failed.'),'err');renderApp()})}
}
function tabSecurity(){
  if(!ME.is_owner)return '';
  return '<div class="ad-head"><div><h1>Security</h1><p class="ad-muted">The first login screen, kept scrambled in your Supabase database.</p></div></div>'+
   '<div class="ad-card"><h2>First login screen</h2><p>Everybody (you and every admin) types these three things first, then their own admin code. Change them here any time. Nobody can read them back, not even from the database.</p>'+
   '<form class="ad-form" id="gate-form" novalidate autocomplete="off"><label class="f">Email<input type="email" id="g-e" autocomplete="off"></label><label class="f">Username<input type="text" id="g-u" autocomplete="off"></label>'+
   '<label class="f">Password <small>at least 12 characters</small><input type="password" id="g-p" autocomplete="new-password"></label><label class="f">Repeat password<input type="password" id="g-p2" autocomplete="new-password"></label>'+
   '<p class="ad-msg err" id="g-err" role="alert" hidden></p><div class="ad-top" style="margin:0"><button class="btn btn-solid btn-sm" type="submit">Save</button></div></form></div>'+
   '<div class="ad-card" style="margin-top:14px"><h2>Log out</h2><p>Every time you log out, or the session ends by itself, you need the first screen and your code again.</p><div class="ad-top" style="margin:0"><button class="btn btn-ghost btn-sm" type="button" data-act="logout">Log out now</button></div></div>';
}

/* ---------------- events ---------------- */
/* every Refresh button: throw away what is loaded for the open page and fetch it fresh from the server */
function refreshNow(){
  var T=ui.tab,safe=function(f){try{f()}catch(e){}};
  AU=undefined;DV=undefined;
  if(T==='users'||T==='admins'){safe(function(){U.state='idle'});safe(function(){ACC.state='idle'});if(T==='users')safe(loadUsers)}
  else if(T==='orders')safe(loadOrders);
  else if(T==='analysis'||T==='overview')safe(function(){A.state='idle'});
  else if(T==='points')safe(loadPoints);
  else if(T==='notify')safe(loadNotify);
  else if(T==='feedback')safe(loadFeedback);
  else if(T==='app')safe(loadAppConfig);
  else if(T==='store')safe(loadStore);
  else if(T==='chat')safe(function(){CH.state='idle'});
  else if(T==='requests')safe(function(){RQ.state='idle'});
  else if(T==='team')safe(function(){TM.state='idle'});
  else if(T==='activity')safe(function(){AC.state='idle'});
  else if(T==='security')safe(function(){SG.state='idle';SG.sbState='idle';SG.msg=''});
  else if(T==='live'||T==='uploads'||T==='content'){if(!dirty())safe(lvLoad)}
  else safe(function(){U.state='idle'});
  flash('Updated.');renderApp();
}
document.addEventListener('click',function(e){var t=e.target.closest&&e.target.closest('[data-act$="-refresh"]');if(!t)return;e.stopImmediatePropagation();e.preventDefault();refreshNow()},true);
function onClick(e){
  var t=e.target.closest('[data-tab],[data-col],[data-act]');if(!t)return;
  if(t.classList.contains('st-back')){ideLeave(t.dataset.tab);return}
  if(t.dataset.tab){if(t.dataset.sub)LV.sub=t.dataset.sub;if(t.dataset.sec)AN.sec=t.dataset.sec;goTab(t.dataset.tab);return}
  if(t.dataset.col&&!t.dataset.act){ui.col=t.dataset.col;ui.edit=null;ui.pv=null;renderApp();return}
  var a=t.dataset.act,i=+t.dataset.i,c=COLS.filter(function(x){return x.id===ui.col})[0]||COLS[0];
  if(a==='v-nav'){VW.nav=!VW.nav;saveView();applyView();var tg=document.querySelector('.sb-tg');if(tg){tg.setAttribute('aria-label',VW.nav?'Hide the side panel':'Show the side panel');tg.title=tg.getAttribute('aria-label')}return}
  if(a==='v-pal'){palPop(t);return}
  if(a==='v-theme'){VW.th=themeNow()==='dark'?'light':'dark';saveView();applyView();return}
  if(a==='v-size'){setTimeout(function(){pop(t,[{v:'s',t:'Small',on:VW.z==='s'},{v:'m',t:'Medium',on:VW.z==='m'},{v:'l',t:'Large',on:VW.z==='l'}],function(v){VW.z=v;saveView();applyView()})},0);return}
  if(a==='logout'){endSession();draft=null;ME=null;LOGIN_MSG='';view();return}
  if(a==='relogin'){expire('Please log in again.');return}
  if(a==='add'){ui.edit=listOf(c.id).length;renderApp();return}
  if(a==='edit'){ui.edit=i;renderApp();return}
  if(a==='cancel'){ui.edit=null;renderApp();return}
  if(a==='sg'){var ti=$('#f_type');if(ti){ti.value=t.dataset.v;ti.focus()}return}
  if(a==='up'||a==='down'){editList(c.id,function(L){var j=a==='up'?i-1:i+1;if(j<0||j>=L.length)return;var x=L[i];L[i]=L[j];L[j]=x});renderApp();return}
  if(a==='toggle'){editList(c.id,function(L){if(L[i]._off)delete L[i]._off;else L[i]._off=true});renderApp();return}
  if(a==='del'){ask('Delete "'+titleOf(listOf(c.id)[i])+'"? You can bring everything back with "Reset to defaults".','Delete',true).then(function(ok){if(ok){editList(c.id,function(L){L.splice(i,1)});flash('Deleted and saved.');renderApp()}});return}
  if(a==='reset-col'){ask('Reset "'+c.label+'" to the original content?','Reset',true).then(function(ok){if(ok){delete draft.lists[c.id];save();flash('Reset to defaults.');renderApp()}});return}
  if(a==='publish'){if(rankOf()==='vadmin'){sendReqDialog();return}publish();return}
  if(a==='discard'){ask('Discard your saved changes and go back to the published version?','Discard',true).then(function(ok){if(ok){store.del(SK.DRAFT_KEY);draft=null;loadDraft();flash('Changes discarded.');renderApp()}});return}
  if(a==='u-refresh'){loadUsers();return}
  if(a==='app-refresh'){loadAppConfig();return}
  if(a&&a.indexOf('st-')===0){storeAct(a,t);return}
  if(a==='al-clear'){var hf=$('input[name="appLogo"]');if(hf)hf.value='';var im=$('#al-img'),nn=$('#al-none');if(im){im.hidden=true;im.removeAttribute('src')}if(nn)nn.hidden=false;return}
  if(a==='a-refresh'){loadAnalysis();return}
  if(a==='o-refresh'){loadOrders();return}
  if(a==='o-sendfiles'){ask('Send the download link to the customer? They get a message and the tracking shows "Files sent".','Send').then(function(ok){if(!ok)return;uApi('admin_order_send_files',{p_order:+t.dataset.id}).then(function(){flash('Download link sent.');loadOrders(1)},function(er){flash(er.status===404?'Run supabase-update98.sql in Supabase first.':fail(er),'err');renderApp()})});return}
  if(a==='trk-new'){
    var nl=(window.prompt('Write the new step. It is saved and shows as a button on every order (adding it to an order is your choice):')||'').trim().slice(0,60);if(!nl)return;var toid=+t.dataset.id;
    uApi('admin_step_save',{p_label:nl}).then(function(){
      return ask('The step "'+nl+'" is saved for all orders. Add it to this order now too? (The customer sees it right away.)','Add to this order').then(function(yes){
        if(!yes){flash('Saved. Its button is on every order now.');loadOrders(1);return}
        return uApi('admin_order_step_add',{p_order:toid,p_label:nl}).then(function(){flash('Saved, and added to this order.');loadOrders(1)})})
    }).catch(function(er){flash(er.status===404?'Run the V2 update 12 SQL in Supabase first.':(er.message||'Failed.'),'err');renderApp()});return}
  if(a==='trk-sdel'){ask('Remove the saved step "'+t.dataset.l+'" from the list? Orders that already have it keep it.','Remove',true).then(function(ok){if(!ok)return;uApi('admin_step_unsave',{p_id:+t.dataset.sid}).then(function(){flash('Removed from the saved list.');loadOrders(1)},function(er){flash(er.message||'Failed.','err');renderApp()})});return}
  if(a==='trk-add'||a==='trk-custom'||a==='trk-del'){
    var lab=t.dataset.l;if(a==='trk-custom'){lab=(window.prompt('Write the new step shown to the customer (for example: Waiting for your files):')||'').trim();if(!lab)return}
    var pr=a==='trk-del'?uApi('admin_order_step_del',{p_id:+t.dataset.sid}):uApi('admin_order_step_add',{p_order:+t.dataset.id,p_label:lab.slice(0,60)});
    pr.then(function(){flash('Tracking updated.');loadOrders(1)},function(er){flash(er.message||'Failed. Run supabase-track.sql first.','err')});return}
  if(a==='o-del'||a==='o-delall'){
    var oids=a==='o-del'?[+t.dataset.id]:(O.shown||[]).slice();if(!oids.length)return;
    ask(a==='o-del'?'Delete order #'+oids[0]+' for good? This cannot be undone.':'Delete all '+oids.length+' orders shown in this list for good? This cannot be undone.','Delete',true).then(function(ok){if(!ok)return;
      uApi('admin_delete_orders',{p_ids:oids}).then(function(){O.list=O.list.filter(function(o){return oids.indexOf(o.id)<0});O.open=null;flash(oids.length>1?'Orders deleted.':'Order deleted.');renderApp()},function(er){flash(er.status===404?'Run the updated supabase-admin-access.sql in Supabase first.':fail(er),'err');renderApp()})});
    return}
  if(a==='pc-hide'||a==='pc-hide-all'){
    var cids=a==='pc-hide'?[+t.dataset.id]:((PT.d&&PT.d.codes)||[]).filter(function(c){return String(c.owner_id)===t.dataset.k&&(PT.hid||[]).indexOf(c.id)<0}).map(function(c){return c.id});if(!cids.length)return;
    ask(a==='pc-hide'?'Delete this code from the list? The person\'s monthly code limit still counts it.':'Delete all '+cids.length+' codes of this person from the list? Their monthly code limit still counts them.','Delete',true).then(function(ok){if(!ok)return;
      uApi('admin_points_hide',{p_ids:cids}).then(function(){PT.hid=(PT.hid||[]).concat(cids);flash('Deleted from the list.');renderApp()},function(er){flash(er.status===404?'Run the updated supabase-admin-access.sql in Supabase first.':fail(er),'err');renderApp()})});
    return}
  if(a==='nt-refresh'){loadNotify();return}
  if(a==='nt-send'){var tt=(document.getElementById('nt-t')||{}).value||'',bb=(document.getElementById('nt-b')||{}).value||'',ll=(document.getElementById('nt-l')||{}).value||'',kk=(document.getElementById('nt-k')||{}).value||'update',uu=(document.getElementById('nt-u')||{}).value||'';
    if(!tt.trim()){flash('Write a title first.','err');return}
    uApi('admin_notify_create',{p_title:tt.trim(),p_body:bb.trim(),p_link:ll.trim(),p_kind:kk,p_target:uu.trim()}).then(function(){flash('Sent. Users see it in their bell.');loadNotify()},function(er){flash(/Bad link/.test(er.message||'')?'The link must be a page name like points, or start with https://':/No such user/.test(er.message||'')?'No user found with that email or ID.':(er.message||'Failed.'),'err')});return}
  if(a==='na-add'){NT.draft=true;renderApp();return}
  if(a==='na-tg'){var bx=t.closest('.na-box'),o2=!bx.classList.contains('open');bx.classList.toggle('open',o2);t.setAttribute('aria-expanded',o2?'true':'false');try{localStorage.setItem('sk_na_open',o2?'1':'0')}catch(e){}return}
  if(a==='na-ct'){if(e.target.closest('.na-sw'))return;var cd=t.closest('.na-card'),o3=!cd.classList.contains('open');cd.classList.toggle('open',o3);t.setAttribute('aria-expanded',o3?'true':'false');var m3=naOpenSet();m3[cd.dataset.na]=o3?1:0;try{localStorage.setItem('sk_na_cards',JSON.stringify(m3))}catch(x){}return}
  if(a==='na-del'){var did=+t.dataset.id;if(!did){NT.draft=false;renderApp();return}ask('Delete this automatic message? People who already got it keep it.','Delete',true).then(function(ok){if(ok)uApi('admin_notify_auto_delete',{p_id:did}).then(function(){flash('Deleted.');loadNotify()},function(er){flash(er.message||'Failed.','err')})});return}
  if(a==='ac-clear'){var meP=AC.pres.filter(function(p){return p.me})[0],own=!AC.who||(meP&&AC.who===meP.id),perm=own&&ME&&ME.is_owner;
    ask(perm?'Clear your own history for good? This cannot be undone.':(own?'Clear this history on your side? The owner still keeps it.':'Clear this admin\'s history on your side only? The admin and other people still keep it.'),'Clear',true).then(function(ok){if(!ok)return;uApi('admin_activity_clear',{p_admin:own?null:AC.who}).then(function(){flash('Cleared.');loadAct()},function(er){flash(fail(er),'err')})});return}
  if(a==='fee-add'){FEE.draft=true;renderApp();return}
  if(a==='fee-reload'){FEE.list=undefined;FEE.err='';renderApp();return}
  if(a==='fee-pi'){var sg=document.getElementById('fe-p-'+t.dataset.id);if(sg){sg.dataset.v=t.dataset.v;[].forEach.call(sg.querySelectorAll('button'),function(b){if(b===t)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current')});feeRefresh()}return}
  if(a==='fee-save'){var fi=t.dataset.id,fg=function(p){return document.getElementById('fe-'+p+'-'+fi)};
    var fa=Number(fg('a').value);if(!(fa>=0)||!(fg('b').value.trim()||fg('s').value.trim())){flash('Write a big heading or a small text, and a number.','err');return}
    uApi('admin_fees_save',{p_id:fi==='new'?null:+fi,p_kind:fg('k').value,p_big:fg('b').value.trim(),p_small:fg('s').value.trim(),p_amount:fa,p_pct:fg('t').value==='1',p_on:!!fg('o').checked,p_price_in:fg('p').dataset.v,p_info:fg('i').value.trim()}).then(function(){FEE.draft=false;FEE.list=undefined;flash('Saved.');renderApp()},function(er){flash(fail(er),'err')});return}
  if(a==='fee-del'){var fd=t.dataset.id;if(fd==='new'){FEE.draft=false;renderApp();return}ask('Remove this charge? New orders will not have it.','Remove',true).then(function(ok){if(!ok)return;uApi('admin_fees_del',{p_id:+fd}).then(function(){FEE.list=undefined;renderApp()},function(er){flash(fail(er),'err')})});return}
  if(a==='na-save'){var ni=t.dataset.id,g=function(p){return document.getElementById('na-'+p+'-'+ni)},ev=t.dataset.ev;
    var args={p_id:ni==='new'?null:+ni,p_enabled:!!g('on').checked,p_important:!!g('im').checked,p_title:g('t').value.trim(),p_body:(function(){var cl=function(x){return (g(x)?g(x).value:'').replace(/[|\[\]]/g,' ').trim()},a=cl('bs'),b=cl('bd'),c=cl('bc'),t=g('b').value.trim();return (a||b||c)?(t||'{detail}')+'\n[btn:'+a+'|'+b+'|'+c+']':t})(),p_link:g('l').value.trim(),p_delay:ev==='after_join'&&g('d')?Math.round(+g('d').value||0):0};
    if(!args.p_title){flash('Write a title first.','err');return}
    uApi('admin_notify_auto_save',args).then(function(){NT.draft=false;flash('Saved.');loadNotify()},function(er){flash(/Bad link/.test(er.message||'')?'The link must be a page name like points, or start with https://':(er.message||'Failed.'),'err')});return}
  if(a==='nt-del'){var nid=+t.dataset.id;ask('Delete this update for everyone?','Delete',true).then(function(ok){if(ok)uApi('admin_notify_delete',{p_id:nid}).then(function(){flash('Deleted.');loadNotify()},function(er){flash(er.message||'Failed.','err')})});return}
  if(a==='pt-refresh'){loadPoints();return}
  if(a==='pt-block'||a==='pt-blockbox'){var who=a==='pt-block'?t.dataset.who:(document.getElementById('pt-who')||{}).value,blk=t.dataset.b==='1';
    if(!who||!who.trim()){flash('Type an email or user ID first.','err');return}
    var run=function(){uApi('admin_points_block',{p_who:who.trim(),p_block:blk,p_reason:''}).then(function(){flash(blk?'Points blocked.':'Points unblocked.');loadPoints()},function(er){flash(/No such user/.test(er.message||'')?'No user found with that email or ID.':(er.message||'Failed.'),'err')})};
    if(!blk&&t.dataset.kind==='ban')ask('This account was terminated. If you unblock it, the person can enter the website again only after 60 days. Continue?','Unblock').then(function(ok){if(ok)run()});else run();return}
  if(a==='pt-bonus'){var ex=document.querySelector('.pt-ex[data-who="'+t.dataset.who+'"]');var nv=parseInt(ex&&ex.value,10);if(isNaN(nv)||nv<0){flash('Enter 0 or a bigger number.','err');return}
    uApi('admin_points_bonus',{p_who:t.dataset.who,p_extra:nv}).then(function(){flash('Extra codes saved.');loadPoints()},function(er){flash(er.message||'Failed.','err')});return}
  if(a==='pt-rate'){uApi('admin_refresh_rate').then(function(r){flash(r?'Rate updated: 1 USD = '+r+' PKR.':'Rate could not be read.');loadPoints()},function(er){flash('Could not update. Turn on the http and pg_cron extensions in Supabase first.','err')});return}
  if(a==='an-export'){var dd=A.d||{},rows=[['Day','Sessions','Visitors']].concat((dd.daily||[]).map(function(x){return [x.day,x.sessions||0,x.visitors||0]}));var bl=new Blob([rows.map(function(r){return r.join(',')}).join('\n')],{type:'text/csv'}),l=document.createElement('a');l.href=URL.createObjectURL(bl);l.download='analysis.csv';l.click();return}
  if(a==='eco-kind'){EC.kind=t.dataset.v;renderApp();return}
  if(a==='eco-back'){EC.open=null;EC.msg='';ecoLoad();return}
  if(a==='eco-open'){uApi('admin_eco_open',{p_id:+t.dataset.id}).then(function(r){EC.open=r;EC.msg='';EC.steps=[];renderApp();ecoStepsLoad(r.id);uApi('admin_eco_list').then(function(l){EC.list=l||[]})},function(er){flash(er.message||'Could not open.','err')});return}
  if(a==='eco-get'){EC.msg='Preparing the download…';renderApp();dlPostTo('sk-eco',{a:'get',path:t.dataset.p}).then(function(r){EC.msg='';renderApp();window.open(r.url,'_blank','noopener')},function(er){EC.msg=er.message||'Could not prepare it.';renderApp()});return}
  if(a==='eco-step'){uApi('admin_eco_step_add',{p_id:+t.dataset.id,p_label:t.dataset.l}).then(function(){ecoStepsLoad(+t.dataset.id)},function(er){flash(fail(er,'Could not add the step.'),'err')});return}
  if(a==='eco-close'){ask('Close this ECO? The customer is told, and the files he attached are deleted from Cloudflare.','Close ECO',false).then(function(ok){if(!ok)return;uApi('admin_eco_close',{p_id:+t.dataset.id}).then(function(paths){return dlPostTo('sk-eco',{a:'purge',paths:paths||[]}).catch(function(){})}).then(function(){flash('ECO closed.');EC.open=null;ecoLoad()},function(er){flash(er.message||'Could not close.','err')})});return}
  if(a==='eco-grant'){uApi('admin_eco_grant',{p_order:+t.dataset.id}).then(function(){flash('The customer can send one more ECO on this order.')},function(er){flash(er.message||'Failed.','err')});return}
  if(a==='eco-order'){var oid=+t.dataset.id;EC.open=null;O.ty=O.list.some(function(o){return o.id===oid&&o.item==='CCO'})?'cco':'common';O.open=oid;renderApp();return}
  if(a==='eco-price'){var pv=parseFloat((document.getElementById('eco-price')||{}).value);uApi('admin_eco_price_set',{p:pv}).then(function(){EC.price=pv;flash('Price saved.')},function(er){flash(er.message||'Could not save.','err')});return}
  if(a==='sg-sub'){SG.sub=t.dataset.v;sgPaint();return}
  if(a==='sg-c2'){SG.c2State='idle';sgPaint();return}
  if(a==='sg-b2'||a==='sg-b2o'||a==='sg-b2d'||a==='sg-b2fd'){b2Act(a,t);return}
  if(a==='sg-refresh'){SG.state='idle';SG.sbState='idle';SG.msg='';renderApp();return}
  if(a==='sg-open'){var pp=t.dataset.p;SG.open[pp]=!SG.open[pp];renderApp();return}
  if(a==='sg-del'){var kk=t.dataset.k;ask('Delete "'+sgName(kk)+'" from Cloudflare for good? Anyone who needed it can no longer download it.','Delete',true).then(function(ok){if(!ok)return;sgPost({a:'del',key:kk}).then(function(){SG.items=SG.items.filter(function(x){return x.k!==kk});SG.msg='Deleted.';renderApp()},function(er){flash(er.message||'Could not delete.','err')})});return}
  if(a==='an-sec'){AN.sec=t.dataset.v;smooth(function(){renderApp()});return}
  if(a==='an-op'){AN.op=t.dataset.v;renderApp();return}
  if(a==='pt-view'){PT.view=t.dataset.v;renderApp();if(PT.view==='phones'){uApi('admin_phone_list').then(function(r){PT.ph=r||[];renderApp()},function(er){PT.ph=[];flash(er.message||'Failed.','err');renderApp()})}return}
  if(a==='pt-phone'){var pb=t.dataset.b==='1';uApi('admin_set_phone_verified',{p_who:t.dataset.who,p_flag:pb}).then(function(){flash(pb?'Phone verified.':'Verification removed.');return uApi('admin_phone_list')}).then(function(r){PT.ph=r||[];renderApp()},function(er){flash(er.message||'Failed.','err')});return}
  if(a==='pt-grant'){var gw=((document.getElementById('pg-who')||{}).value||'').trim(),gn=parseInt((document.getElementById('pg-n')||{}).value,10),gt=((document.getElementById('pg-note')||{}).value||'').trim();
    if(!gw||isNaN(gn)||gn<1){flash('Type an email or ID and a number of points.','err');return}
    uApi('admin_points_grant',{p_who:gw,p_points:gn,p_note:gt}).then(function(){flash(gn+' points given.');loadPoints()},function(er){flash(/No such user/.test(er.message||'')?'No user found with that email or ID.':(er.message||'Failed.'),'err')});return}
  if(a==='pt-save'){var inp=document.querySelector('[data-pk="'+t.dataset.k+'"]');uApi('admin_points_set',{p_k:t.dataset.k,p_v:(inp&&inp.value||'').trim()}).then(function(){flash('Saved.');loadPoints()},function(er){flash(/Bad value/.test(er.message||'')?'Enter a number greater than 0.':(er.message||'Failed.'),'err');renderApp()});return}
  if(a==='f-refresh'){loadFeedback();return}
  if(a==='f-av'){smoothPart(function(){F.av=t.dataset.v},'.fb-part');return}
  if(a==='u-who'){U.who=t.dataset.v;renderApp();return}
  if(a==='f-kind'){smoothPart(function(){if(t.dataset.v==='appeal'&&(F.sort==='high'||F.sort==='low'))F.sort='new';F.kind=t.dataset.v;F.reply=null},'.fb-part');return}
  if(a==='f-reply'){F.reply=t.dataset.id?+t.dataset.id:null;renderApp();var ta=$('#f-text');if(ta)ta.focus();return}
  if(a==='f-mail'){var tx=$('#f-text');t.href=t.href.split('&body=')[0]+'&body='+encodeURIComponent(tx?tx.value:'');return}
  if(a==='f-file'){openFile(t.dataset.path,t.dataset.name);return}
  if(a==='f-menu'){e.stopPropagation();fbMenu(t,+t.dataset.id);return}
  if(a==='o-est'){O.estv=true;O.estd=null;renderApp();return}
  if(a==='o-est-x'){O.estv=false;renderApp();return}
  if(a&&a.indexOf('es-')===0){estAct(a,t);return}
  if(a&&a.indexOf('rs-')===0){rsAct(a,t);return}
  if(a&&a.indexOf('oc-')===0){chAct(a,t);return}
  if(a==='o-open'){O.open=+t.dataset.id;O.sw=false;renderApp();return}
  if(a==='o-sw'){O.sw=!O.sw;renderApp();return}
  if(a==='o-close'){O.open=null;O.sw=false;renderApp();return}
  if(a==='o-hist'){O.hist=true;O.hl=null;renderApp();return}
  if(a==='o-hist-x'){O.hist=false;renderApp();return}
  if(a==='o-sort'){O.sort=O.sort==='old'?'new':'old';renderApp();return}
  if(a==='o-st'){O.st=t.dataset.v;renderApp();return}
  if(a==='o-ty'){O.ty=t.dataset.v;O.st='all';O.open=null;renderApp();return}
  if(a==='o-set'){uApi('admin_set_order',{p_id:+t.dataset.id,p_status:t.dataset.s}).then(function(){flash('Order updated.');loadOrders(1)},function(er){flash(er.message||'Failed.','err');renderApp()});return}
  if(a==='bk-set'||a==='bk-none'||a==='bk-un'||a==='bk-del'){var bid=t.dataset.id,bu2=U.list.filter(function(z){return z.id===bid})[0]||{};
    var bd=function(p,m){p.then(function(){flash(m);return loadUsersQuiet()},function(er){flash(fail(er),'err');renderApp()})};
    if(a==='bk-set'){var bdd=Math.round(+(document.getElementById('bk-d-'+bid)||{}).value);if(!(bdd>=1&&bdd<=3650)){flash('Type days from 1 to 3650.','err');renderApp();return}bd(uApi('admin_block_days',{p_uid:bid,p_days:bdd,p_biz:(document.getElementById('bk-t-'+bid)||{}).value==='1'}),'Timer set.');return}
    if(a==='bk-none'){bd(uApi('admin_block_days',{p_uid:bid,p_days:0,p_biz:false}),'Timer removed.');return}
    if(a==='bk-un'){ask(bu2.blocked_until?'Unblock this person now?':'This account was terminated. If you unblock it, the person can enter the website again only after 60 days. Continue?','Unblock').then(function(ok){if(ok)bd(uApi('admin_set_blocked',{uid:bid,flag:false}),'User unblocked.')});return}
    ask('Delete this person for good? Their account and its data are removed. This cannot be undone.','Delete',true).then(function(ok){if(ok)bd(uApi('admin_delete_user',{uid:bid}),'Deleted.')});return}
  if(a==='try-save'){trySave();return}
  if(a==='dv-open'){dvOpen(t.dataset.k);return}
  if(a==='dv-set'){uApi('admin_device_set',{p_key:t.dataset.k,p_action:t.dataset.a}).then(function(){flash('Done.');loadDev()},function(er){flash(fail(er),'err');renderApp()});return}
  if(a==='au-save'){var ak=t.dataset.k;bdAuto(ak);return}
  if(a==='pt-def-save'){var dv=(document.getElementById('pt-def')||{}).value||'';try{localStorage.setItem('sk_pn_def',dv.trim()||PN_DEF)}catch(x){}flash('Default message saved.');renderApp();return}
  if(a==='pt-phone-no'){phoneNo(t.dataset.who);return}
  if(a==='u-open'){U.open=U.open===t.dataset.id?null:t.dataset.id;renderApp();return}
  if(a==='u-block'){var f=t.dataset.flag==='1',id=t.dataset.id;
    if(!f){uAct(uApi('admin_set_blocked',{uid:id,flag:false}),'User unblocked.');return}
    var bu=U.list.filter(function(z){return z.id===id})[0]||{id:id};
    blockDialog(bu).then(function(r){if(!r)return;
      var p;
      if(r.kind==='terminate')p=r.simple?uApi('admin_set_blocked',{uid:id,flag:true}):uApi('admin_block_user',{uid:id,p_kind:'terminate',p_html:r.html,p_days:0});
      else if(r.kind==='suspend')p=uApi('admin_block_user',{uid:id,p_kind:'terminate',p_html:r.html,p_days:r.days});
      else if(r.kind==='points')p=r.simple?uApi('admin_points_block',{p_who:id,p_block:true,p_reason:''}):uApi('admin_points_block_reason',{p_who:id,p_html:r.html});
      else p=uApi('admin_block_user',{uid:id,p_kind:'orders',p_html:r.html,p_days:0});
      uAct(p,({terminate:'Account terminated.',suspend:'Account suspended for '+r.days+' days.',points:'Points blocked.',orders:'Orders blocked.'})[r.kind])});return}
  if(a==='u-unorders'){uAct(uApi('admin_unblock_orders',{uid:t.dataset.id}),'Orders unblocked.');return}
  if(a==='u-unpoints'){uAct(uApi('admin_points_block',{p_who:t.dataset.id,p_block:false,p_reason:''}),'Points unblocked.');return}
  if(a==='u-appeal-ok'){var aid=+t.dataset.id,au=t.dataset.uid,ak=t.dataset.kind||'account',ac=t.dataset.code||'';
    var qs={points:'Unblock this person\'s Points and close the appeal?',orders:'Unblock this person\'s orders and close the appeal?',email:'Mark this email as verified and close the appeal?'}[ak]||'Unblock this person and close their appeal?';
    ask(qs,ak==='email'?'Verify':'Unblock').then(function(ok){if(!ok)return;
      var act=ak==='email'?uApi('admin_confirm_email',{uid:au}):ak==='orders'?uApi('admin_unblock_orders',{uid:au}):(ak==='points'||ac==='5PB60')?uApi('admin_points_block',{p_who:au,p_block:false,p_reason:''}):uApi('admin_set_blocked',{uid:au,flag:false});
      act.then(function(){return uApi('admin_close_appeal',{aid:aid})}).then(function(){flash(ak==='email'?'Email verified. Appeal closed.':'Unblocked. Appeal closed.');loadUsersQuiet().catch(function(){});loadFeedback(true)},function(er){flash(er.message||'Failed.','err');renderApp()})});return}
  if(a==='u-appeal-no'){var rid=+t.dataset.id;ask('Reject this appeal? The person stays blocked.','Reject',true).then(function(ok){if(ok)uApi('admin_close_appeal',{aid:rid}).then(function(){flash('Appeal rejected.');loadFeedback(true)},function(er){flash(er.message||'Failed.','err');renderApp()})});return}
  if(a==='u-admin'){var g=t.dataset.flag==='1',gid=t.dataset.id;ask(g?'Make this person an admin? You then get a code to give them, and you choose what they may open.':'Remove this person\'s admin rights?',g?'Make admin':'Remove',!g).then(function(ok){if(!ok)return;
    uApi('admin_set_admin',{uid:gid,flag:g}).then(function(){
      U.state='idle';ACC.state='idle';
      if(!g){delete SHOWN[gid];ACC.open=null;flash('Admin rights removed.');renderApp();return}
      return uApi('admin_code_new',{uid:gid}).then(function(c){SHOWN[gid]=c;ACC.open=gid;ui.tab='admins';flash('Admin made. Their code is below: give it to them, then choose their rights.');renderApp()})
    }).catch(function(er){flash(er.message||'Failed.','err');renderApp()})});return}
  if(a==='acc-code'||a==='acc-self'){var cid=a==='acc-self'?ME.id:t.dataset.id;
    ask(a==='acc-self'?'Make a new code for yourself? Your old code stops working at once.':'Make a new code for this admin? The old code stops working at once and they are logged out.','Make new code',false).then(function(ok){if(ok)uApi('admin_code_new',{uid:cid}).then(function(c){SHOWN[a==='acc-self'?'self':cid]=c;if(a!=='acc-self')ACC.open=cid;ACC.state='idle';flash('New code made. It is shown below.');renderApp()},function(er){flash(er.message||'Failed.','err')})});return}
  if(a==='acc-open'){ACC.open=ACC.open===t.dataset.id?null:t.dataset.id;renderApp();return}
  if(a==='acc-copy'){var cv=SHOWN[t.dataset.id];if(cv&&navigator.clipboard)navigator.clipboard.writeText(cv).then(function(){t.textContent='Copied'},function(){t.textContent='Select and copy it'});return}
  if(a==='acc-dismiss'){uApi('admin_alert_clear',{uid:t.dataset.id}).then(function(){ACC.state='idle';flash('Dismissed.');renderApp()},function(er){flash(er.message||'Failed.','err')});return}
  if(a==='ac-refresh'){AC.state='idle';renderApp();return}
  if(a==='ac-pick'){AC.who=t.dataset.id||null;AC.state='idle';renderApp();return}
  if(a==='rd-edit'){RDE=true;renderApp();return}
  if(a==='rd-cancel'){RDE=false;renderApp();return}
  if(a==='rd-save'){
    var nd={};['vadmin','sadmin','aadmin'].forEach(function(r){nd[r]=[].map.call(document.querySelectorAll('input[data-rd="'+r+'"]:checked'),function(i){return i.dataset.p})});
    Promise.all(Object.keys(nd).map(function(r){return uApi('admin_rank_defaults_set',{p_rank:r,p_perms:nd[r]})})).then(function(){RD=nd;RDE=false;flash('Default rights saved.');renderApp()},function(er){flash(er.status===404?'Run the newest supabase-admin-access.sql in Supabase first.':(er.message||'Failed.'),'err')});return}
  if(a==='acc-save'){var card=t.closest('.acc'),ps=[].map.call(card.querySelectorAll('input[data-perm]:checked'),function(i){return i.dataset.perm});
    uApi('admin_set_perms',{uid:t.dataset.id,p_perms:ps}).then(function(){ACC.state='idle';flash('Admin rights saved.');renderApp()},function(er){flash(er.message||'Failed.','err')});return}
  if(a==='acc-refresh'){ACC.state='idle';renderApp();return}
  if(a==='x-cancel'){ask('Cancel the handover? The new owner loses owner rights at once.','Cancel handover',true).then(function(ok){if(ok)uApi('admin_cancel_handover').then(function(){U.state='idle';flash('Handover cancelled. You are the only owner again.');uApi('admin_whoami').then(function(me){ME=me;renderApp()},function(){renderApp()})},function(er){flash(er.message||'Failed.','err');renderApp()})});return}
  if(a==='x-owner'){var to=$('#x-to').value;ask('Hand over ownership? The new owner gets owner rights at once. You keep yours for 3 days and can cancel until then.','Hand over',true).then(function(ok){if(ok)uApi('admin_transfer_owner',{uid:to}).then(function(){U.state='idle';flash('Done. The new owner has owner rights now; yours end in 3 days unless you cancel.');return uApi('admin_whoami').then(function(me){ME=me;renderApp()})},function(er){flash(er.message||'Failed.','err');renderApp()})});return}
  if(a==='goto-col'){ui.tab='content';ui.col=t.dataset.col;ui.edit=null;ui.pv=null;renderApp();return}
  if(a==='st-dev'){ui.dev=t.dataset.v;renderStudio();return}
  if(a==='st-reload'){stReload(true);return}
  if(a==='st-copy'){var cc=colOf(),txt=JSON.stringify(listOf(cc.id),null,2);(navigator.clipboard?navigator.clipboard.writeText(txt):Promise.reject()).then(function(){flash('Code copied.')},function(){flash('Could not copy. Select the code and press Ctrl+C.','err')});renderApp();return}
}
app.addEventListener('click',onClick);
acts.addEventListener('click',onClick);
app.addEventListener('input',function(e){var t=e.target;
  if(t.id==='o-q'){O.q=t.value;var bx=$('#o-tbl');if(bx)bx.innerHTML=ordTable();return}
  if(O.open&&(t.id==='ch-t'||(t.classList&&t.classList.contains('ch-o')))){var f=chS(O.open).form;if(t.id==='ch-t')f.text=t.value;else f.opts[+t.dataset.i]=t.value;return}
});
app.addEventListener('input',function(e){if(e.target.id==='u-q'){U.q=e.target.value;var b=$('#u-body');if(b)b.innerHTML=uRows();enhance(app)}});
app.addEventListener('submit',function(e){
  if(e.target.id==='store-form'){e.preventDefault();saveStore(e.target);return}
  var id=e.target.id;
  if(e.target.classList.contains('fb-form')){
    e.preventDefault();var fid=+e.target.dataset.id,txt=$('#f-text').value.trim();
    if(txt.length<2){flash('Write a reply first.','err');renderApp();return}
    uApi('admin_reply_feedback',{p_id:fid,p_reply:txt}).then(function(){F.reply=null;flash('Reply saved.');loadFeedback(true)},function(er){flash(er.status===404?'Replies are not installed yet. Run supabase-owner.sql.':(er.message||'Failed.'),'err');renderApp()});
    return;
  }
  if(id==='item-form'){
    e.preventDefault();
    var c=COLS.filter(function(x){return x.id===ui.col})[0]||COLS[0];
    if(saveItem(c)){ui.edit=null;renderApp()}
    return;
  }
  if(id==='pages-form'){
    e.preventDefault();var f=e.target;
    var pg={},sc={};
    [].forEach.call(f.querySelectorAll('input[type=checkbox]'),function(i){
      var p=i.name.split(':');if(!i.checked)(p[0]==='page'?pg:sc)[p[1]]=false;
    });
    if(Object.keys(pg).length)draft.settings.pages=pg;else delete draft.settings.pages;
    if(Object.keys(sc).length)draft.settings.sections=sc;else delete draft.settings.sections;
    save();flash('Saved. Press Publish at the top when you want it live.');renderApp();return;
  }
  if(id==='app-cfg-form'){
    e.preventDefault();var fa=e.target,btn=$('#app-cfg-save');
    var secs={};
    APP_SEC.forEach(function(s){var ch=fa.querySelector('input[name="sec:'+s[0]+'"]');secs[s[0]]=ch?!!ch.checked:true});
    var cfg={
      appLogo:(fa.elements.appLogo&&fa.elements.appLogo.value)||'',
      appName:(fa.elements.appName.value||'').trim()||APP_DEF.appName,
      appSubtitle:(fa.elements.appSubtitle.value||'').trim()||APP_DEF.appSubtitle,
      supportEmail:(fa.elements.supportEmail.value||'').trim()||APP_DEF.supportEmail,
      minVersion:(fa.elements.minVersion.value||'').trim()||'1.0.0',
      defaultCurrency:fa.elements.defaultCurrency.value||'PKR',
      maintenance:!!fa.elements.maintenance.checked,
      maintenanceMsg:(fa.elements.maintenanceMsg.value||'').trim()||APP_DEF.maintenanceMsg,
      announcementOn:!!fa.elements.announcementOn.checked,
      announcementTitle:(fa.elements.announcementTitle.value||'').trim(),
      announcementText:(fa.elements.announcementText.value||'').trim(),
      sections:secs
    };
    if(btn){btn.disabled=true;btn.textContent='Saving…'}
    uApi('admin_set_app_config',{p_config:cfg}).then(function(res){
      APP_CFG.d=res||cfg;APP_CFG.state='ready';APP_CFG.err='';
      if(btn){btn.disabled=false;btn.textContent='Save App Infrastructure'}
      flash('App infrastructure updated live.');renderApp();
    },function(er){
      if(btn){btn.disabled=false;btn.textContent='Save App Infrastructure'}
      flash(er.status===404?'Run updated supabase-notifications.sql in Supabase first.':(er.message||'Failed.'),'err');
    });
    return;
  }
  if(id==='settings-form'){
    e.preventDefault();var f2=e.target,v=function(n){return f2.elements[n].value.trim()};
    var n=v('skillsManual'),sx=f2.elements.skillsSuffix.value;
    if(n==='')delete draft.settings.skillsManual;else draft.settings.skillsManual=Math.max(0,Math.min(99,parseInt(n,10)||0));
    delete draft.settings.skillsMode;
    if(sx===''||sx==='+')delete draft.settings.skillsSuffix;else draft.settings.skillsSuffix=sx;
    var tx={};TEXTS.forEach(function(t){var x=v('t_'+t[0]);if(x)tx[t[0]]=x});
    if(Object.keys(tx).length)draft.settings.texts=tx;else delete draft.settings.texts;
    save();flash('Saved. Press Publish at the top when you want it live.');renderApp();return;
  }
});
app.addEventListener('change',function(e){
  if(e.target.id!=='al-file')return;
  var f=e.target.files&&e.target.files[0];if(!f)return;
  if(!/^image\//.test(f.type)){flash('Please choose an image file.','err');return}
  editImage(f,192).then(function(u){e.target.value='';if(!u)return;
    var hf=$('input[name="appLogo"]');if(hf)hf.value=u;var g=$('#al-img'),nn=$('#al-none');if(g){g.src=u;g.hidden=false}if(nn)nn.hidden=true});
});
app.addEventListener('change',function(e){
  var t=e.target;
  if(t.id==='st-page'){ui.pv=t.value;renderStudio();return}
  if(t.id==='an-days'){A.days=+t.value;A.lv=null;A.lvSig='';renderApp();return}
  if(t.id==='u-st'){U.st=t.value;renderApp();return}
  if(t.id==='u-sort'){U.sort=t.value;renderApp();return}
  if(t.id==='f-sort'){F.sort=t.value;renderApp();return}
  if(t.id==='o-ty'){O.ty=t.value;renderApp();return}
  if(t.getAttribute&&t.getAttribute('data-b2up')){b2Upload(t);return}
  if(t.id==='rs-file'){var fl=t.files&&t.files[0];t.value='';if(fl)rsRestorePick(fl);return}
  if(t.id==='ch-f'&&O.open){var fm=chS(O.open).form,add=[].slice.call(t.files||[]).filter(function(x){return /^(image|video)\//.test(x.type)});if(add.length<(t.files||[]).length)flash('Only pictures and videos can be added.','err');fm.files=fm.files.concat(add).slice(0,10);t.value='';renderApp();return}
  if(t.name==='ch-mu'&&O.open){chS(O.open).form.multi=t.value==='1';return}
  if(t.id==='o-stsel'){O.st=t.value;renderApp();return}
  if(t.id==='o-pk'){O.pk=t.value;var cc=O.list.filter(function(o){return t.value==='all'||(t.value==='cco')===(o.item==='CCO')})[0];if(cc)O.open=cc.id;renderApp();return}
    if(t.id==='o-st'){O.st=t.value;renderApp();return}
  if(t.id==='o-sort'){O.sort=t.value;renderApp();return}
  var s=t.closest&&t.closest('.u-role');if(s){uAct(uApi('admin_set_role',{uid:s.dataset.id,new_role:s.value}),'Access updated.');return}
  if(t.id==='imp'&&t.files&&t.files[0]){
    var r=new FileReader();
    r.onload=function(){
      try{
        var s2=String(r.result),a=s2.indexOf('{'),b=s2.lastIndexOf('}');
        var obj=JSON.parse(s2.slice(a,b+1));
        if(!obj||typeof obj!=='object'||(obj.lists&&typeof obj.lists!=='object'))throw 0;
        var clean={v:1,lists:{},settings:(obj.settings&&typeof obj.settings==='object')?obj.settings:{}};
        Object.keys(obj.lists||{}).forEach(function(k){if(Array.isArray(obj.lists[k])&&COLS.some(function(c){return c.id===k}))clean.lists[k]=obj.lists[k]});
        draft=clean;save();flash('Loaded and saved as your changes.');
      }catch(x){flash('That file could not be read. Use a site-data.js made by this panel.','err')}
      renderApp();
    };
    r.readAsText(t.files[0]);
  }
});

/* ================= ranks, profile, bell, chat, requests, server load, IDE entry and tips ================= */
var RANKN={owner:'Owner',aadmin:'A Admin',sadmin:'S Admin',vadmin:'vAdmin'};
function rankOf(){return ME&&(ME.is_owner?'owner':(ME.rank||'vadmin'))||'vadmin'}
function can(p){return !!(ME&&(ME.is_owner||(ME.perms||[]).indexOf(p)>-1))}
/* tick colours: vAdmin grey with white tick, S Admin white with black tick, A Admin and owner black with white tick */
function vbOf(r){r=r||'vadmin';return VB.replace('class="vb"','class="vb vb-'+(r==='vadmin'?'v':r==='sadmin'?'s':'a')+'"')}
function rankChip(r){r=r||'vadmin';return '<em class="rk rk-'+(r==='vadmin'?'v':r==='sadmin'?'s':'a')+'">'+(RANKN[r]||r)+'</em>'}
function ini(s){return esc(String(s||'?').trim().charAt(0).toUpperCase())}
document.addEventListener('error',function(e){var i=e.target;if(i&&i.tagName==='IMG'&&i.parentNode&&i.parentNode.classList&&i.parentNode.classList.contains('av'))i.remove()},true);
function avatarHtml(av,name,cls){var k='<span class="av '+(cls||'')+'"><b class="av-i">'+ini(name)+'</b>';return av?k+'<img src="'+esc(av)+'" alt="" referrerpolicy="no-referrer"></span>':k+'</span>'}
function meName(){return (PRF.d&&PRF.d.username)||(ME&&ME.username)||(ME&&ME.name)||(ME&&ME.is_owner?'SkillsKnowledge':'Admin')}
function tm(d){try{return new Date(d).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}catch(e){return ''}}
function fail(er,fb){return (er&&er.message&&!/^(noauth|nosupabase)$/.test(er.message)?er.message:fb||'That did not work. Please try again.')}
function sizeOf(n){return n>1048576?(n/1048576).toFixed(1)+' MB':n>1024?Math.round(n/1024)+' KB':n+' B'}

/* ---------- profile ---------- */
var PRF={state:'idle',d:null,av:undefined};
function loadProfile(){
  if(PRF.state!=='idle')return;PRF.state='loading';
  uApi('admin_profile_get').then(function(d){PRF.d=d||{};PRF.state='ready';renderApp()},function(){PRF.state='error'});
}
function tabProfile(){
  loadProfile();
  var r=rankOf(),d=PRF.d||{},av=PRF.av!==undefined?PRF.av:d.avatar;
  return '<header class="ad-head"><div><h1>Profile</h1><p class="ad-muted">Your picture, bio and the name other admins see. This is separate from your website username.</p></div></header>'+
    '<div class="ad-card"><form id="pf-form" class="pf" novalidate>'+
    '<div class="pf-top">'+avatarHtml(av,d.username||(ME&&ME.name),'av-xl')+'<div><label class="btn btn-ghost btn-sm pf-pick">Choose picture<input type="file" id="pf-file" accept="image/png,image/jpeg,image/webp" hidden></label>'+
    (av?' <button class="btn btn-ghost btn-sm" type="button" data-act="pf-noav">Remove</button>':'')+'<p class="ad-muted pf-hint">A small square picture works best. It is made small before it is saved.</p></div></div>'+
    '<label class="f">Admin username<input type="text" id="pf-user" maxlength="24" autocomplete="off" autocapitalize="off" spellcheck="false" value="'+esc(d.username||'')+'" placeholder="For example: sam.admin"></label>'+
    '<label class="f">Short bio<textarea id="pf-bio" rows="3" maxlength="200" placeholder="A line about you (200 characters)">'+esc(d.bio||'')+'</textarea></label>'+
    '<p class="ad-msg err" id="pf-err" role="alert" hidden></p><div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid btn-sm" type="submit">Save profile</button></div></form></div>'+
    '<div class="ad-card" style="margin-top:14px"><h2>Your account</h2><div class="ow-rows">'+
    '<div class="cc-r"><span>Rank</span><b>'+vbOf(r)+' '+esc(RANKN[r])+'</b></div><div class="cc-r"><span>Last login</span><b>'+(ME&&ME.last_login?esc(dtFmt(ME.last_login)):'First login')+'</b></div></div></div>'+
    '<div class="ad-card" style="margin-top:14px"><h2>Page size and layout</h2><p class="ad-muted">Only on this computer.</p><div class="seg" role="tablist" aria-label="Size">'+[['s','Small'],['m','Medium'],['l','Large']].map(function(x){return '<button type="button" role="tab" data-act="pf-size" data-v="'+x[0]+'"'+(VW.z===x[0]?' aria-current="true"':'')+'>'+x[1]+'</button>'}).join('')+'</div>'+
    '<div class="ad-btns" style="justify-content:flex-start;margin-top:12px"><button class="btn btn-ghost btn-sm" type="button" data-act="tips-panel">Show the tips again</button>'+(can('content')?'<button class="btn btn-ghost btn-sm" type="button" data-act="tips-ide">Show the IDE guide again</button>':'')+'</div></div>';
}
function shrink(file,cb){
  var fr=new FileReader();
  fr.onload=function(){var im=new Image();im.onload=function(){
    var s=Math.min(im.width,im.height),c=document.createElement('canvas');c.width=c.height=160;
    c.getContext('2d').drawImage(im,(im.width-s)/2,(im.height-s)/2,s,s,0,0,160,160);
    cb(c.toDataURL('image/jpeg',.82))};im.onerror=function(){cb(null)};im.src=fr.result};
  fr.onerror=function(){cb(null)};fr.readAsDataURL(file);
}

/* ---------- bell ---------- */
var BELL={list:[],unread:0,t:0};
function bellBtn(){return '<button class="btn btn-ghost btn-sm bell" type="button" data-act="bell" title="Notifications" aria-label="Notifications"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg><i'+(BELL.unread?'':' hidden')+'>'+BELL.unread+'</i></button>'}
function pollBell(){
  clearInterval(BELL.t);
  var run=function(){if(!loggedIn()||(ME&&ME.review))return;uApi('admin_notes_list').then(function(l){BELL.list=l||[];BELL.unread=BELL.list.filter(function(n){return !n.read}).length;var b=document.querySelector('.bell i');if(b){b.textContent=BELL.unread;b.hidden=!BELL.unread}},function(){})};
  run();BELL.t=setInterval(run,45000);
}
var BI={recover:'<path d="M12 3l8 3v5c0 5-3.4 8.4-8 10-4.6-1.6-8-5-8-10V6z"/><path d="M12 8v4M12 15v.5"/>',request:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>',group:'<circle cx="9" cy="8" r="3"/><path d="M3 20c0-4 3-6 6-6s6 2 6 6"/><circle cx="17" cy="9" r="2.5"/>',def:'<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>'};
function bellPanel(btn){
  closePop();var old=document.getElementById('bell-pop');if(old){old.remove();return}
  var un=BELL.unread,p=document.createElement('div');p.id='bell-pop';p.className='bell-pop';
  var items=BELL.list.map(function(n){var k=BI[n.kind]?n.kind:'def';
    return '<li class="bp-i k-'+k+(n.read?'':' new')+'"><span class="bp-ic"><svg viewBox="0 0 24 24" aria-hidden="true">'+BI[k]+'</svg></span><div class="bp-t"><b>'+esc(n.title)+'</b>'+(n.body?'<span>'+esc(n.body)+'</span>':'')+'</div><div class="bp-m"><time>'+esc(uAgo(n.created_at))+'</time>'+(n.read?'':'<i></i>')+'</div></li>'}).join('');
  p.innerHTML='<div class="bp-h"><h4>Notifications</h4><span'+(un?'':' class="z"')+'>'+(un?un+' new':'All read')+'</span></div>'+
    (items?'<ul class="bp-l">'+items+'</ul>':'<div class="bp-e"><svg viewBox="0 0 24 24" aria-hidden="true">'+BI.def+'</svg>You are all caught up</div>');
  document.body.appendChild(p);
  var r=btn.getBoundingClientRect();p.style.top=(r.bottom+8)+'px';p.style.right=Math.max(8,innerWidth-r.right)+'px';
  if(BELL.unread)uApi('admin_notes_read').then(function(){BELL.unread=0;BELL.list.forEach(function(n){n.read=true});var b=document.querySelector('.bell i');if(b)b.hidden=true},function(){});
  setTimeout(function(){document.addEventListener('click',function off(e){if(!p.contains(e.target)){p.remove();document.removeEventListener('click',off)}})},0);
}



/* ---------------- ECO (customers' edit requests) ---------------- */
var EC={state:'idle',list:[],kind:'co',open:null,price:null,err:'',msg:''};
function ecoLoad(){EC.state='loading';Promise.all([uApi('admin_eco_list'),uApi('admin_eco_price_get').catch(function(){return null})]).then(function(r){EC.list=r[0]||[];EC.price=r[1];EC.state='ready';renderApp()},function(e){EC.state='error';EC.err=e.status===404?'Run supabase-v2-update6.sql in Supabase first.':(e.message||'Could not load ECO.');renderApp()})}
function ecoStepsLoad(id){uApi('admin_eco_steps',{p_id:id}).then(function(r){EC.steps=r||[];if(EC.open&&EC.open.id===id)renderApp()},function(){EC.steps=[]})}
function ecoStepsHtml(e){var have={};(EC.steps||[]).forEach(function(x){have[String(x.label).toLowerCase()]=1});var def=['Received','In processing','Almost done','Delivered'];return '<section><h4>ECO steps (the customer sees them on the track page)</h4><div class="ad-btns" style="justify-content:flex-start">'+def.map(function(l){return '<button type="button" class="btn '+(have[l.toLowerCase()]?'btn-solid':'btn-ghost')+' btn-sm" data-act="eco-step" data-id="'+e.id+'" data-l="'+l+'"'+(have[l.toLowerCase()]||e.status==='closed'?' disabled':'')+'>'+l+'</button>'}).join('')+'</div>'+((EC.steps||[]).length?'<ul class="dl-l">'+EC.steps.map(function(x){return '<li><span>'+esc(x.label)+'</span><small>'+esc(uAgo(x.at))+'</small></li>'}).join('')+'</ul>':'<p class="ad-muted">No step yet.</p>')+'</section>'}
function ecoWait(k){return (EC.list||[]).filter(function(e){return e.changed&&e.status==='open'&&(!k||e.kind===k)}).length}
function ecoRd(n){return n?'<i class="up-rd up-rd-r" title="'+n+' waiting"></i>':''}
function ecoSeg(){return '<div class="seg od-ty" role="group" aria-label="Order kind"><button type="button" data-act="o-ty" data-v="common">Common Orders</button><button type="button" data-act="o-ty" data-v="cco">Create Custom Order (CCO)</button><button type="button" data-act="o-ty" data-v="eco" aria-current="true">ECO'+ecoRd(ecoWait())+'</button></div>'}
function ecoState(e){return e.status==='closed'?'<em class="chip">Closed</em>':e.changed?'<em class="chip warn">'+(e.never_opened?'New':'Changed')+'</em>':'<em class="chip ok">Seen</em>'}
function ecoView(){
  if(EC.state==='idle'){ecoLoad()}
  var top='<div class="ad-card"><div class="od-top">'+ecoSeg()+'</div>';
  if(EC.state==='idle'||EC.state==='loading')return top+'<p class="ad-muted">Loading…</p></div>';
  if(EC.state==='error')return top+'<p class="ad-msg warn">'+esc(EC.err)+'</p></div>';
  if(EC.open)return ecoPage();
  var sub='<div class="seg an-seg" role="group" aria-label="Kind">'+[['co','CO (common orders)'],['cco','CCO']].map(function(x){return '<button type="button" data-act="eco-kind" data-v="'+x[0]+'"'+(EC.kind===x[0]?' aria-current="true"':'')+'>'+x[1]+ecoRd(ecoWait(x[0]))+'</button>'}).join('')+'</div>';
  var L=EC.list.filter(function(e){return e.kind===EC.kind}),nw=EC.list.filter(function(e){return e.changed&&e.kind===EC.kind}).length;
  var rows=L.map(function(e){return '<tr class="od-row" data-act="eco-open" data-id="'+e.id+'"><td><b>ECO '+e.seq+'</b><span>Order '+esc(e.order_key||('#'+e.order_id))+'</span></td><td><b>'+esc(e.name||'')+'</b><span>'+esc(e.email||'')+'</span></td><td>'+esc(e.title)+'<span>'+e.files+' file'+(e.files===1?'':'s')+'</span></td><td>'+ecoState(e)+'</td><td class="od-when">'+esc(uAgo(e.updated_at))+'</td></tr>'}).join('')||'<tr><td colspan="5" class="ad-muted">No ECO here yet.</td></tr>';
  return top+'<div class="od-bar2">'+sub+(nw?'<span class="chip warn">'+nw+' waiting</span>':'')+'</div><p class="ad-muted">A customer can send an edit request for 5 days after delivery. What he changes stays silent until you open the ECO.</p>'+
    '<div class="ad-row2" style="margin:.6rem 0"><label class="f" style="max-width:260px">Price of one extra ECO (EUR)<input type="number" id="eco-price" min="0" step="0.5" value="'+esc(EC.price==null?1:EC.price)+'"></label><button class="btn btn-ghost btn-sm" type="button" data-act="eco-price">Save price</button></div>'+
    '<div class="ad-tablewrap"><table class="ad-table u-table od-table"><thead><tr><th>ECO</th><th>Customer</th><th>Request</th><th>State</th><th>Last change</th></tr></thead><tbody>'+rows+'</tbody></table></div></div>';
}
function ecoPage(){
  var e=EC.open;
  var ch=e.changes&&e.changes.length&&!e.first_open?'<div class="ad-msg warn"><b>Changed since you last opened it:</b><ul>'+e.changes.map(function(c){return '<li>'+esc(c.what)+' · '+esc(uAgo(c.at))+'</li>'}).join('')+'</ul></div>':'';
  var files=(e.files||[]).map(function(f){return '<li><span>'+esc(f.name)+'</span><small>'+fsize(f.size)+'</small><button type="button" class="ad-link" data-act="eco-get" data-p="'+esc(f.path)+'">Download</button></li>'}).join('')||'<li><small>No files.</small></li>';
  return '<div class="opg"><div class="opg-h"><button class="btn btn-ghost btn-sm" type="button" data-act="eco-back">&larr; All ECO</button><div class="opg-t"><h2>ECO '+e.seq+' · '+esc(e.kind==='cco'?'CCO':'CO')+' order '+esc(e.order_key||e.order_id)+'</h2><p>'+esc(e.name||'')+' · '+esc(e.email||'')+' · '+esc(e.plan||'')+'</p></div>'+(e.status==='closed'?'<em class="chip">Closed</em>':'<em class="chip ok">Open</em>')+'</div>'+
    '<div class="op-b"><section>'+ch+'<h4>Request (ECO '+e.seq+' of '+e.total+' for this order)</h4><p style="font-weight:700">'+esc(e.title)+'</p><p style="white-space:pre-wrap">'+esc(e.details||'No details.')+'</p><p class="ad-muted">Sent '+esc(uAgo(e.created_at))+(e.updated_at!==e.created_at?' · last changed '+esc(uAgo(e.updated_at)):'')+'</p></section>'+
    '<section><h4>Files from the customer</h4><ul class="dl-l">'+files+'</ul><p class="ad-muted">They are deleted from Cloudflare when you close the ECO.</p><p class="dl-st" role="status">'+esc(EC.msg)+'</p></section></div>'+ecoStepsHtml(e)+
    '<footer class="op-f2"><button class="btn btn-ghost" type="button" data-act="eco-order" data-id="'+e.order_id+'">Open the order (send the changed files)</button>'+(e.status==='open'?'<button class="btn btn-solid" type="button" data-act="eco-close" data-id="'+e.id+'">Close this ECO</button>':'')+'<button class="btn btn-ghost" type="button" data-act="eco-grant" data-id="'+e.order_id+'">Give one extra ECO to this order</button></footer></div>';
}

/* ---------------- Analysis > Storage (Cloudflare files and Supabase space) ---------------- */
var SG={sub:'cf',state:'idle',items:[],limit:10*1073741824,err:'',open:{delivery:1,cco:1},partial:false,sb:null,sbState:'idle',msg:''};
function gb(n){n=+n||0;return n>=1073741824?(n/1073741824).toFixed(2)+' GB':n>=1048576?(n/1048576).toFixed(1)+' MB':Math.max(0,Math.round(n/1024))+' KB'}
function sgPost(body){return dlPostTo('sk-storage',body)}
var FIXED_TOK=false;
/* a profile photo saved inside the login makes it too big for the functions: move the photo to Storage and get a small login */
function fixBigLogin(){
  var C=window.SK_CFG||{},base=String(C.url||'').replace(/\/+$/,''),ss=null;
  try{ss=JSON.parse(localStorage.getItem('sk_sess')||'null')}catch(e){}
  if(!ss||!ss.access)return Promise.reject(new Error('no session'));
  function H(t,j){var h={apikey:C.anon,Authorization:'Bearer '+t};if(j)h['Content-Type']='application/json';return h}
  return fetch(base+'/auth/v1/user',{headers:H(ss.access)}).then(function(r){if(!r.ok)throw new Error('user '+r.status);return r.json()}).then(function(u){
    var av=(u.user_metadata||{}).custom_avatar||'';
    if(String(av).indexOf('data:')!==0)throw new Error('no photo in login');
    return fetch(av).then(function(r){return r.blob()}).then(function(b){
      return fetch(base+'/storage/v1/object/uploads/avatars/'+u.id+'.jpg',{method:'POST',headers:Object.assign(H(ss.access),{'Content-Type':'image/jpeg','x-upsert':'true'}),body:b}).then(function(r){
        return r.ok?(base+'/storage/v1/object/public/uploads/avatars/'+u.id+'.jpg?v='+Date.now()):''},function(){return ''})
    }).then(function(url){
      return fetch(base+'/auth/v1/user',{method:'PUT',headers:H(ss.access,1),body:JSON.stringify({data:{custom_avatar:url}})}).then(function(r){if(!r.ok)throw new Error('save '+r.status)})
    });
  }).then(function(){
    return fetch(base+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:H(C.anon,1),body:JSON.stringify({refresh_token:ss.refresh})}).then(function(r){if(!r.ok)throw new Error('refresh '+r.status);return r.json()})
  }).then(function(n){
    ss.access=n.access_token;ss.refresh=n.refresh_token||ss.refresh;ss.exp=Date.now()+(n.expires_in||3600)*1000;
    localStorage.setItem('sk_sess',JSON.stringify(ss));
  });
}
function dlPostTo(fn,body,again){var S=window.skUser,C=window.SK_CFG||{};return S.token().then(function(t){if(!t)throw new Error('Please log in again.');
  return fetch(String(C.url||'').replace(/\/+$/,'')+'/functions/v1/'+fn,{method:'POST',headers:{apikey:C.anon,Authorization:'Bearer '+t,'Content-Type':'application/json'},body:JSON.stringify(body)}).then(function(r){return r.json().catch(function(){return {}}).then(function(j){if(!r.ok){var er=new Error(j.error||('Error '+r.status));er.st=j.st;throw er}return j})},function(e){
    if(t.length>6000){
      if(!again&&!FIXED_TOK){FIXED_TOK=true;return fixBigLogin().then(function(){return dlPostTo(fn,body,true)},function(){throw new Error('Your login is too big for the server ('+Math.round(t.length/1000)+' KB), because a profile photo is saved inside it. Log out of the admin page and log in again; if it stays, tell the developer.')})}
      throw new Error('Your login is still too big ('+Math.round(t.length/1000)+' KB). Log out of the admin page and log in again.');
    }
    throw e})})}
function sgLoad(){
  SG.state='loading';
  sgPost({a:'list'}).then(function(r){SG.items=r.items||[];SG.limit=r.limit_bytes||SG.limit;SG.partial=!!r.partial;SG.state='ready';if(ui.tab==='analysis'&&AN.sec==='storage')renderApp()},
    function(e){SG.state='error';SG.err=/^Error 404$/.test(e.message||'')?'The sk-storage function is not deployed yet. Deploy it from the SERVER zip first.':'Could not read Cloudflare. Reason: '+(e.message||'unknown')+(/not allowed/i.test(e.message||'')?' (your account has no access to storage)':'');if(ui.tab==='analysis'&&AN.sec==='storage')renderApp()});
}
function sgLoadSb(){
  SG.sbState='loading';
  uApi('admin_storage_supabase').then(function(r){SG.sb=r;SG.sbState='ready';if(ui.tab==='analysis'&&AN.sec==='storage')renderApp()},function(e){SG.sbState='error';SG.err=e.status===404?'Run supabase-v2-update3.sql in Supabase first.':(e.message||'Could not read Supabase.');if(ui.tab==='analysis'&&AN.sec==='storage')renderApp()});
}
function sgBar(label,used,max){
  var p=max?Math.min(100,used/max*100):0,st=p<60?'safe':p<85?'watch':'over';
  return '<div class="ld"><div class="ld-h"><b>'+esc(label)+'</b><em class="ld-'+st+'">'+(p<0.1&&used>0?'<0.1':p.toFixed(1))+'% full</em></div><div class="ld-bar"><i class="ld-'+st+'" style="width:'+Math.max(1.5,p)+'%"></i></div><p class="ad-muted">'+gb(used)+' of '+gb(max)+'</p></div>';
}
function dnb(parts,mid,sub){
  var t=parts.reduce(function(s,p){return s+p.v},0),acc=0,st=[];
  if(!t)st=['var(--soft2) 0 100%'];else parts.forEach(function(p){var a=acc/t*100;acc+=p.v;st.push(p.c+' '+a.toFixed(2)+'% '+(acc/t*100).toFixed(2)+'%')});
  return '<div class="dn-w"><span class="rg dn" style="--sz:156px;--th:26px;background:conic-gradient('+st.join(',')+')"><b>'+mid+(sub?'<small>'+sub+'</small>':'')+'</b></span><ul class="dn-l">'+parts.map(function(p){return '<li><i style="background:'+p.c+'"></i><span>'+esc(p.l)+'</span><b>'+gb(p.v)+'</b><em>'+(t?Math.round(p.v/t*100):0)+'%</em></li>'}).join('')+'</ul></div>';
}
function sgKind(k){return (k.indexOf('cco/')===0||k.indexOf('eco/')===0)?'user':k.indexOf('delivery/Orders/')===0?'addon':'project'}
function sgName(k){var n=k.split('/').pop();return n.replace(/^[a-f0-9]{10}_/,'')}
function sgTree(){
  /* folders: every folder that exists as part of a file path. The main ones (delivery, cco) and the ones inside are fixed. */
  var F={};
  SG.items.forEach(function(it){var p=it.k.split('/');for(var i=1;i<p.length;i++){var f=p.slice(0,i).join('/');var o=F[f]||(F[f]={n:0,s:0});o.n++;o.s+=it.s}});
  var out='',folders=Object.keys(F).sort();
  function row(path,depth){
    var o=F[path],name=path.split('/').pop(),open=!!SG.open[path],isTop=depth===0;
    var kids=folders.filter(function(f){return f.indexOf(path+'/')===0&&f.split('/').length===depth+2});
    var files=SG.items.filter(function(it){var p=it.k.split('/');return p.slice(0,-1).join('/')===path}).sort(function(a,b){return String(b.t).localeCompare(String(a.t))});
    var h='<tr class="sg-f"><td style="padding-left:'+(12+depth*20)+'px"><button type="button" class="sg-t" data-act="sg-open" data-p="'+esc(path)+'" aria-expanded="'+open+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg><b>'+esc(name)+'</b>'+(isTop?' <em class="chip">fixed</em>':'')+'</button></td><td>'+gb(o.s)+'</td><td>'+num(o.n)+' file'+(o.n===1?'':'s')+'</td><td><label class="btn btn-ghost btn-sm">Add file<input type="file" hidden data-sg-file data-p="'+esc(path)+'"></label></td></tr>';
    if(open){kids.forEach(function(k){h+=row(k,depth+1)});
      files.forEach(function(it){h+='<tr><td style="padding-left:'+(34+depth*20)+'px">'+esc(sgName(it.k))+'</td><td>'+gb(it.s)+'</td><td class="od-when">'+esc(it.t?uAgo(it.t):'')+'<small> '+esc(it.t?new Date(it.t).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'')+'</small></td><td><button type="button" class="ad-link" data-act="sg-del" data-k="'+esc(it.k)+'">Delete</button></td></tr>'})}
    return h;
  }
  folders.filter(function(f){return f.indexOf('/')<0}).forEach(function(f){out+=row(f,0)});
  return out||'<tr><td colspan="4" class="ad-muted">Nothing is stored in Cloudflare yet.</td></tr>';
}
function sgCloudflare(){
  if(SG.state==='idle'){sgLoad();return '<div class="ad-card"><p class="ad-muted">Reading your Cloudflare storage…</p></div>'}
  if(SG.state==='loading')return '<div class="ad-card"><p class="ad-muted">Reading your Cloudflare storage…</p></div>';
  if(SG.state==='error')return '<div class="ad-card"><p class="ad-msg warn">'+esc(SG.err)+'</p><button class="btn btn-ghost btn-sm" type="button" data-act="sg-refresh">Try again</button></div>';
  var used=SG.items.reduce(function(s,i){return s+i.s},0),by={project:0,addon:0,user:0};SG.items.forEach(function(i){by[sgKind(i.k)]+=i.s});
  var admin=by.project+by.addon;
  return '<div class="ad-card"><h2>Cloudflare storage</h2><p class="ad-muted">Everything stored for your customers. The limit is taken as 10 GB (the free Cloudflare plan).'+(SG.partial?' Only the first 30,000 files are counted.':'')+'</p>'+sgBar('Total storage',used,SG.limit)+'</div>'+
    '<div class="ad-cols2"><div class="ad-card"><h3 class="an-sub">What fills it</h3>'+dnb([{l:'Projects (your uploads)',v:by.project,c:CL.acc},{l:'CCO add-on (your deliveries)',v:by.addon,c:CL.ok},{l:'CCO files from users',v:by.user,c:CL.warn}],gb(used),'used')+'</div>'+
    '<div class="ad-card"><h3 class="an-sub">Yours vs users</h3>'+dnb([{l:'Your uploads',v:admin,c:CL.acc},{l:'User uploads',v:by.user,c:CL.warn}],gb(used),'used')+'</div></div>'+
    '<div class="ad-card"><div class="od-top"><h2>Folders and files</h2><button class="btn btn-ghost btn-sm" type="button" data-act="sg-refresh">Refresh</button></div><p class="ad-muted">The main folders cannot be renamed, moved or deleted. You can add files and delete single files inside them.</p><p class="dl-st" role="status">'+esc(SG.msg)+'</p>'+
    '<div class="ad-tablewrap"><table class="ad-table sg-table"><thead><tr><th>Name</th><th>Size</th><th>Added</th><th></th></tr></thead><tbody>'+sgTree()+'</tbody></table></div></div>';
}
function sgSupabase(){
  if(SG.sbState==='idle'){sgLoadSb();return '<div class="ad-card"><p class="ad-muted">Reading your Supabase storage…</p></div>'}
  if(SG.sbState==='loading')return '<div class="ad-card"><p class="ad-muted">Reading your Supabase storage…</p></div>';
  if(SG.sbState==='error')return '<div class="ad-card"><p class="ad-msg warn">'+esc(SG.err)+'</p><button class="btn btn-ghost btn-sm" type="button" data-act="sg-refresh">Try again</button></div>';
  var d=SG.sb,tabs=d.tables||[],tt=tabs.reduce(function(s,t){return s+(+t.bytes||0)},0),cols=[CL.acc,CL.ok,CL.warn,CL.bad,CL.acc2],top=tabs.slice(0,5).map(function(t,i){return {l:t.name,v:+t.bytes||0,c:cols[i]}}),rest=(+d.db_bytes||0)-top.reduce(function(s,x){return s+x.v},0);
  if(rest>0)top.push({l:'Other and system',v:rest,c:CL.mut});
  return '<div class="ad-card"><h2>Supabase storage</h2><p class="ad-muted">Only your own data is here: orders, accounts, settings and small things like profile pictures. The limits are 500 MB for the database and 1 GB for files (the free plan).</p>'+sgBar('Database',+d.db_bytes,+d.db_limit)+sgBar('Files (profile pictures and similar)',+d.file_bytes,+d.file_limit)+'</div>'+
    '<div class="ad-cols2"><div class="ad-card"><h3 class="an-sub">What fills the database</h3>'+dnb(top,gb(d.db_bytes),'used')+'</div>'+
    '<div class="ad-card"><h3 class="an-sub">Database vs files</h3>'+dnb([{l:'Database',v:+d.db_bytes,c:CL.acc},{l:'Files',v:+d.file_bytes,c:CL.ok}],gb((+d.db_bytes)+(+d.file_bytes)),'used')+'</div></div>'+
    '<div class="ad-card"><div class="od-top"><h2>Biggest tables</h2><button class="btn btn-ghost btn-sm" type="button" data-act="sg-refresh">Refresh</button></div><div class="ad-tablewrap"><table class="ad-table"><thead><tr><th>Table</th><th>Rows</th><th>Size</th></tr></thead><tbody>'+tabs.map(function(t){return '<tr><td>'+esc(t.name)+'</td><td>'+num(t.rows)+'</td><td>'+gb(t.bytes)+'</td></tr>'}).join('')+'</tbody></table></div></div>'+
    '<div class="ad-card"><h2>Latest files</h2><div class="ad-tablewrap"><table class="ad-table"><thead><tr><th>File</th><th>Size</th><th>Added</th></tr></thead><tbody>'+((d.files||[]).map(function(f){return '<tr><td>'+esc(f.bucket+'/'+f.name)+'</td><td>'+gb(f.bytes)+'</td><td class="od-when">'+esc(uAgo(f.created_at))+'</td></tr>'}).join('')||'<tr><td colspan="3" class="ad-muted">No files.</td></tr>')+'</tbody></table></div></div>';
}
function sgB2Load(){
  SG.b2State='loading';
  dlPostTo('sk-reset',{a:'b2usage'}).then(function(r){SG.b2=r;SG.b2State='ready';sgPaint()},
    function(e){SG.b2State='error';SG.b2Err=/^Error 404$/.test(e.message||'')?'The sk-reset function is not deployed yet. Deploy it from the SERVER zip first.':'Could not read Backblaze. Reason: '+(e.message||'unknown');sgPaint()});
}
function sgPaint(){if(ui.tab!=='analysis'||AN.sec!=='storage')return;var bx=document.querySelector('.wc-body[data-sec="storage"]');if(bx)bx.innerHTML=anStorage();else renderApp()}
var B2M=[['cache-reset','Cache resets','Site cache backups','cr'],['management-reset','Management resets','Management backups','mr'],['factory-reset','Factory resets','Full backups','fr']];
function b2Tree(){
  var it=SG.b2.items||[],own=!!(ME&&ME.is_owner),by={};
  it.forEach(function(x){var p=x.k.split('/');if(p.length<2)return;var m=p[0],f=p[1];(by[m]=by[m]||{});(by[m][f]=by[m][f]||{n:0,s:0,t:'',files:[]});var o=by[m][f];o.n++;o.s+=x.s;if(x.t>o.t)o.t=x.t;o.files.push(x)});
  var ic='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',lock='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',out='';
  B2M.forEach(function(M){
    var F=by[M[0]]||{},names=Object.keys(F).sort(function(a,b){return F[b].t.localeCompare(F[a].t)}),tn=names.reduce(function(t,k){return t+F[k].s},0);
    out+='<tr class="sg-main"><td><span class="sg-fi">'+ic+'</span><b>'+esc(M[0])+'</b> <span class="sg-lock" title="Main folder: cannot be renamed, moved or deleted">'+lock+'constant</span></td><td>'+gb(tn)+'</td><td class="od-when">'+names.length+' backup'+(names.length===1?'':'s')+'</td><td></td></tr>';
    if(!names.length)out+='<tr><td colspan="4" class="ad-muted sg-in">Empty. A '+esc(M[1].toLowerCase())+' backup appears here after a reset.</td></tr>';
    names.forEach(function(n){
      var o=F[n],key=M[0]+'/'+n,op=SG.b2open&&SG.b2open[key];
      out+='<tr class="sg-bk"><td class="sg-in"><button class="ad-link sg-tg" type="button" data-act="sg-b2o" data-k="'+esc(key)+'" aria-expanded="'+(op?'true':'false')+'">'+(op?'▾':'▸')+'</button><span class="sg-fi">'+ic+'</span>'+esc(n)+'</td><td>'+gb(o.s)+' <span class="ad-muted">· '+o.n+' file'+(o.n===1?'':'s')+'</span></td><td class="od-when">'+esc(o.t?dtFmt(o.t):'')+'</td><td class="sg-ac">'+(own?'<label class="btn btn-ghost btn-sm">Add file<input type="file" data-b2up="'+esc(key)+'" hidden></label><button class="btn btn-ghost btn-sm" type="button" data-act="sg-b2fd" data-k="'+esc(key)+'">Delete folder</button>':'')+'</td></tr>';
      if(op)o.files.slice(0,150).forEach(function(f){out+='<tr class="sg-fl"><td class="sg-in2">'+esc(f.k.slice(key.length+1))+'</td><td>'+gb(f.s)+'</td><td></td><td class="sg-ac">'+(own?'<button class="btn btn-ghost btn-sm" type="button" data-act="sg-b2d" data-k="'+esc(f.k)+'">Delete</button>':'')+'</td></tr>'});
      if(op&&o.files.length>150)out+='<tr><td colspan="4" class="ad-muted sg-in2">…and '+(o.files.length-150)+' more files</td></tr>';
    });
  });
  return out;
}
function sgBackblaze(){
  if(!SG.b2State||SG.b2State==='idle'){sgB2Load();return '<div class="ad-card"><p class="ad-muted">Reading your Backblaze storage…</p></div>'}
  if(SG.b2State==='loading')return '<div class="ad-card"><p class="ad-muted">Reading your Backblaze storage…</p></div>';
  if(SG.b2State==='error')return '<div class="ad-card"><p class="ad-msg warn">'+esc(SG.b2Err)+'</p><button class="btn btn-ghost btn-sm" type="button" data-act="sg-b2">Try again</button></div>';
  var d=SG.b2,it=d.items||[],tot=B2M.map(function(M){return it.filter(function(x){return x.k.indexOf(M[0]+'/')===0}).reduce(function(t,x){return t+x.s},0)}),used=+d.bytes||0,other=Math.max(0,used-tot[0]-tot[1]-tot[2]);
  var sl=[{l:'Cache resets',v:tot[0],c:CL.acc},{l:'Management resets',v:tot[1],c:CL.ok},{l:'Factory resets',v:tot[2],c:CL.warn}];if(other>0)sl.push({l:'Other',v:other,c:CL.mut});
  var cnt=B2M.map(function(M,i){return {l:M[1],v:it.filter(function(x){return x.k.indexOf(M[0]+'/')===0}).length,c:[CL.acc,CL.ok,CL.warn][i]}});
  return '<div class="ad-card"><h2>Backblaze storage</h2><p class="ad-muted">Private. Only backups made by Reset and backup are kept here. The limit is taken as 10 GB (the free Backblaze plan).'+(d.partial?' Only the first 30,000 files are counted.':'')+'</p>'+sgBar('Total storage',used,+d.limit_bytes)+'</div>'+
    '<div class="ad-cols2"><div class="ad-card"><h3 class="an-sub">What fills it</h3>'+dnb(sl,gb(used),'used')+'</div><div class="ad-card"><h3 class="an-sub">Files by reset kind</h3>'+dnb(cnt,String(it.length),'files')+'</div></div>'+
    '<div class="ad-card"><div class="od-top"><h2>Folders and backups</h2><button class="btn btn-ghost btn-sm" type="button" data-act="sg-b2">Refresh</button></div><p class="ad-muted">The three main folders are constant. Each reset makes its own folder inside one of them and never replaces an older one. Name: kind, date, number of files, who did it (o = owner, aa / sa / va = rank and name).</p><p class="dl-st" role="status">'+esc(SG.b2msg||'')+'</p>'+
    '<div class="ad-tablewrap"><table class="ad-table sg-table"><thead><tr><th>Name</th><th>Size</th><th>Made</th><th></th></tr></thead><tbody>'+b2Tree()+'</tbody></table></div></div>';
}
function b2Act(a,t){
  var k=t.dataset.k;
  if(a==='sg-b2'){SG.b2State='idle';SG.b2msg='';sgPaint();return}
  if(a==='sg-b2o'){SG.b2open=SG.b2open||{};SG.b2open[k]=!SG.b2open[k];sgPaint();return}
  if(a==='sg-b2d'){ask('Delete this file from Backblaze for good?','Delete',true).then(function(ok){if(!ok)return;dlPostTo('sk-reset',{a:'b2del',key:k}).then(function(){SG.b2.items=SG.b2.items.filter(function(x){return x.k!==k});SG.b2.bytes=SG.b2.items.reduce(function(t,x){return t+x.s},0);SG.b2msg='Deleted.';sgPaint()},function(e){flash(e.message||'Could not delete.','err')})});return}
  if(a==='sg-b2fd'){ask('Delete the whole backup folder "'+k.split('/')[1]+'" from Backblaze for good? You can no longer restore it.','Delete folder',true).then(function(ok){if(!ok)return;SG.b2msg='Deleting…';sgPaint();
    (function loop(){dlPostTo('sk-reset',{a:'b2del',prefix:k}).then(function(r){if(r.left)return loop();SG.b2.items=SG.b2.items.filter(function(x){return x.k.indexOf(k+'/')!==0});SG.b2.bytes=SG.b2.items.reduce(function(t,x){return t+x.s},0);SG.b2msg='Folder deleted.';sgPaint()},function(e){SG.b2msg='';sgPaint();flash(e.message||'Could not delete.','err')})})()});return}
}
function b2Upload(inp){
  var f=inp.files&&inp.files[0],pre=inp.getAttribute('data-b2up');inp.value='';if(!f)return;
  var key=pre+'/'+f.name.replace(/[^\w.\- ]+/g,'_');SG.b2msg='Uploading '+f.name+'…';sgPaint();
  dlPostTo('sk-reset',{a:'b2put',key:key}).then(function(r){return dlPut(r.put_url,f,function(p){SG.b2msg='Uploading '+f.name+': '+p+'%';var el=document.querySelector('.dl-st');if(el)el.textContent=SG.b2msg}).then(function(){SG.b2.items.push({k:key,s:f.size,t:new Date().toISOString()});SG.b2.bytes=(+SG.b2.bytes||0)+f.size;SG.b2msg='Added '+f.name+'.';sgPaint()})}).catch(function(e){SG.b2msg='';sgPaint();flash((e&&e.message)||'Could not upload. Check the Backblaze CORS rule in the README.','err')});
}
function sgCf2Load(){
  SG.c2State='loading';
  dlPostTo('sk-reset',{a:'r2b_usage'}).then(function(r){SG.c2=r;SG.c2State='ready';sgPaint()},function(e){SG.c2State='error';SG.c2Err=/^Error 404$/.test(e.message||'')?'The sk-reset function is not deployed yet.':(e.message||'Could not read the second Cloudflare.');sgPaint()});
}
function sgCf2(){
  if(!SG.c2State||SG.c2State==='idle'){sgCf2Load();return '<div class="ad-card"><p class="ad-muted">Reading the second Cloudflare storage…</p></div>'}
  if(SG.c2State==='loading')return '<div class="ad-card"><p class="ad-muted">Reading the second Cloudflare storage…</p></div>';
  if(SG.c2State==='error')return '<div class="ad-card"><h2>Second Cloudflare storage</h2><p class="ad-msg warn">'+esc(SG.c2Err)+'</p><button class="btn btn-ghost btn-sm" type="button" data-act="sg-c2">Try again</button></div>';
  var d=SG.c2,it=d.items||[],top={};it.forEach(function(x){var k=x.k.split('/')[0]||'(root)';top[k]=(top[k]||0)+x.s});
  var cols=[CL.acc,CL.ok,CL.warn,CL.bad,CL.acc2],sl=Object.keys(top).sort(function(a,b){return top[b]-top[a]}).slice(0,5).map(function(k,i){return {l:k,v:top[k],c:cols[i]}});
  return '<div class="ad-card"><h2>Second Cloudflare storage</h2><p class="ad-muted">The limit is taken as 10 GB (the free Cloudflare plan).'+(d.partial?' Only the first 30,000 files are counted.':'')+'</p>'+sgBar('Total storage',+d.bytes,+d.limit_bytes)+'</div>'+
    '<div class="ad-card"><h3 class="an-sub">What fills it</h3>'+(sl.length?dnb(sl,gb(d.bytes),'used'):'<p class="ad-muted">Nothing is stored here yet.</p>')+'</div>'+
    '<div class="ad-card"><div class="od-top"><h2>Latest files</h2><button class="btn btn-ghost btn-sm" type="button" data-act="sg-c2">Refresh</button></div><div class="ad-tablewrap"><table class="ad-table"><thead><tr><th>File</th><th>Size</th><th>Added</th></tr></thead><tbody>'+
    (it.slice().sort(function(a,b){return String(b.t).localeCompare(String(a.t))}).slice(0,100).map(function(f){return '<tr><td>'+esc(f.k)+'</td><td>'+gb(f.s)+'</td><td class="od-when">'+esc(f.t?uAgo(f.t):'')+'</td></tr>'}).join('')||'<tr><td colspan="3" class="ad-muted">No files.</td></tr>')+'</tbody></table></div></div>';
}
function anStorage(){
  var tabs=[['cf','Cloudflare','g'],['cf2','Cloudflare','k'],['b2','Backblaze','k'],['sb','Supabase','']];
  var seg='<div class="seg an-seg" role="group" aria-label="Where">'+tabs.map(function(x){return '<button type="button" data-act="sg-sub" data-v="'+x[0]+'"'+(SG.sub===x[0]?' aria-current="true"':'')+'>'+(x[2]?'<span class="sg-dot '+x[2]+'" aria-hidden="true"></span>':'')+x[1]+'</button>'}).join('')+'</div>';
  return '<div class="an-bar"><h2>Storage</h2>'+seg+'</div>'+(SG.sub==='cf'?sgCloudflare():SG.sub==='cf2'?sgCf2():SG.sub==='b2'?sgBackblaze():sgSupabase());
}
document.addEventListener('change',function(e){
  var inp=e.target;if(!inp.matches||!inp.matches('input[data-sg-file]'))return;
  var f=inp.files&&inp.files[0],path=inp.dataset.p;inp.value='';if(!f)return;
  var parts=path.split('/'),top=parts[0],sub=parts.slice(1).join('/');
  SG.msg='Uploading '+f.name+'…';renderApp();
  sgPost({a:'put',top:top,folder:sub,name:f.name,size:f.size}).then(function(r){return dlPut(r.put_url,f,function(p){SG.msg='Uploading '+f.name+': '+p+'%';var el=document.querySelector('.dl-st');if(el)el.textContent=SG.msg}).then(function(){SG.msg='Added '+f.name+'.';SG.items.push({k:r.path,s:f.size,t:new Date().toISOString()});renderApp()})})
  .catch(function(er){SG.msg=(er&&er.message)||'Could not add the file.';renderApp()});
});

/* ---------- server load (inside Analysis) ---------- */
var LD={state:'idle',d:null};
function loadLoad(){if(LD.state!=='idle')return;LD.state='loading';uApi('admin_load_info').then(function(d){LD.d=d;LD.state='ready';renderApp()},function(){LD.state='error'})}
function meter(label,used,max,fmt){
  var p=Math.min(100,Math.round(used/max*100)),st=p<60?['safe','Safe']:p<85?['watch','Getting full']:['over','Overloaded'];
  return '<div class="ld"><div class="ld-h"><b>'+esc(label)+'</b><em class="ld-'+st[0]+'">'+st[1]+'</em></div><div class="ld-bar"><i class="ld-'+st[0]+'" style="width:'+Math.max(2,p)+'%"></i></div><p class="ad-muted">'+fmt(used)+' of '+fmt(max)+' ('+p+'%)</p></div>';
}
function loadCard(){
  if(!can('analysis'))return '';
  loadLoad();
  if(LD.state==='loading'||LD.state==='idle')return '<div class="ad-card" style="margin-top:14px"><h2>Server load</h2><p class="ad-muted">Checking how heavy your data is...</p></div>';
  if(LD.state!=='ready'||!LD.d)return '<div class="ad-card" style="margin-top:14px"><h2>Server load</h2><p class="ad-muted">The load check is not set up yet. Run the newest supabase-admin-access.sql.</p></div>';
  var d=LD.d;
  return '<div class="ad-card" style="margin-top:14px"><h2>Server load</h2><p class="ad-muted">Is your traffic data safe for Supabase, or getting too heavy? The database limit is taken as 500 MB (the free plan).</p>'+
    meter('Database size',d.db_bytes,d.limit_bytes,sizeOf)+meter('Open connections',d.conns,d.max_conns,function(n){return n})+
    '<h3 class="acc-h">Biggest tables</h3><div class="ad-tablewrap"><table class="ad-table"><thead><tr><th>Table</th><th>Rows</th><th>Size</th></tr></thead><tbody>'+(d.tables||[]).map(function(t){return '<tr><td>'+esc(t.name)+'</td><td>'+esc(t.rows)+'</td><td>'+esc(sizeOf(t.bytes))+'</td></tr>'}).join('')+'</tbody></table></div>'+
    '<div class="ad-btns" style="justify-content:flex-start;margin-top:8px"><button class="btn btn-ghost btn-sm" type="button" data-act="ld-refresh">Check again</button></div></div>';
}

/* ---------- requests: a vAdmin sends changes, an S Admin, A Admin or the owner decides ---------- */
var RQ={state:'idle',list:[],people:[],err:''};
function loadReq(){RQ.state='loading';Promise.all([uApi('admin_request_list'),uApi('admin_people')]).then(function(r){RQ.list=r[0]||[];RQ.people=r[1]||[];RQ.state='ready';renderApp()},function(e){RQ.state='error';RQ.err=fail(e);renderApp()})}
var ST_N={open:'Waiting',accepted:'Accepted',rejected:'Not accepted'};
function tabRequests(){
  var h='<header class="ad-head"><div><h1>Requests</h1><p class="ad-muted">'+(rankOf()==='vadmin'?'Your website changes are sent to an admin who decides. Nothing goes live from you directly.':'Website changes other admins sent to you, and the ones you sent.')+'</p></div></header>';
  if(RQ.state==='idle'){loadReq();return stateCard(h,'loading')}
  if(RQ.state!=='ready')return stateCard(h,RQ.state,RQ.err,'The requests','rq-refresh');
  var inc=RQ.list.filter(function(x){return x.incoming}),out=RQ.list.filter(function(x){return !x.incoming});
  var row=function(x){return '<li class="rq"><div><b>'+esc(x.incoming?x.from_name:x.to_name||'Admin')+'</b><span>'+esc(x.note||'No message')+'</span><time>'+esc(tm(x.created_at))+'</time></div><em class="chip '+(x.status==='open'?'warn':x.status==='accepted'?'ok':'dark')+'">'+ST_N[x.status]+'</em>'+
    (x.incoming&&x.status==='open'?'<div class="rq-b"><button class="btn btn-solid btn-sm" type="button" data-act="rq-load" data-id="'+x.id+'">Load into my changes</button><button class="btn btn-ghost btn-sm" type="button" data-act="rq-no" data-id="'+x.id+'">Do not accept</button></div>':'')+'</li>'};
  return h+(rankOf()==='vadmin'?'':'<div class="ad-card"><h2>Sent to you</h2>'+(inc.length?'<ul class="rq-list">'+inc.map(row).join('')+'</ul>':'<p class="ad-muted">Nothing waiting.</p>')+'</div>')+
    '<div class="ad-card" style="margin-top:14px"><h2>You sent</h2>'+(out.length?'<ul class="rq-list">'+out.map(row).join('')+'</ul>':'<p class="ad-muted">Nothing sent yet. Press "Send for approval" at the top when your changes are ready.</p>')+'</div>';
}
function sendReqDialog(){
  uApi('admin_people').then(function(pp){
    var to=pp.filter(function(p){return !p.me&&(p.rank==='sadmin'||p.rank==='aadmin'||p.rank==='owner')});
    if(!to.length){flash('There is no S Admin, A Admin or owner to send to.','err');renderApp();return}
    var b=document.createElement('div');b.className='md-back';
    b.innerHTML='<div class="md-box" role="dialog" aria-modal="true" aria-label="Send for approval"><h3 style="margin:0 0 8px">Send for approval</h3><p>Your saved changes are sent to the admin you choose. They decide if it goes live.</p>'+
      '<label class="f">Send to<select id="rq-to">'+to.map(function(p){return '<option value="'+esc(p.id)+'">'+esc(p.name)+' ('+esc(RANKN[p.rank])+')</option>'}).join('')+'</select></label>'+
      '<label class="f">A short message<input type="text" id="rq-note" maxlength="300" placeholder="What did you change?"></label><p class="ad-msg err" id="rq-err" hidden></p>'+
      '<div class="md-row"><button type="button" class="btn btn-ghost btn-sm" data-r="0">Cancel</button><button type="button" class="btn btn-solid btn-sm" data-r="1">Send</button></div></div>';
    b.addEventListener('click',function(e){var r=e.target.dataset&&e.target.dataset.r;
      if(r==='0'||e.target===b){b.remove();return}
      if(r==='1'){var er=$('#rq-err',b);er.hidden=true;
        uApi('admin_request_send',{p_to:$('#rq-to',b).value,p_note:$('#rq-note',b).value,p_payload:{lists:draft.lists||{},settings:draft.settings||{}}}).then(function(){b.remove();RQ.state='idle';flash('Sent. You will see the answer in your notifications.');goTab('requests')},function(x){er.textContent=fail(x);er.hidden=false})}});
    document.body.appendChild(b);enhance(b);
  },function(e){flash(fail(e),'err');renderApp()});
}

/* ---------- team: an A Admin promotes a vAdmin to S Admin or removes a vAdmin ---------- */
var TM={state:'idle',list:[],err:''};
function loadTeam(){TM.state='loading';uApi('admin_people').then(function(l){TM.list=l||[];TM.state='ready';renderApp()},function(e){TM.state='error';TM.err=fail(e);renderApp()})}
function tabTeam(){
  var h='<header class="ad-head"><div><h1>Team</h1><p class="ad-muted">You can promote a vAdmin to S Admin or remove a vAdmin. Other ranks are changed by the owner.</p></div></header>';
  if(TM.state==='idle'){loadTeam();return stateCard(h,'loading')}
  if(TM.state!=='ready')return stateCard(h,TM.state,TM.err,'The team','tm-refresh');
  return h+'<div class="ad-card"><ul class="tm-list">'+TM.list.map(function(p){
    return '<li>'+avatarHtml(p.avatar,p.name)+'<div class="tm-n"><b>'+esc(p.name)+' '+vbOf(p.rank)+'</b>'+rankChip(p.rank)+(p.bio?'<span>'+esc(p.bio)+'</span>':'')+'</div>'+
      (p.rank==='vadmin'&&!p.me?'<div class="tm-b"><button class="btn btn-solid btn-sm" type="button" data-act="tm-up" data-id="'+esc(p.id)+'">Make S Admin</button><button class="btn btn-ghost btn-sm" type="button" data-act="tm-kick" data-id="'+esc(p.id)+'">Remove</button></div>':'')+'</li>'}).join('')+'</ul></div>';
}

/* ---------- live control: changes that reach the website within about a minute, with no file upload ---------- */
var LV={state:'idle',d:{},err:'',sub:'show',csub:'css',cpage:'*',jpage:'*',draft:{},msg:''};
var LV_PAGES=[['*','All pages'],['index','Home'],['about','About'],['portfolio','Portfolio'],['video','Video editing'],['graphics','Graphics design'],['code','Coding lab'],['ads','Ads and promotion'],['apps','Apps'],['checkout','Buy now (checkout)'],['points','Points'],['account','Account'],['login','Login']];
var LV_PARTS=[
  ['*','Login button','#login-btn'],['*','Top menu links','.top nav'],['*','Footer','footer'],['*','Falling snow effect','#snow'],
  ['index','Top part (hero)','.hero'],['index','Hero animation card','.hero .t-shape'],['index','Line under the animation card','.hero .t-pill'],
  
  ['index','Write a comment button','#fbx-comment'],
  ['checkout','Place order button','#co-go'],['checkout','Order summary box','#co-sum'],['checkout','Payment methods','#co-methods']
];
var LV_COL=[['#ff4fa3','Pink'],['#9b5cff','Purple'],['#ffe62e','Yellow'],['#ff4b4b','Red'],['#2fe08a','Green'],['#1fb6ff','Neon blue']];
var LV_BLOBS=[{c:'#ff4fa3',x:34,y:170,s:420,b:30},{c:'#9b5cff',x:62,y:150,s:460,b:28},{c:'#1fb6ff',x:48,y:330,s:400,b:30},{c:'#2fe08a',x:72,y:380,s:380,b:26},{c:'#ffe62e',x:27,y:400,s:360,b:38},{c:'#ff4b4b',x:56,y:520,s:380,b:20}];
function lvLoad(){LV.state='loading';uApi('site_live_get').then(function(d){LV.d=d||{};LV.state='ready';renderApp()},function(e){LV.state='error';LV.err=fail(e,'Could not load. Run supabase-admin-access.sql again in the Supabase SQL Editor.');renderApp()})}
function lvSave(key,val,note){
  var old=LV.d[key];LV.d[key]=val;
  return uApi('admin_live_set',{p_key:key,p_value:val}).then(function(){var t=note||'Saved. Visitors get it within about a minute, when they open or reload a page.';if(document.getElementById('lv-note'))lvNote(t);else flash(t)},function(e){LV.d[key]=old;var t=fail(e,'Could not save. Nothing was changed.');if(document.getElementById('lv-note'))lvNote(t,true);else flash(t,'err')});
}
function lvNote(t,bad){var n=document.getElementById('lv-note');if(!n)return;n.textContent=t;n.className='ad-msg '+(bad?'err':'ok');n.hidden=false;clearTimeout(lvNote.t);lvNote.t=setTimeout(function(){n.hidden=true},bad?6000:3500)}
function lvHidden(page,sel){return (LV.d.hide||[]).some(function(h){return h.sel===sel&&(h.page||'*')===page&&!h.show})}
function lvPageName(p){for(var i=0;i<LV_PAGES.length;i++)if(LV_PAGES[i][0]===p)return LV_PAGES[i][1];return p}
function lvBlobs(){var b=LV.d.blobs;return (b&&b.list&&b.list.length)?b.list:LV_BLOBS.map(function(x){return Object.assign({},x)})}
function lvGrad(list){return list.map(function(x){var n=parseInt((x.c||'#9b5cff').slice(1),16),s=+x.s||380;return 'radial-gradient('+s+'px '+Math.round(s*.86)+'px at '+x.x+'% '+x.y+'px,rgba('+(n>>16)+','+((n>>8)&255)+','+(n&255)+','+((+x.b||0)/100)+'),transparent 70%)'}).join(',')}
var LV_ICON={fees:'<path d="M12 3v18M16.5 7.5c-.8-1.4-2.4-2-4.5-2-2.6 0-4 1.1-4 2.8 0 4 9 1.700 9 6 0 1.800-1.600 3-4.500 3-2.300 0-4-.8-4.800-2.400"/>',cco:'<path d="M4 7h16M4 12h10M4 17h7"/><circle cx="18" cy="16" r="3"/>',show:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',texts:'<path d="M5 6h14M12 6v13M8 19h8"/>',lists:'<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/>',editor:'<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>',colours:'<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.5-2s0-2 1.5-2h2a3.5 3.5 0 0 0 3.5-3.5C20.5 7 16.5 3 12 3z"/><circle cx="8" cy="11" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="16" cy="11" r="1"/>',code:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 10l-2 2 2 2M15 10l2 2-2 2"/>',intro:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.5v5l4.5-2.5z"/>',ntf:'<path d="M4 5h16v11H9l-5 4z"/>',publish:'<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',shutdown:'<path d="M12 3v9M6.5 6.5a8 8 0 1 0 11 0"/>'};
/* every website setting lives here, in groups, so nothing is edited in two places */
function lvGroups(){
  var own=ME&&ME.is_owner,P=(ME&&ME.perms)||[],has=function(x){return own||P.indexOf(x)>-1};
  return [['Pages and text',[['show','Show or hide',has('pages')],['texts','Texts and numbers',has('pages')],['lists','Lists overview',has('content')],['social','Social links',has('content')],['bars','Home bars',has('content')],['temp','Temp access',has('content')]]],
    ['Look and feel',[['colours','Background colours',has('content')],['intro','Intro video',has('content')],['ntf','Message panel design',has('content')]]],
    ['Go live',[['publish','Publish',has('content')||has('pages')],['shutdown','Shutdown',!!own]]]].map(function(g){return [g[0],g[1].filter(function(x){return x[2]})]}).filter(function(g){return g[1].length});
}
var FEE={list:undefined,draft:false};
function feeLoad(){FEE.list=null;uApi('admin_fees_get').then(function(r){FEE.list=r||[];renderApp()},function(e){FEE.list=[];FEE.err=e.status===404?'Run the update 36 fees SQL first.':(e.message||'Failed');renderApp()})}
function feeCard(r){
  var id=r.id==null?'new':r.id;
  return '<div class="ad-card fee-card"><div class="na-grid"><label class="f">Big heading<input id="fe-b-'+id+'" maxlength="60" value="'+esc(r.big||'')+'" placeholder="Service fee"></label><label class="f">Small text (fill at least one of the two)<input id="fe-s-'+id+'" maxlength="160" value="'+esc(r.small||'')+'" placeholder="What this charge is for"></label>'+
    '<label class="f">Amount<input id="fe-a-'+id+'" type="number" min="0" step="any" value="'+(r.amount==null?'':r.amount)+'"></label><label class="f">Type<select id="fe-t-'+id+'"><option value="0"'+(r.pct?'':' selected')+'>PKR (fixed)</option><option value="1"'+(r.pct?' selected':'')+'>Percent of the price</option></select></label>'+
    '<label class="f">Applies to<select id="fe-k-'+id+'"><option value="both"'+(r.kind==='both'||!r.kind?' selected':'')+'>Common orders and CCO</option><option value="common"'+(r.kind==='common'?' selected':'')+'>Common orders (CO)</option><option value="cco"'+(r.kind==='cco'?' selected':'')+'>CCO only</option></select></label>'+
    '<div class="f fe-pw"><span>Price shown in</span><span class="fe-seg" id="fe-p-'+id+'" data-v="'+(r.price_in||'big')+'">'+[['big','Big'],['small','Small'],['both','Both']].map(function(o){return '<button type="button" data-act="fee-pi" data-id="'+id+'" data-v="'+o[0]+'"'+((r.price_in||'big')===o[0]?' aria-current="true"':'')+'>'+o[1]+'</button>'}).join('')+'</span></div><label class="f">Details on hover (optional, shows an i icon)<input id="fe-i-'+id+'" maxlength="400" value="'+esc(r.info||'')+'" placeholder="Explain this charge"></label>'+
    '<label class="na-chk"><input type="checkbox" id="fe-o-'+id+'"'+(r.enabled===false?'':' checked')+'> Switched on</label></div>'+
    '<div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid btn-sm" type="button" data-act="fee-save" data-id="'+id+'">Save</button><button class="btn btn-ghost btn-sm u-danger" type="button" data-act="fee-del" data-id="'+id+'">Remove</button></div></div>';
}
FEE.pk='common';FEE.pp=5000;
function feeRows(){
  /* what the customer would see: saved rows, with whatever is typed in the boxes right now */
  var out=[],L=(FEE.list||[]).slice();if(FEE.draft)L.push({id:null,kind:'both',enabled:true});
  L.forEach(function(r){var id=r.id==null?'new':r.id,g=function(p){return document.getElementById('fe-'+p+'-'+id)};
    var big=g('b')?g('b').value:r.big,sm=g('s')?g('s').value:r.small,am=g('a')?Number(g('a').value):Number(r.amount),pc=g('t')?g('t').value==='1':!!r.pct,kd=g('k')?g('k').value:r.kind,on=g('o')?g('o').checked:r.enabled!==false;
    if(on&&(kd==='both'||kd===(FEE.pk==='cco'?'cco':'common'))&&(big||sm))out.push({big:big,small:sm,amount:am||0,pct:pc,price_in:g('p')?g('p').dataset.v:(r.price_in||'big'),info:g('i')?g('i').value:(r.info||'')})});
  return out;
}
function feePreview(){
  var base=Math.max(0,Math.round(+FEE.pp||0)),rows=feeRows(),tot=base,money=function(n){return 'PKR '+Math.round(n).toLocaleString('en-US')};
  var lines=rows.map(function(f){var a=f.pct?Math.round(base*f.amount/100):Math.round(f.amount);tot+=a;var pr=(f.pct?esc(f.amount)+'% · ':'')+money(a),pi=f.price_in||'big',hb=!!String(f.big||'').trim(),hs=!!String(f.small||'').trim(),onB=hb&&(pi==='big'||pi==='both'||!hs),onS=hs&&(pi==='small'||pi==='both'||!hb),ic=f.info?'<i class="co-i" tabindex="0" data-tip="'+esc(f.info)+'">i</i>':'';return (hb?'<div class="fp-l"><span>'+esc(f.big)+ic+'</span><b>'+(onB?pr:'')+'</b></div>':'')+(hs?'<div class="fp-l fp-sm"><span>'+esc(f.small)+(hb?'':ic)+'</span><b>'+(onS?pr:'')+'</b></div>':'')}).join('');
  return '<div class="fp-box"><h4>Order summary</h4><div class="fp-l"><span><b>'+(FEE.pk==='cco'?'CCO':'Sample order')+'</b></span><b>'+money(base)+'</b></div>'+lines+'<div class="fp-l fp-t"><span><b>Total</b></span><b>'+money(tot)+'</b></div></div>';
}
function feeRefresh(){var e=document.getElementById('fe-pv');if(e)e.innerHTML=feePreview()}
function tabFees(){
  var h='<header class="ad-head"><div><h1>Charges / Fees</h1><p class="ad-muted">Extra charges added to every <b>new</b> order. The customer sees each one in the checkout summary with its big heading and small text. The server adds them itself, so the browser cannot remove them. Old orders do not change. Always test with one small order after a change.</p></div></header>';
  if(FEE.list===undefined)feeLoad();
  var L=FEE.list,left=(FEE.err?'<p class="ad-msg warn">'+esc(FEE.err)+'</p>':'')+(L===undefined||L===null?'<div class="ad-card"><p class="ad-muted">Loading…</p></div>':(L.map(feeCard).join('')+(FEE.draft?feeCard({id:null,kind:'both',enabled:true}):'')+'<div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid btn-sm" type="button" data-act="fee-add">+ Add a charge</button><button class="btn btn-ghost btn-sm" type="button" data-act="fee-reload">Refresh</button></div>'));
  var right='<div class="fe-side ad-card"><h3>Live preview</h3><p class="ad-muted">This is how the checkout summary looks while you type.</p><div class="fe-ctl"><label class="f">Order kind<select id="fe-pk"><option value="common"'+(FEE.pk==='common'?' selected':'')+'>Common order (CO)</option><option value="cco"'+(FEE.pk==='cco'?' selected':'')+'>CCO</option></select></label><label class="f">Sample price (PKR)<input id="fe-pp" type="number" min="0" value="'+FEE.pp+'"></label></div><div id="fe-pv">'+feePreview()+'</div></div>';
  return h+'<div class="fe-grid"><div class="fe-left">'+left+'</div>'+right+'</div>';
}
document.addEventListener('input',function(e){var i=e.target&&e.target.id;if(i&&(i.indexOf('fe-')===0)){if(i==='fe-pp')FEE.pp=+e.target.value||0;feeRefresh()}});
document.addEventListener('change',function(e){var i=e.target&&e.target.id;if(i&&i.indexOf('fe-')===0){if(i==='fe-pk')FEE.pk=e.target.value;feeRefresh()}});
var LV_NEEDS={temp:1,show:1,colours:1,editor:1,social:1,bars:1,intro:1,ntf:1,shutdown:1};
function tabLive(){
  var h='<header class="ad-head"><div><h1>Website control</h1><p class="ad-muted">Every setting for the website is here. Some changes are live in about a minute. Others are saved as a draft until you publish.</p></div></header>';
  var m={parts:'show',css:'show',js:'show',html:'show',code:'show',editor:'show'};if(m[LV.sub]){if(LV.sub==='js')IDE.cur='x:js';if(LV.sub==='html')IDE.cur='x:html';if(LV.sub==='css')IDE.cur='x:css';LV.sub=m[LV.sub]}
  var G=lvGroups(),ok=G.some(function(g){return g[1].some(function(x){return x[0]===LV.sub})});if(!ok)LV.sub=G.length?G[0][1][0][0]:'show';
  var nav='<nav class="wc-nav" aria-label="Website control">'+G.map(function(g){return '<div class="wc-g"><span class="wc-t">'+g[0]+'</span><div class="wc-b">'+g[1].map(function(x,i){return '<button type="button" class="wc-i" data-act="lv-sub" data-v="'+x[0]+'"'+(LV.sub===x[0]?' aria-current="true"':'')+'><svg viewBox="0 0 24 24" aria-hidden="true">'+LV_ICON[x[0]]+'</svg><span>'+x[1]+'</span>'+(x[0]==='publish'&&dirty()?'<em>•</em>':'')+'</button>'}).join('')+'</div></div>'}).join('')+'</nav>';
  var note='<p class="ad-msg ok" id="lv-note" role="status" hidden></p>',body;
  if(LV_NEEDS[LV.sub]&&LV.state!=='ready'){
    if(LV.state==='idle'){lvLoad();body=stateCard('','loading')}else body=stateCard('',LV.state,LV.err,'Website control','lv-refresh');
  }else body=({show:lvShow,texts:tabSettings,editor:lvEditor,lists:lvLists,social:lvSocial,bars:lvBars,temp:lvTemp,colours:lvColours,intro:lvIntro,ntf:lvNtf,publish:tabPublish,shutdown:lvShutdown})[LV.sub]();
  return h+nav+note+'<div class="wc-body" data-sub="'+LV.sub+'">'+body+'</div>';
}
function lvShow(){return tabPages()+lvParts()}
var LV_SOC=[['facebook','Facebook','https://facebook.com/yourpage'],['instagram','Instagram','https://instagram.com/yourname'],['x','X (Twitter)','https://x.com/yourname'],['linkedin','LinkedIn','https://linkedin.com/in/yourname'],['youtube','YouTube','https://youtube.com/@yourchannel'],['tiktok','TikTok','https://tiktok.com/@yourname'],['whatsapp','WhatsApp','https://wa.me/923001234567'],['telegram','Telegram','https://t.me/yourname'],['github','GitHub','https://github.com/yourname']];

/* ---------------- Temp access: edit some sections of the skill pages and Home directly ---------------- */
var TP={pg:'home',d:{}};
var TP_PAGES=[['home','Home'],['video','Video page'],['graphics','Graphics page'],['code','Code page']];
var TP_DEF={
  home:{faq:['Users Common Questions','','home:posts','faq','Questions and answers']},
  video:{tools:['The tools I edit with','The editors I use every week, and how comfortable I am in each.','video:tools-grid','tools','Tools'],svc:['What I can edit for you','Every project starts with your raw footage and a short brief, and ends with a video that is ready to post.','video:svc-grid','svc','Services'],steps:['How a video project runs','','video:steps','steps','Process steps']},
  graphics:{tools:['The tools I design with','The programs I use every week, and how comfortable I am in each.','graphics:tools-grid','tools','Tools'],svc:['What I can design for you','Every project starts with a short brief and ends with files you can use straight away.','graphics:svc-grid','svc','Services'],steps:['How a design project runs','','graphics:steps','steps','Process steps']},
  code:{tools:['What I build with','The areas I work in every week, and how comfortable I am in each.','code:tools-grid','tools','Tools'],svc:['What I can code for you','Every project starts with a short brief and ends with a website or app you can open straight away.','code:svc-grid','svc','Services'],steps:['How a coding project runs','','code:steps','steps','Process steps']}
};
var TP_F={faq:[['title','Question','text'],['text','Answer','area']],tools:[['name','Name','text'],['level','Level (Daily, Often...)','text'],['v','Level 0 to 100','num'],['text','What it is used for','area']],svc:[['title','Name','text'],['text','Description','area']],steps:[['title','Title','text'],['text','Description','area']]};
function tpSec(pg,id){
  var k=pg+'/'+id;if(TP.d[k])return TP.d[k];
  var saved=(((LV.d.temp||{}).pages||{})[pg]||{}).sections,sv=saved&&saved[id],df=TP_DEF[pg][id],ids=Object.keys(TP_DEF[pg]);
  var items=sv&&Array.isArray(sv.items)?sv.items:JSON.parse(JSON.stringify((D[df[2]]||[]))).map(function(x){return x});
  return TP.d[k]={on:sv?sv.on!==false:true,pos:sv&&sv.pos?+sv.pos:ids.indexOf(id)+1,h:sv&&typeof sv.h==='string'&&sv.h?sv.h:df[0],p:sv&&typeof sv.p==='string'?sv.p:df[1],items:items,saved:!!sv};
}
function tpRead(){
  var pg=TP.pg;[].forEach.call(document.querySelectorAll('.tp-sec'),function(box){
    var id=box.dataset.sec,st=tpSec(pg,id);
    st.on=box.querySelector('[data-tps="on"]').checked;st.pos=+box.querySelector('[data-tps="pos"]').value||1;st.h=box.querySelector('[data-tps="h"]').value;st.p=box.querySelector('[data-tps="p"]').value;
    st.items=[].map.call(box.querySelectorAll('.tp-it'),function(row,ix){var o=Object.assign({},st.items[ix]||{});[].forEach.call(row.querySelectorAll('[data-tpf]'),function(inp){var f=inp.dataset.tpf;o[f]=inp.type==='number'?(+inp.value||0):inp.value});return o});
  });
}
function lvTemp(){
  var pg=TP.pg,ids=Object.keys(TP_DEF[pg]),n=ids.length;
  return '<div class="ad-card"><h2>Temp access</h2><p class="ad-muted">Direct control of these sections while the site is being finished. Pick a page, then change a section\'s heading, small text, position, show or hide, and add, remove or move its cards. Press <b>Save and publish this page</b> when you are done; visitors see it within about a minute. "Use built-in again" puts a section back to how the website was made.</p>'+
   '<div class="up-pgs">'+TP_PAGES.map(function(p){return '<button type="button" class="btn btn-ghost btn-sm'+(p[0]===pg?' on':'')+'" data-act="lv-tp-pg" data-v="'+p[0]+'">'+p[1]+'</button>'}).join('')+'</div></div>'+
   ids.map(function(id){
    var st=tpSec(pg,id),df=TP_DEF[pg][id],kind=df[3],F=TP_F[kind];
    return '<div class="ad-card tp-sec" data-sec="'+id+'"><div class="tp-hd"><h3>'+df[4]+'</h3><label class="up-ck"><input type="checkbox" data-tps="on"'+(st.on?' checked':'')+'> Show this section</label><label>Position<select data-tps="pos">'+ids.map(function(_,i){return '<option value="'+(i+1)+'"'+(st.pos===i+1?' selected':'')+'>'+(i+1)+'</option>'}).join('')+'</select></label></div>'+
     '<div class="up-g2"><label>Heading<input type="text" data-tps="h" maxlength="120" value="'+esc(st.h)+'"></label><label>Small text under the heading (empty = none)<input type="text" data-tps="p" maxlength="240" value="'+esc(st.p)+'"></label></div>'+
     '<div class="tp-its">'+st.items.map(function(it,ix){
       return '<div class="tp-it"><span class="tp-n">'+(ix+1)+'</span><div class="tp-fs">'+F.map(function(f){return f[2]==='area'?'<label>'+f[1]+'<textarea data-tpf="'+f[0]+'" rows="2" maxlength="400">'+esc(it[f[0]])+'</textarea></label>':'<label>'+f[1]+'<input type="'+(f[2]==='num'?'number':'text')+'" data-tpf="'+f[0]+'"'+(f[2]==='num'?' min="0" max="100"':' maxlength="120"')+' value="'+esc(it[f[0]]==null?'':it[f[0]])+'"></label>'}).join('')+'</div>'+
        '<div class="tp-bt"><button type="button" class="btn btn-ghost btn-sm" data-act="lv-tp-mv" data-s="'+id+'" data-i="'+ix+'" data-d="-1" aria-label="Move up"'+(ix?'':' disabled')+'>↑</button><button type="button" class="btn btn-ghost btn-sm" data-act="lv-tp-mv" data-s="'+id+'" data-i="'+ix+'" data-d="1" aria-label="Move down"'+(ix<st.items.length-1?'':' disabled')+'>↓</button><button type="button" class="btn btn-ghost btn-sm" data-act="lv-tp-rm" data-s="'+id+'" data-i="'+ix+'">Remove</button></div></div>'}).join('')+'</div>'+
     '<div class="ad-btns" style="justify-content:flex-start"><button type="button" class="btn btn-ghost btn-sm" data-act="lv-tp-add" data-s="'+id+'">+ Add a card</button>'+(st.saved?'<button type="button" class="btn btn-ghost btn-sm" data-act="lv-tp-reset" data-s="'+id+'">Use built-in again</button>':'')+'</div></div>'}).join('')+
   '<div class="ad-btns" style="justify-content:flex-start"><button type="button" class="btn btn-solid" data-act="lv-tp-save">Save and publish this page</button></div>';
}
function tpAct(a,t){
  var pg=TP.pg;
  if(a==='lv-tp-pg'){tpRead();TP.pg=t.dataset.v;renderApp();return true}
  if(a==='lv-tp-mv'){tpRead();var st=tpSec(pg,t.dataset.s),i=+t.dataset.i,j=i+ +t.dataset.d;if(j>=0&&j<st.items.length){var x=st.items[i];st.items[i]=st.items[j];st.items[j]=x}renderApp();return true}
  if(a==='lv-tp-rm'){tpRead();tpSec(pg,t.dataset.s).items.splice(+t.dataset.i,1);renderApp();return true}
  if(a==='lv-tp-add'){tpRead();var k=TP_DEF[pg][t.dataset.s][3],o={};TP_F[k].forEach(function(f){o[f[0]]=f[2]==='num'?50:''});if(k==='svc')o.icon=((D._icons||{})[pg]||['page'])[0];tpSec(pg,t.dataset.s).items.push(o);renderApp();return true}
  if(a==='lv-tp-reset'){tpRead();delete TP.d[pg+'/'+t.dataset.s];var cur=LV.d.temp||{pages:{}},c=cur.pages&&cur.pages[pg];if(c&&c.sections){delete c.sections[t.dataset.s];lvSave('temp',cur,'Back to the built-in section.')}renderApp();return true}
  if(a==='lv-tp-save'){tpRead();var cur2=JSON.parse(JSON.stringify(LV.d.temp||{pages:{}}));cur2.pages=cur2.pages||{};var secs={};Object.keys(TP_DEF[pg]).forEach(function(id){var st=tpSec(pg,id);secs[id]={on:st.on,pos:st.pos,h:st.h,p:st.p,items:st.items}});cur2.pages[pg]={sections:secs};lvSave('temp',cur2,'Saved. Visitors see it within about a minute.').then(function(){Object.keys(TP.d).forEach(function(k){if(k.indexOf(pg+'/')===0)delete TP.d[k]});renderApp()});return true}
  return false;
}
function lvSocial(){
  var S=LV.d.social||{};
  return '<div class="ad-card"><h2>Social links</h2><p class="ad-muted">These are the round icons in the footer ("Find me") on every page. Paste the link of each page. Leave a box empty to hide that icon. Platforms you add here that the footer does not have yet (YouTube, TikTok, WhatsApp, Telegram, GitHub) appear automatically.</p>'+
   '<div class="up-g2">'+LV_SOC.map(function(p){return '<label>'+p[1]+'<input type="url" data-soc="'+p[0]+'" value="'+esc(S[p[0]]||'')+'" placeholder="'+p[2]+'" autocomplete="off" spellcheck="false"></label>'}).join('')+'</div>'+
   '<div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid" type="button" data-act="lv-soc-save">Save and publish</button></div></div>';
}
function lvBars(){
  var B=LV.d.bars||{};
  return '<div class="ad-card"><h2>Home bars and top animation</h2><p class="ad-muted">The four bars in "Fast to load, tidy to hand over" on the home page. CSAT comes from real customer star ratings, Website performance is measured in each visitor\'s browser, and Orders completed comes from real orders, so nobody can edit those three. Only the progress speed number is yours.</p>'+
   '<div class="up-g2"><label>Progress speed (0 to 100)<input type="number" min="0" max="100" data-bars="speed" value="'+(B.speed==null?90:+B.speed)+'"></label>'+
   '<label>Top skills animation (home page)<select data-bars="mark"><option value="new"'+(B.mark==='5c'?'':' selected')+'>New: SK, name, circling skills</option><option value="5c"'+(B.mark==='5c'?' selected':'')+'>Old one (5c): gears and orbit</option></select></label></div>'+
   '<div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid" type="button" data-act="lv-bars-save">Save and publish</button></div></div>';
}

/* ---- Custom orders (CCO): prices per category, file storage address, and the requests people sent ---- */
var CCO_G=[['graphics','cats','Graphic design'],['code','cats','Coding (website, app)'],['video','cats','Video editing (basic)'],['ads','google','Ads: Google tab'],['ads','meta','Ads: Meta tab']];
var CCO_DEF={graphics:{cats:[{id:'logo',n:'Logo / identity',p:4000},{id:'poster',n:'Poster',p:6000},{id:'thumbnail',n:'Thumbnail',p:1500},{id:'social',n:'Social media post set',p:2000},{id:'adcreative',n:'Ad creative',p:3000}]},
  code:{cats:[{id:'website',n:'Website',p:40000},{id:'app',n:'App (APK)',p:90000}]},
  video:{cats:[{id:'reel',n:'Reel / short',p:3000},{id:'youtube',n:'YouTube video',p:5000},{id:'promo',n:'Simple promo',p:8000}]},
  ads:{google:[{id:'gsearch',n:'Search ads set',p:8000},{id:'gdisplay',n:'Display banners',p:6000},{id:'gyoutube',n:'YouTube ad',p:8000}],meta:[{id:'mset',n:'Facebook / Instagram ad set',p:8000},{id:'mcarousel',n:'Carousel ad',p:6000},{id:'mreel',n:'Reels ad',p:7000}]}};
function ccoWork(){if(!LV.cco){var c=LV.d.cco,w=JSON.parse(JSON.stringify(c&&c.skills?c.skills:CCO_DEF));LV.cco={base:(c&&c.base)||'',skills:w}}return LV.cco}
function ccoRead(){
  if(!LV.cco)return;var b=document.getElementById('cco-base');if(b)LV.cco.base=b.value.trim();
  [].forEach.call(document.querySelectorAll('[data-cg]'),function(i){var g=i.dataset.cg.split('.'),arr=LV.cco.skills[g[0]][g[1]];var r=arr[+i.dataset.ci];if(!r)return;if(i.dataset.cf==='n')r.n=i.value;else if(i.dataset.cf==='pmin')r.pmin=Math.max(0,Math.round(+i.value||0));else r.p=Math.max(0,Math.round(+i.value||0));if(r.pmin>r.p)r.pmin=r.p});
}
function lvCco(){
  var W=ccoWork();
  var h='<div class="ad-card"><h2>CCO settings</h2><p class="ad-muted">These are the choices and prices people see on the "Create Custom Order" form of each skill. Set a range for each choice: customers see "from - to" and the checkout charges the top of the range for now. The price is always taken from here on the server. A category with the top price 0 is hidden.</p>'+
   '<div class="up-g2"><label>File storage address (R2 public address, starts with https://)<input id="cco-base" value="'+esc(W.base)+'" placeholder="https://pub-xxxx.r2.dev" autocomplete="off" spellcheck="false"></label></div></div>';
  CCO_G.forEach(function(g){var k=g[0]+'.'+g[1],arr=W.skills[g[0]][g[1]]||(W.skills[g[0]][g[1]]=[]);
    h+='<div class="ad-card"><h3>'+g[2]+'</h3>'+arr.map(function(r,i){return '<div class="up-g2" style="grid-template-columns:2fr 1fr 1fr auto;align-items:end"><label>Name<input data-cg="'+k+'" data-ci="'+i+'" data-cf="n" value="'+esc(r.n)+'" maxlength="40"></label><label>Range from (PKR)<input type="number" min="0" data-cg="'+k+'" data-ci="'+i+'" data-cf="pmin" value="'+(+r.pmin||0)+'"></label><label>Range to (PKR), charged at checkout<input type="number" min="0" data-cg="'+k+'" data-ci="'+i+'" data-cf="p" value="'+(+r.p||0)+'"></label><button type="button" class="ad-link" data-act="cco-del" data-g="'+k+'" data-i="'+i+'">Remove</button></div>'}).join('')+
     '<div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-ghost" type="button" data-act="cco-add" data-g="'+k+'">Add a category</button></div></div>'});
  h+='<div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid" type="button" data-act="cco-save">Save and publish</button></div>';
  return h;
}
function lvEditor(){return ideView()}
function lvCodeIde(){
  var F=[['css','styles.css'],['js','script.js'],['html','html-changes']],k=LV.csub||'css';if(!F.some(function(f){return f[0]===k}))k=LV.csub='css';
  return '<div class="ide-win"><div class="ide-top"><i></i><i></i><i></i><span>Live code editor</span></div><div class="ide-tabs">'+F.map(function(f){return '<button type="button" data-act="lv-csub" data-v="'+f[0]+'"'+(k===f[0]?' aria-current="true"':'')+'>'+f[1]+'</button>'}).join('')+'</div>'+
    '<div class="ide-pane">'+(k==='html'?lvHtml():lvCode(k))+'</div></div>';
}
function lvParts(){
  var by={};LV_PARTS.forEach(function(p){(by[p[0]]=by[p[0]]||[]).push(p)});
  var out='<div class="ad-card"><h3>Parts of the website</h3><p class="ad-muted">Tick a part to show it, untick to hide it. It saves at once.</p>';
  Object.keys(by).forEach(function(pg){
    out+='<h4 style="margin:1rem 0 .3rem">'+esc(lvPageName(pg))+'</h4><ul class="lv-list">'+by[pg].map(function(p){
      return '<li><label class="lv-row"><input type="checkbox" data-lv="part" data-page="'+esc(p[0])+'" data-sel="'+esc(p[2])+'"'+(lvHidden(p[0],p[2])?'':' checked')+'><span><b>'+esc(p[1])+'</b><small>'+esc(p[2])+'</small></span></label></li>'}).join('')+'</ul>'});
  var custom=(LV.d.hide||[]).filter(function(h){return !LV_PARTS.some(function(p){return p[2]===h.sel&&p[0]===(h.page||'*')})});
  out+='<h4 style="margin:1rem 0 .3rem">Welcome message</h4><ul class="lv-list"><li><label class="lv-row"><input type="checkbox" data-lv="flag" data-flag="noWelcome"'+((LV.d.flags&&LV.d.flags.noWelcome)?'':' checked')+'><span><b>Welcome message after a new member signs up</b><small>Show it on the home page</small></span></label></li></ul>';
  out+='<h4 style="margin:1rem 0 .3rem">Hide anything else</h4>'+(custom.length?'<ul class="lv-list">'+custom.map(function(h,i){return '<li class="lv-row"><span><b>'+esc(h.sel)+'</b><small>'+esc(lvPageName(h.page||'*'))+'</small></span><button class="btn btn-ghost btn-sm" type="button" data-act="lv-hide-del" data-sel="'+esc(h.sel)+'" data-page="'+esc(h.page||'*')+'">Show again</button></li>'}).join('')+'</ul>':'')+
    '<div class="lv-add"><select id="lv-cp">'+LV_PAGES.map(function(p){return '<option value="'+p[0]+'">'+esc(p[1])+'</option>'}).join('')+'</select><input id="lv-cs" placeholder="Part to hide, for example #about or .hero h1" autocomplete="off" spellcheck="false"><button class="btn btn-solid btn-sm" type="button" data-act="lv-hide-add">Hide it</button></div></div>';
  return out;
}
function lvColours(){
  var L=lvBlobs();
  return '<div class="ad-card"><h3>Background colours (the soft blur)</h3><p class="ad-muted">These soft colour patches sit behind the page. Set the colour, how bright, where, and how big. Place is the left to right position and the distance from the top of the page.</p>'+
    '<div class="lv-prev" id="lv-prev" style="background:'+lvGrad(L)+',#fff"></div>'+
    '<div id="lv-bl">'+L.map(lvBlobCard).join('')+'</div>'+
    '<div class="ad-btns" style="justify-content:flex-start;margin-top:.8rem"><button class="btn btn-ghost btn-sm" type="button" data-act="lv-bl-add">Add a colour</button><button class="btn btn-solid btn-sm" type="button" data-act="lv-bl-save">Save live</button><button class="btn btn-ghost btn-sm" type="button" data-act="lv-bl-reset">Back to the default</button></div></div>';
}
function lvBlobCard(b,i){
  var sl=function(k,lab,min,max,v){return '<label class="lv-sl"><span>'+lab+' <em>'+v+'</em></span><input type="range" data-lv="bl" data-i="'+i+'" data-k="'+k+'" min="'+min+'" max="'+max+'" value="'+v+'"></label>'};
  return '<div class="lv-bc" data-i="'+i+'"><div class="lv-sw">'+LV_COL.map(function(c){return '<button type="button" class="lv-dot" title="'+c[1]+'" data-act="lv-col" data-i="'+i+'" data-c="'+c[0]+'" style="background:'+c[0]+'"></button>'}).join('')+'<input type="color" data-lv="bl" data-i="'+i+'" data-k="c" value="'+esc(b.c)+'" aria-label="Colour"><button type="button" class="btn btn-ghost btn-sm" data-act="lv-bl-del" data-i="'+i+'">Remove</button></div>'+
    '<div class="lv-sls">'+sl('b','Brightness',0,100,+b.b)+sl('x','Left to right',0,100,+b.x)+sl('y','From the top (px)',0,1600,+b.y)+sl('s','Size',150,900,+b.s)+'</div></div>';
}
function lvCode(kind){
  var pg=kind==='css'?LV.cpage:LV.jpage,store=LV.d[kind]||{},val=(LV.draft[kind+':'+pg]!=null)?LV.draft[kind+':'+pg]:(pg==='*'?store.all:(store.pages||{})[pg])||'';
  return '<div class="ad-card"><h3>'+(kind==='css'?'Extra CSS':'Extra JavaScript')+'</h3><p class="ad-muted">'+(kind==='css'?'Styles written here are added to the page and win over the normal styles.':'This code runs on the page after it loads. Only paste code you trust.')+'</p>'+
    '<label class="f">Page<select id="lv-pg" data-lv="'+kind+'pg">'+LV_PAGES.map(function(p){return '<option value="'+p[0]+'"'+(p[0]===pg?' selected':'')+'>'+esc(p[1])+'</option>'}).join('')+'</select></label>'+
    '<div class="ide-ed"><pre class="ide-ln" id="lv-ln" aria-hidden="true">1</pre><textarea class="mono lv-code" id="lv-ta" data-lv="'+kind+'ta" rows="16" spellcheck="false" autocomplete="off" wrap="off" placeholder="'+(kind==='css'?'.hero h1{color:#14193b}':'console.log(\'hello\')')+'">'+esc(val)+'</textarea></div>'+
    '<div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid btn-sm" type="button" data-act="lv-code-save" data-k="'+kind+'">Save live</button><button class="btn btn-ghost btn-sm" type="button" data-act="lv-code-clear" data-k="'+kind+'">Clear this page</button></div></div>';
}
function lvHtml(){
  var P=LV.d.patch||[];
  return '<div class="ad-card"><h3>HTML changes</h3><p class="ad-muted">Change a part of a page. Give the part (a CSS selector such as <code>.hero h1</code> or <code>#about</code>) and what to do with it.</p>'+
    (P.length?'<ul class="lv-list">'+P.map(function(p,i){return '<li class="lv-row"><span><b>'+esc(p.sel)+'</b><small>'+esc(lvPageName(p.page||'*'))+' · '+esc(({html:'Replace content with HTML',text:'Set text',remove:'Remove',before:'Add HTML before',after:'Add HTML after'})[p.mode]||p.mode)+(p.value?' · '+esc(String(p.value).slice(0,60)):'')+'</small></span><button class="btn btn-ghost btn-sm" type="button" data-act="lv-p-del" data-i="'+i+'">Delete</button></li>'}).join('')+'</ul>':'<p class="ad-muted">No changes yet.</p>')+
    '<h4 style="margin:1rem 0 .4rem">New change</h4><div class="lv-form"><label class="f">Page<select id="lv-pp">'+LV_PAGES.map(function(p){return '<option value="'+p[0]+'">'+esc(p[1])+'</option>'}).join('')+'</select></label>'+
    '<label class="f">Part (selector)<input id="lv-ps" placeholder=".hero h1" autocomplete="off" spellcheck="false"></label>'+
    '<label class="f">What to do<select id="lv-pm"><option value="html">Replace its content with HTML</option><option value="text">Set its text</option><option value="before">Add HTML before it</option><option value="after">Add HTML after it</option><option value="remove">Remove it</option></select></label>'+
    '<label class="f">HTML or text<textarea class="mono" id="lv-pv" rows="5" spellcheck="false"></textarea></label>'+
    '<div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid btn-sm" type="button" data-act="lv-p-add">Add and save live</button></div></div></div>';
}

/* ---------- intro video: when it plays, and the file (uploaded here, or the file named "intro" in the site folder) ---------- */
var LV_MIME={mkv:'video/x-matroska',mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime',m4v:'video/mp4',ogv:'video/ogg'};
function lvIntroSet(){return Object.assign({on:true,reload:true,signin:true,signup:true,url:'',name:''},LV.d.intro||{})}
/* ---------- message panel design: 5 looks, the visitors get the one picked here ---------- */
var NTF_DESIGNS=[['Classic','Flat rows with a round icon. The original look.'],['Cards','Each message is a thin bordered card.'],['Compact','No icons, thin lines. Fits the most messages.'],['Timeline','A vertical line with a dot for each message.'],['Bold bar','A coloured bar on the left, a tinted row when new.']];
function lvNtfPick(){var n=+((LV.d.ntf_style||{}).n);return n>=1&&n<=5?n:1}
function lvNtfPrev(n){
  var rows=[['Welcome to SK','Thanks for joining us.','2h',1],['Your order was updated','Open it to see more.','1d',0],['Important notice','Please read this.','3d',0]];
  return '<div class="nt-prev nt-v'+n+'">'+rows.map(function(r,i){return '<div class="nt-row'+(r[3]?' new':'')+(i===2?' imp':'')+'"><i class="nt-ic"></i><span><b>'+r[0]+'</b><em>'+r[1]+'</em><small>'+r[2]+' ago</small></span></div>'}).join('')+'</div>';
}
function lvNtf(){
  var cur=lvNtfPick();
  return '<div class="ad-card"><h3>Message panel design</h3><p class="ad-muted">Pick how the message (bell) panel looks for every visitor. It saves at once and reaches visitors within about a minute.</p><div class="nt-grid">'+
    NTF_DESIGNS.map(function(d,i){var n=i+1;return '<label class="nt-opt'+(cur===n?' on':'')+'"><input type="radio" name="ntfd" data-lv="ntfd" data-n="'+n+'"'+(cur===n?' checked':'')+'>'+lvNtfPrev(n)+'<span><b>'+n+'. '+d[0]+'</b><small>'+d[1]+'</small></span></label>'}).join('')+'</div></div>';
}
function lvIntro(){
  var I=lvIntroSet(),ck=function(k,t,sm){return '<li><label class="lv-row"><input type="checkbox" data-lv="intro" data-k="'+k+'"'+(I[k]?' checked':'')+'><span><b>'+t+'</b><small>'+sm+'</small></span></label></li>'};
  return '<div class="ad-card"><h3>Intro video</h3><p class="ad-muted">A full screen video with no controls. The page fades to black, the video plays, then the page comes back. Visitors skip it with the X key (on a phone: tap the screen 3 times).</p>'+
    '<ul class="lv-list">'+ck('on','Show the intro video','Switch everything below on or off at once')+
    ck('reload','When the page is reloaded','Every time a visitor reloads a page')+
    ck('signin','After signing in','Right after a member logs in')+
    ck('signup','After signing up','Right after a new account is made')+'</ul>'+
    '<h4 style="margin:1rem 0 .4rem">The video</h4>'+
    (I.url?'<p class="ad-muted">Uploaded here'+(I.name?': <b>'+esc(I.name)+'</b>':'')+'. It is stored protected (scrambled), so a downloaded copy will not play and download programs do not see it.</p>':
      '<p class="ad-muted">No video uploaded here. The website plays <b>intro.skv</b> (made with the scramble tool) from its folder, or a plain file named <b>intro</b> (intro.mkv, intro.webm or intro.mp4) if there is one. Plain files are not protected.</p>')+
    '<div class="ad-btns" style="justify-content:flex-start"><label class="btn btn-solid btn-sm" style="cursor:pointer">'+(I.url?'Replace video':'Upload video')+'<input type="file" id="lv-intro-file" data-lv="introfile" accept="video/*,.mkv" hidden></label>'+(I.url?'<button class="btn btn-ghost btn-sm" type="button" data-act="lv-intro-del">Remove uploaded video</button>':'')+'</div>'+
    '<p class="ad-msg" id="lv-intro-up" role="status" hidden></p>'+
    '<p class="ad-muted" style="margin-top:.6rem">Up to 50 MB. The video is scrambled on your computer before it is uploaded. MP4 (H.264) plays on every phone and browser. MKV plays in Chrome and Edge only, so keep MP4 if you want everyone to see it. Reload a page on the website to test it (it can take about a minute to reach visitors).</p></div>';
}
function lvIntroMsg(t,bad){var n=document.getElementById('lv-intro-up');if(!n)return;n.textContent=t;n.className='ad-msg '+(bad?'err':'ok');n.hidden=!t}
/* protect the video before it goes up: "SKV1" + the bytes XORed with a key. The website unscrambles it in memory, so a downloaded copy does not play. */
function lvScramble(buf){return new Promise(function(ok){
  var KEYB=[83,75,45,105,110,116,114,111,45,118,49,45,107,101,121,33],u=new Uint8Array(buf),o=new Uint8Array(u.length+4);o[0]=83;o[1]=75;o[2]=86;o[3]=49;
  for(var i=0;i<u.length;i++)o[i+4]=u[i]^KEYB[i&15]^((i>>8)&255);ok(new Blob([o],{type:'application/octet-stream'}))})}
function lvIntroUpload(file){
  var C=window.SK_CFG||{},S=window.skUser;if(!file)return;
  if(file.size>52428800){lvIntroMsg('That file is bigger than 50 MB. Make the video smaller and try again.',true);return}
  var path='intro/intro-'+Date.now()+'.skv';
  lvIntroMsg('Protecting the video…');
  file.arrayBuffer().then(function(buf){return Promise.all([S.token(),lvScramble(buf)])}).then(function(a){var t=a[0],body=a[1];if(!t)throw new Error('Please connect first.');
    if(body.size>52428800)throw new Error('After protecting, the file is bigger than 50 MB. Make the video smaller and try again.');
    return new Promise(function(ok,no){
      var x=new XMLHttpRequest();x.open('POST',C.url.replace(/\/+$/,'')+'/storage/v1/object/sk-media/'+path);
      x.setRequestHeader('apikey',C.anon);x.setRequestHeader('Authorization','Bearer '+t);x.setRequestHeader('Content-Type','application/octet-stream');x.setRequestHeader('x-upsert','true');
      x.upload.onprogress=function(e){if(e.lengthComputable)lvIntroMsg('Uploading… '+Math.round(e.loaded/e.total*100)+'%')};
      x.onerror=function(){no(new Error('The upload could not start. Check your internet and try again.'))};
      x.onload=function(){if(x.status<300)return ok();var msg='Upload failed.';try{msg=JSON.parse(x.responseText).message||msg}catch(e){}
        if(x.status===404||/bucket/i.test(msg))msg='Run supabase-admin-access.sql again in Supabase first (UPDATE 28 makes the video storage).';if(x.status===413)msg='The file is too big (50 MB is the limit).';no(new Error(msg))};
      x.send(body)})
  }).then(function(){
    var old=lvIntroSet().url,I=Object.assign(lvIntroSet(),{url:C.url.replace(/\/+$/,'')+'/storage/v1/object/public/sk-media/'+path+'?v='+Date.now(),name:file.name,enc:'skv1'});
    return lvSave('intro',I,'Saved. The new video reaches visitors within about a minute.').then(function(){lvIntroDrop(old);renderApp()})
  }).catch(function(e){lvIntroMsg(e&&e.message||'Upload failed.',true)});
}
function lvIntroDrop(u){var m=String(u||'').match(/\/storage\/v1\/object\/public\/sk-media\/([^?#]+)/),C=window.SK_CFG||{},S=window.skUser;if(!m||!S)return Promise.resolve();
  return S.token().then(function(t){if(!t)return;return fetch(C.url.replace(/\/+$/,'')+'/storage/v1/object/sk-media/'+m[1].split('/').map(encodeURIComponent).join('/'),{method:'DELETE',headers:{apikey:C.anon,Authorization:'Bearer '+t}})}).catch(function(){})}

/* ---------- full shutdown: every page of the website shows only a maintenance page (owner only) ---------- */
function lvSd(){return Object.assign({on:false,start:0,end:0,hours:'',title:'',reason:'',desc:'',descStyle:'num',contact:''},LV.d.shutdown||{})}
function lvLocal(ms){var d=new Date(ms||Date.now()),p=function(n){return ('0'+n).slice(-2)};return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'T'+p(d.getHours())+':'+p(d.getMinutes())}
function lvShutdown(){
  var D=lvSd(),now=Date.now(),live=D.on&&(!D.start||now>=D.start)&&(!D.end||now<D.end),sched=D.on&&D.start&&now<D.start,when=function(ms){return new Date(ms).toLocaleString([], {weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})};
  var status=live?'<div class="ad-msg err" style="display:block;padding:.8rem 1rem;border-radius:14px;line-height:1.5"><b>The website is SHUT DOWN right now.</b> Visitors only see the maintenance page'+(D.end?' until '+esc(when(D.end))+', then it opens by itself.':'. It stays closed until you turn it back on.')+'</div>':
    sched?'<div class="ad-msg ok" style="display:block;padding:.8rem 1rem;border-radius:14px;line-height:1.5"><b>Shutdown is scheduled</b> for '+esc(when(D.start))+(D.end?' until '+esc(when(D.end)):'')+'.</div>':
    '<div class="ad-msg ok" style="display:block;padding:.8rem 1rem;border-radius:14px;line-height:1.5"><b>The website is ON.</b>'+(D.on&&D.end&&D.end<=now?' The last shutdown ended by itself.':'')+'</div>';
  var f=function(id,label,input){return '<label class="f">'+label+input+'</label>'};
  return '<div class="ad-card"><h3>Full shutdown</h3><p class="ad-muted">Close the whole website for maintenance. Visitors cannot use any page, only a calm maintenance page with the time, a countdown, your reason and your details. Your admin page keeps working. It reaches visitors within about a minute.</p>'+status+
    '<div class="lv-form" style="margin-top:1rem">'+
    f('sd-title','Title','<input id="sd-title" maxlength="80" placeholder="We are improving SkillsKnowledge" value="'+esc(D.title)+'" autocomplete="off">')+
    f('sd-start','Starts at (leave as it is to start now)','<input id="sd-start" type="datetime-local" style="width:100%;padding:.75rem .9rem;border:0;border-radius:12px;background:#edf0ff;font:inherit;color:inherit" value="'+esc(lvLocal(live?now:(D.start&&D.start>now?D.start:now)))+'">')+
    f('sd-end','Opens again at (pick an exact date and time). Use this OR the hours below, the one you changed last counts','<input id="sd-end" type="datetime-local" style="width:100%;padding:.75rem .9rem;border:0;border-radius:12px;background:#edf0ff;font:inherit;color:inherit" value="'+esc(D.end&&D.end>now?lvLocal(D.end):'')+'">')+
    f('sd-hours',(live?'Closed for another (hours), counted from now. Change it and press Update':'Lasts for (hours). Leave empty to stay closed until you turn it back on'),'<input id="sd-hours" type="number" min="0.01" max="720" step="any" placeholder="for example 1.5" value="'+esc(live?(D.end?(Math.max(0.1,Math.round((D.end-now)/36e5*10)/10)):''):(D.end&&D.start?(Math.round((D.end-D.start)/36e5*10)/10):''))+'">')+
    f('sd-reason','Reason (shown under "Why we are doing this")','<textarea id="sd-reason" rows="4" maxlength="2000" placeholder="Why the website is closed">'+esc(D.reason)+'</textarea>')+
    f('sd-style','List style for the changes below','<select id="sd-style" style="width:100%;padding:.75rem .9rem;border:0;border-radius:12px;background:#edf0ff;font:inherit;color:inherit"><option value="num"'+((D.descStyle||'num')==='num'?' selected':'')+'>Numbered (1, 2, 3)</option><option value="dot"'+(D.descStyle==='dot'?' selected':'')+'>Bullets</option><option value="plain"'+(D.descStyle==='plain'?' selected':'')+'>Plain lines</option></select>')+
    f('sd-desc','The changes (shown under "What is happening"). Write ONE change on each line and it becomes a list item with its number. A line that ends with a colon (:) becomes a bold heading and the numbers start again under it. An empty line makes a new paragraph.','<textarea id="sd-desc" rows="9" maxlength="6000" placeholder="Fixes:\nReset password issue\nFaster loading\n\nComing next:\nNew projects page">'+esc(D.desc)+'</textarea>')+
    f('sd-contact','Last line (optional)','<input id="sd-contact" maxlength="160" placeholder="Your account, points and orders are safe. Nothing is lost." value="'+esc(D.contact)+'" autocomplete="off">')+
    '</div><div class="ad-btns" style="justify-content:flex-start;gap:.6rem;flex-wrap:wrap"><button class="btn btn-ghost btn-sm" type="button" data-act="lv-sd-prev">Preview the page</button>'+
    '<button class="btn btn-sm" type="button" data-act="lv-sd-on" style="background:#d93636;color:#fff;border:0">'+(live?'Update the shutdown time and texts':'Shut down the website')+'</button>'+
    (D.on?'<button class="btn btn-solid btn-sm" type="button" data-act="lv-sd-off">Turn the website back on</button>':'')+'</div>'+
    '<p class="ad-muted" style="margin-top:.7rem">If the start time is later than now, the website closes by itself at that time. The page you write here is stored on the website, so do not put passwords or private information in it.</p></div>';
}
function lvSdRead(){
  var g=function(i){var e=document.getElementById(i);return e?e.value:''},st=g('sd-start')?new Date(g('sd-start')).getTime():Date.now(),h=parseFloat(g('sd-hours'));
  var cur=lvSd(),n0=Date.now();if(cur.on&&(!cur.start||n0>=cur.start)&&(!cur.end||n0<cur.end))st=n0;   /* already closed: the new length counts from now */
  if(!(st>0))st=n0;
  var eStr=g('sd-end'),eMs=eStr?new Date(eStr).getTime():0,useEnd=eMs>0&&(LV.sdLast==='end'||!(h>0));
  return {on:true,start:st,bad:useEnd&&!(eMs>st),end:(useEnd?(eMs>st?eMs:0):(h>0?st+Math.round(h*36e5):0)),title:g('sd-title').trim(),reason:g('sd-reason').trim(),desc:g('sd-desc').trim(),descStyle:g('sd-style')||'num',contact:g('sd-contact').trim()};
}
/* line numbers beside the code box */
function lnSync(){var ta=document.getElementById('lv-ta'),ln=document.getElementById('lv-ln');if(!ta||!ln)return;var n=ta.value.split('\n').length;if(ln.__n!==n){ln.__n=n;for(var s='',i=1;i<=n;i++)s+=i+'\n';ln.textContent=s}ln.scrollTop=ta.scrollTop}
document.addEventListener('input',function(e){if(e.target&&e.target.id==='lv-ta')lnSync()});
document.addEventListener('input',function(e){var i=e.target&&e.target.id;if(i==='sd-end')LV.sdLast='end';else if(i==='sd-hours')LV.sdLast='hours'});
document.addEventListener('scroll',function(e){if(e.target&&e.target.id==='lv-ta')lnSync()},true);
function lvRead(){var ta=document.getElementById('lv-ta');if(ta&&(LV.sub==='code'||LV.sub==='editor')&&(LV.csub==='css'||LV.csub==='js'))LV.draft[LV.csub+':'+(LV.csub==='css'?LV.cpage:LV.jpage)]=ta.value}
function lvPrev(){var p=document.getElementById('lv-prev');if(p)p.style.background=lvGrad(LV.bl)+',#fff'}
function liveClick(e){
  var t=e.target.closest('[data-act]');if(!t||(t.dataset.act.indexOf('lv-')!==0&&t.dataset.act.indexOf('cco-')!==0))return;var a=t.dataset.act;
  if(a==='lv-refresh'){LV.state='idle';renderApp();return}
  if(a==='lv-sd-prev'){var sp=lvSdRead();delete sp.bad;var url=(SITE||'https://skillsknowledge.site/')+'index.html#maint-preview='+encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(sp)))));window.open(url,'_blank','noopener');return}
  if(a==='lv-sd-on'){if(!ME||!ME.is_owner)return;var sd=lvSdRead();if(sd.bad){flash('The "Opens again at" time must be after the start time.','err');renderApp();return}delete sd.bad;ask((lvSd().on?'Update the shutdown? The new length counts from now.':'Shut the whole website down? Visitors will only see the maintenance page'+(sd.start>Date.now()+6e4?' from the start time you chose.':' right away.')),lvSd().on?'Update':'Shut down',true).then(function(ok){if(ok)lvSave('shutdown',sd,'The website is shut down. Visitors see the maintenance page within about a minute.').then(renderApp)});return}
  if(a==='lv-sd-off'){if(!ME||!ME.is_owner)return;var cur=lvSd();cur.on=false;lvSave('shutdown',cur,'The website is back on. Visitors get it within about a minute.').then(renderApp);return}
  if(a==='lv-intro-del'){var u=lvIntroSet().url;lvSave('intro',Object.assign(lvIntroSet(),{url:'',name:''}),'Removed. The website now uses the file named intro in its folder, if there is one.').then(function(){lvIntroDrop(u);renderApp()});return}
  if(a==='lv-stcols'){var n=+t.dataset.n,g=document.getElementById('st-grid');try{localStorage.setItem('sk_adm_stcols',n)}catch(e){}if(g)g.className='st-grid c'+n;[].forEach.call(t.parentNode.children,function(b){b.toggleAttribute('aria-current',b===t)});return}
  if(a==='cco-gear'){O.cco=true;renderApp();return}
  if(a==='cco-back'){ccoRead();O.cco=false;renderApp();return}
  if(a==='cco-add'||a==='cco-del'||a==='cco-save'){
    ccoRead();var W=ccoWork();
    if(a==='cco-add'){var g=t.dataset.g.split('.');W.skills[g[0]][g[1]].push({id:'c'+Date.now().toString(36),n:'New category',p:1000});renderApp();return}
    if(a==='cco-del'){var g2=t.dataset.g.split('.');W.skills[g2[0]][g2[1]].splice(+t.dataset.i,1);renderApp();return}
    var base=(W.base||'').replace(/\/+$/,'');if(base&&!/^https:\/\//.test(base)){lvNote('The file storage address must start with https://',true);return}
    lvSave('cco',{v:1,base:base,skills:W.skills},'Custom order prices published.');return}
  if(a==='lv-bars-save'){var bi=document.querySelector('[data-bars=speed]'),bv=Math.min(100,Math.max(0,Math.round(+bi.value||0)));lvSave('bars',{speed:bv,mark:document.querySelector('[data-bars=mark]').value},'Home bars published.');return}
  if(a.indexOf('lv-tp-')===0&&tpAct(a,t))return;
  if(a==='lv-soc-save'){var o={};[].forEach.call(document.querySelectorAll('[data-soc]'),function(i){var v=i.value.trim();if(v&&!/^https?:\/\//i.test(v)){if(/^(javascript|data):/i.test(v)){return}v='https://'+v}o[i.dataset.soc]=v});lvSave('social',o,'Social links published. Visitors see them within about a minute.');return}
  if(a==='lv-ide'){goTab('content');return}
  if(a==='st-mode'){ui.stmode=t.dataset.v==='code'?'code':'lists';renderApp();return}
  if(a==='lv-csub'){lvRead();LV.csub=t.dataset.v;renderApp();return}
  if(a==='lv-sub'){lvRead();LV.sub=t.dataset.v;if(LV.sub==='colours')LV.bl=lvBlobs();renderApp();return}
  if(a==='lv-hide-add'){var s=document.getElementById('lv-cs').value.trim(),p=document.getElementById('lv-cp').value;if(!s)return;var h=(LV.d.hide||[]).slice();h.push({page:p,sel:s});lvSave('hide',h).then(renderApp);return}
  if(a==='lv-hide-del'){var h2=(LV.d.hide||[]).filter(function(x){return !(x.sel===t.dataset.sel&&(x.page||'*')===t.dataset.page)});lvSave('hide',h2).then(renderApp);return}
  if(a==='lv-col'){LV.bl[+t.dataset.i].c=t.dataset.c;var inp=app.querySelector('input[type=color][data-i="'+t.dataset.i+'"]');if(inp)inp.value=t.dataset.c;lvPrev();return}
  if(a==='lv-bl-add'){LV.bl.push({c:'#9b5cff',x:50,y:300,s:400,b:30});LV.d._bl=LV.bl;renderApp();return}
  if(a==='lv-bl-del'){LV.bl.splice(+t.dataset.i,1);renderApp();return}
  if(a==='lv-bl-save'){lvSave('blobs',{list:LV.bl.map(function(x){return {c:x.c,x:+x.x,y:+x.y,s:+x.s,b:+x.b}})});return}
  if(a==='lv-bl-reset'){lvSave('blobs',{list:[]},'Back to the default. Visitors get it within about a minute.').then(function(){LV.bl=lvBlobs();renderApp()});return}
  if(a==='lv-code-save'){lvRead();var k=t.dataset.k,pg=k==='css'?LV.cpage:LV.jpage,v=document.getElementById('lv-ta').value,o=JSON.parse(JSON.stringify(LV.d[k]||{}));if(pg==='*')o.all=v;else{o.pages=o.pages||{};o.pages[pg]=v}delete LV.draft[k+':'+pg];lvSave(k,o);return}
  if(a==='lv-code-clear'){var k2=t.dataset.k,pg2=k2==='css'?LV.cpage:LV.jpage,o2=JSON.parse(JSON.stringify(LV.d[k2]||{}));if(pg2==='*')o2.all='';else if(o2.pages)delete o2.pages[pg2];delete LV.draft[k2+':'+pg2];lvSave(k2,o2).then(renderApp);return}
  if(a==='lv-p-add'){var sel=document.getElementById('lv-ps').value.trim(),mode=document.getElementById('lv-pm').value,val=document.getElementById('lv-pv').value;if(!sel)return;var P=(LV.d.patch||[]).slice();P.push({page:document.getElementById('lv-pp').value,sel:sel,mode:mode,value:val});lvSave('patch',P).then(renderApp);return}
  if(a==='lv-p-del'){var P2=(LV.d.patch||[]).slice();P2.splice(+t.dataset.i,1);lvSave('patch',P2).then(renderApp);return}
}
function liveChange(e){
  var t=e.target,k=t.dataset&&t.dataset.lv;if(!k)return;
  if(k==='part'){var h=(LV.d.hide||[]).filter(function(x){return !(x.sel===t.dataset.sel&&(x.page||'*')===t.dataset.page)});if(!t.checked)h.push({page:t.dataset.page,sel:t.dataset.sel});lvSave('hide',h);return}
  if(k==='ntfd'){lvSave('ntf_style',{n:+t.dataset.n},'Saved. Visitors get the new design within about a minute.').then(renderApp);return}
  if(k==='intro'){var I=lvIntroSet();I[t.dataset.k]=t.checked;lvSave('intro',I);return}
  if(k==='introfile'){var f=t.files&&t.files[0];t.value='';lvIntroUpload(f);return}
  if(k==='flag'){var f=Object.assign({},LV.d.flags||{});f[t.dataset.flag]=!t.checked;lvSave('flags',f);return}
  if(k==='cssaq'||k==='csspg'){lvRead();LV.cpage=t.value;renderApp();return}
  if(k==='jspg'){lvRead();LV.jpage=t.value;renderApp();return}
}
function liveInput(e){
  var t=e.target,k=t.dataset&&t.dataset.lv;if(k==='bl'&&LV.bl){var b=LV.bl[+t.dataset.i];b[t.dataset.k]=t.dataset.k==='c'?t.value:+t.value;var em=t.parentNode.querySelector('em');if(em&&t.type==='range')em.textContent=t.value;lvPrev()}
  if(k==='cssta'||k==='jsta')lvRead();
}
app.addEventListener('click',liveClick);app.addEventListener('change',liveChange);app.addEventListener('input',liveInput);

/* ---------- chat ---------- */
var CH={rc:{},state:'idle',people:[],ov:{dms:[],groups:[]},sel:null,msgs:[],last:0,mem:[],mode:'',err:'',t:0,att:null,tick:0};
function pName(id){var p=CH.people.filter(function(x){return x.id===id})[0];return p?p.name:'Admin'}
function loadChat(){
  Promise.all([uApi('admin_people'),uApi('admin_chat_overview')]).then(function(r){CH.people=r[0]||[];CH.ov=r[1]||{dms:[],groups:[]};CH.state='ready';renderApp();chatTimer()},function(e){CH.state='error';CH.err=fail(e,'Chat could not load. Run the newest supabase-admin-access.sql.');renderApp()});
}
function chatTimer(){
  clearInterval(CH.t);
  CH.t=setInterval(function(){
    if(ui.tab!=='chat'||!document.getElementById('ch-msgs')&&!document.getElementById('ch-list')){clearInterval(CH.t);return}
    CH.tick++;if(document.hidden)return;
    if(CH.sel&&CH.sel.read!==false)chRcLoad();
    if(CH.sel&&CH.sel.read!==false)uApi('admin_chat_get',{p_to:CH.sel.k==='u'?CH.sel.id:null,p_group:CH.sel.k==='g'?+CH.sel.id:null,p_after:CH.last}).then(function(m){if(m&&m.length){CH.msgs=CH.msgs.concat(m);CH.last=m[m.length-1].id;paintMsgs(true)}},function(){});
    if(CH.tick%3===0)uApi('admin_chat_overview').then(function(o){CH.ov=o;var l=document.getElementById('ch-list');if(l)l.innerHTML=chatList()},function(){});
  },4000);
}
function chatUnread(){var o=(typeof CH!=='undefined'&&CH.ov)||{};return (o.dms||[]).concat(o.groups||[]).reduce(function(t,d){return t+(+d.unread||0)},0)}
function chatBadgePaint(){var b=document.querySelector('.sb-i[data-tab="chat"]');if(!b)return;var n=chatUnread(),e=b.querySelector('em.cn');if(!n){if(e)e.remove();return}if(!e){e=document.createElement('em');e.className='cn';b.appendChild(e)}e.textContent=n}
setInterval(function(){if(!loggedIn()||!ME||ME.review||document.hidden)return;uApi('admin_chat_overview').then(function(o){if(o){CH.ov=o;chatBadgePaint();if(ui.tab==="chat"){var l=document.getElementById("ch-list");if(l)l.innerHTML=chatList()}}},function(){})},5000);
function dmOf(id){return CH.ov.dms.filter(function(d){return d.peer===id})[0]}
var CHACT=null;
function chActLoad(){if(!CHACT){try{CHACT=JSON.parse(localStorage.getItem('sk_ch_act')||'{}')||{}}catch(e){CHACT={}}}return CHACT}
function chRow(k,id){return k==='u'?dmOf(id):CH.ov.groups.filter(function(x){return x.id===+id})[0]}
function chTime(k,id){var r=chRow(k,id),A=chActLoad(),e=A[k+id]||{},t=r&&(r.last_at||r.last_time||r.last_created_at||r.updated_at);t=t?new Date(t).getTime():0;return Math.max(t||0,e.t||0)}
/* remember when a conversation last changed (newest message on top, even if the server sends no time) */
function chStamp(){var A=chActLoad(),ch=false,now=Date.now();
  ((CH.ov&&CH.ov.dms)||[]).forEach(function(d){var k='u'+d.peer,sig=(d.last_body||'')+'|'+(d.unread||0),e=A[k];if(!e){A[k]={sig:sig,t:(d.last_body?1:0)};ch=true}else if(e.sig!==sig){A[k]={sig:sig,t:now};ch=true}});
  ((CH.ov&&CH.ov.groups)||[]).forEach(function(d){var k='g'+d.id,sig=(d.last_body||'')+'|'+(d.unread||0),e=A[k];if(!e){A[k]={sig:sig,t:(d.last_body?1:0)};ch=true}else if(e.sig!==sig){A[k]={sig:sig,t:now};ch=true}});
  if(ch)try{localStorage.setItem('sk_ch_act',JSON.stringify(A))}catch(e){}}
function chRcLoad(){var sl=CH.sel;if(!sl||sl.read===false)return;var key=sl.k+sl.id;
  uApi('admin_chat_receipts',{p_to:sl.k==='u'?sl.id:null,p_group:sl.k==='g'?+sl.id:null}).then(function(r){
    if(!CH.sel||CH.sel.k+CH.sel.id!==key)return;var n={},ch=false;(r||[]).forEach(function(x){n[x.id]=x;var o=CH.rc[x.id];if(!o||o.st!==x.st)ch=true});CH.rc=n;if(ch)paintMsgs(true)},function(){})}
function chRcOn(){return !CH.ov||CH.ov.receipts!==false}
function chBlocked(id){return ((CH.ov&&CH.ov.blocked)||[]).indexOf(id)>=0}
function chPeerRank(id){var p=CH.people.filter(function(x){return x.id===id})[0];return p&&p.rank}
function chGAv(g,cls){return g.photo?avatarHtml(g.photo,g.name,'av-g '+(cls||'')):'<span class="av av-g">#</span>'}
function chClosePop(){var o=document.getElementById('ch-pop');if(o)o.remove()}
function chModal(html,cls){
  var b=document.createElement('div');b.className='md-back ch-ov '+(cls||'');b.innerHTML='<div class="md-box ch-md" role="dialog" aria-modal="true">'+html+'</div>';
  function key(e){if(e.key==='Escape')shut()}
  function shut(){document.removeEventListener('keydown',key);b.remove()}
  b.addEventListener('click',function(e){if(e.target===b||e.target.closest('[data-x]'))shut()});
  document.addEventListener('keydown',key);document.body.appendChild(b);b.shut=shut;return b}
function chView(id){var m=chMsg(id);if(!m||!m.attach)return;
  var b=document.createElement('div');b.className='ch-lbx';b.innerHTML='<button type="button" class="ch-lbx-x" data-x aria-label="Close">&times;</button><img src="'+esc(m.attach.data)+'" alt=""><a class="btn btn-solid btn-sm" download="'+esc(m.attach.name||'image.jpg')+'" href="'+esc(m.attach.data)+'">Download</a>';
  function key(e){if(e.key==='Escape')shut()}function shut(){document.removeEventListener('keydown',key);b.remove()}
  b.addEventListener('click',function(e){if(e.target===b||e.target.closest('[data-x]'))shut()});document.addEventListener('keydown',key);document.body.appendChild(b)}
function chInfo(id){var m=chMsg(id),r=CH.rc[id];if(!m)return;
  var rd=(r&&r.readers)||[],to=(r&&r.to)||[],del=to.filter(function(x){return x.delivered&&!rd.some(function(y){return y.id===x.id})});
  var h='<h3>Message info</h3><p class="ad-muted">Sent '+esc(chDay(m.created_at))+', '+esc(chTime(m.created_at))+'</p>';
  h+='<h4 class="ch-ih">Read by</h4>'+(rd.length?rd.map(function(x){return '<div class="ch-ir"><b>'+esc(x.name)+'</b><span>'+esc(chDay(x.at))+', '+esc(chTime(x.at))+'</span></div>'}).join(''):'<p class="ad-muted">'+(chRcOn()||rankOf()==='owner'?'Nobody yet, or they keep read receipts off.':'Read receipts are off for you, so you cannot see who read it.')+'</p>');
  h+='<h4 class="ch-ih">Delivered to</h4>'+(del.length?del.map(function(x){return '<div class="ch-ir"><b>'+esc(x.name)+'</b></div>'}).join(''):'<p class="ad-muted">'+(to.length&&!to.some(function(x){return !x.delivered})?'Everyone has it.':'Not delivered yet.')+'</p>');
  h+='<div class="md-row"><button type="button" class="btn btn-ghost btn-sm" data-x>Close</button></div>';chModal(h)}
function chDel(id){ask('Delete this message for everyone?','Delete',true).then(function(ok){if(!ok)return;uApi('admin_chat_msg_delete',{p_id:+id}).then(function(){CH.msgs=CH.msgs.filter(function(m){return String(m.id)!==String(id)});paintMsgs(true);uApi('admin_chat_overview').then(function(o){CH.ov=o;var l=document.getElementById('ch-list');if(l)l.innerHTML=chatList()})},function(x){flash(fail(x),'err');renderApp()})})}
function chFwd(id){
  var ppl=CH.people.filter(function(p){return !p.me&&!chBlocked(p.id)}),grp=CH.ov.groups.filter(function(g){return g.member});
  var b=chModal('<h3>Forward to</h3><div class="ch-fl">'+ppl.map(function(p){return '<button type="button" class="ch-i" data-k="u" data-id="'+esc(p.id)+'">'+avatarHtml(p.avatar,p.name)+'<span><b>'+esc(p.name)+'</b></span></button>'}).join('')+grp.map(function(g){return '<button type="button" class="ch-i" data-k="g" data-id="'+g.id+'">'+chGAv(g)+'<span><b>'+esc(g.name)+'</b></span></button>'}).join('')+'</div><div class="md-row"><button type="button" class="btn btn-ghost btn-sm" data-x>Cancel</button></div>');
  b.addEventListener('click',function(e){var t=e.target.closest('.ch-fl .ch-i');if(!t)return;t.disabled=true;
    uApi('admin_chat_forward',{p_id:+id,p_to:t.dataset.k==='u'?t.dataset.id:null,p_group:t.dataset.k==='g'?+t.dataset.id:null}).then(function(){b.shut();flash('Forwarded.');
      if(CH.sel&&CH.sel.k===t.dataset.k&&String(CH.sel.id)===t.dataset.id)uApi('admin_chat_get',{p_to:CH.sel.k==='u'?CH.sel.id:null,p_group:CH.sel.k==='g'?+CH.sel.id:null,p_after:CH.last}).then(function(m){if(m&&m.length){CH.msgs=CH.msgs.concat(m);CH.last=m[m.length-1].id;paintMsgs()}});
      renderApp()},function(x){t.disabled=false;flash(fail(x),'err');renderApp();b.shut()})})}
function chReport(uid,mid){
  var b=chModal('<h3>Report</h3><p class="ad-muted">Tell the owner what is wrong. They will look at it.</p><label class="f">Reason<textarea id="ch-rr" rows="3" maxlength="500" placeholder="What happened?"></textarea></label><p class="ad-msg err" id="ch-re" hidden></p><div class="md-row"><button type="button" class="btn btn-ghost btn-sm" data-x>Cancel</button><button type="button" class="btn btn-solid btn-sm" id="ch-rs">Send report</button></div>');
  b.querySelector('#ch-rs').onclick=function(){var r=b.querySelector('#ch-rr').value.trim();if(!r)return;this.disabled=true;
    uApi('admin_chat_report',{p_user:uid,p_msg:mid||null,p_reason:r}).then(function(){b.shut();flash('Report sent to the owner.');renderApp()},function(x){var e=b.querySelector('#ch-re');e.textContent=fail(x);e.hidden=false;b.querySelector('#ch-rs').disabled=false})}}
function chSettings(){
  var own=rankOf()==='owner';
  var b=chModal('<h3>Chat settings</h3><label class="ch-sw"><input type="checkbox" id="ch-s24"'+(chT24()?' checked':'')+'><span><b>24-hour time</b><i>Turn off to see AM and PM.</i></span></label>'+
    '<label class="ch-sw"><input type="checkbox" id="ch-srr"'+(chRcOn()?' checked':'')+'><span><b>Read receipts</b><i>When off, others cannot see when you read their messages, and you cannot see when they read yours.'+(own?' As owner you still see who read your messages.':'')+'</i></span></label><div class="md-row"><button type="button" class="btn btn-solid btn-sm" data-x>Done</button></div>');
  b.querySelector('#ch-s24').onchange=function(){try{localStorage.setItem('sk_ch_t24',this.checked?'1':'0')}catch(e){}paintMsgs(true);var l=document.getElementById('ch-list');if(l)l.innerHTML=chatList()};
  b.querySelector('#ch-srr').onchange=function(){var on=this.checked;uApi('admin_chat_prefs_set',{p_receipts:on}).then(function(){CH.ov.receipts=on;chRcLoad()},function(x){flash(fail(x),'err');renderApp()})}}
function chReports(){
  var b=chModal('<h3>Reports</h3><div class="ch-fl" id="ch-rl"><p class="ad-muted">Loading…</p></div><div class="md-row"><button type="button" class="btn btn-ghost btn-sm" data-x>Close</button></div>');
  function paint(l){b.querySelector('#ch-rl').innerHTML=(l&&l.length)?l.map(function(r){return '<div class="ch-rp'+(r.status==='closed'?' cl':'')+'"><b>'+esc(r.reporter)+' reported '+esc(r.target)+'</b><span>'+esc(chDay(r.created_at))+', '+esc(chTime(r.created_at))+'</span>'+(r.msg?'<p>&ldquo;'+esc(r.msg)+'&rdquo;</p>':'')+'<p>'+esc(r.reason||'')+'</p>'+(r.status==='closed'?'<i>Closed</i>':'<button type="button" class="btn btn-ghost btn-sm" data-c="'+r.id+'">Mark as done</button>')+'</div>'}).join(''):'<p class="ad-muted">No reports.</p>'}
  function load(){uApi('admin_chat_reports_list').then(paint,function(x){b.querySelector('#ch-rl').innerHTML='<p class="ad-msg err">'+esc(fail(x))+'</p>'})}
  b.addEventListener('click',function(e){var c=e.target.closest('[data-c]');if(c){c.disabled=true;uApi('admin_chat_report_close',{p_id:+c.dataset.c}).then(function(){load();uApi('admin_chat_overview').then(function(o){CH.ov=o;var l=document.getElementById('ch-list');if(l)l.innerHTML=chatList()})})}});load()}
/* photos for chat: smaller picture, kept under the size limit */
function chImg(file,cb,max){max=max||1280;var fr=new FileReader();fr.onload=function(){var im=new Image();im.onload=function(){
  var k=Math.min(1,max/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);
  var x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(im,0,0,c.width,c.height);
  var q=.82,d=c.toDataURL('image/jpeg',q);while(d.length>370000&&q>.35){q-=.1;d=c.toDataURL('image/jpeg',q)}cb(d.length>385000?null:d)};im.onerror=function(){cb(null)};im.src=fr.result};fr.onerror=function(){cb(null)};fr.readAsDataURL(file)}
function chGroupImg(file,cb){var fr=new FileReader();fr.onload=function(){var im=new Image();im.onload=function(){var s=Math.min(im.width,im.height),c=document.createElement('canvas');c.width=c.height=200;c.getContext('2d').drawImage(im,(im.width-s)/2,(im.height-s)/2,s,s,0,0,200,200);cb(c.toDataURL('image/jpeg',.8))};im.onerror=function(){cb(null)};im.src=fr.result};fr.onerror=function(){cb(null)};fr.readAsDataURL(file)}
var REC=null;
function chMic(){
  var er=document.getElementById('ch-err'),fn=document.getElementById('ch-fn'),btn=document.getElementById('ch-mic');
  if(REC){REC.stop();return}
  if(!navigator.mediaDevices||!window.MediaRecorder){er.textContent='Voice notes do not work in this browser.';er.hidden=false;return}
  navigator.mediaDevices.getUserMedia({audio:true}).then(function(st){
    var mr=new MediaRecorder(st,{audioBitsPerSecond:24000}),parts=[],t0=Date.now(),iv,to;
    function stop(){try{mr.stop()}catch(e){}}
    REC={stop:stop};if(btn)btn.classList.add('rec');er.hidden=true;
    iv=setInterval(function(){var f=document.getElementById('ch-fn');if(f){var n=Math.round((Date.now()-t0)/1000);f.textContent='Recording… '+Math.floor(n/60)+':'+('0'+n%60).slice(-2)+' (press the microphone to stop and send)';f.hidden=false}},500);
    to=setTimeout(stop,120000);
    mr.ondataavailable=function(e){if(e.data&&e.data.size)parts.push(e.data)};
    mr.onstop=function(){clearInterval(iv);clearTimeout(to);st.getTracks().forEach(function(t){t.stop()});REC=null;var b2=document.getElementById('ch-mic');if(b2)b2.classList.remove('rec');
      var f=document.getElementById('ch-fn');if(f)f.hidden=true;
      var bl=new Blob(parts,{type:mr.mimeType||'audio/webm'});if(!bl.size)return;
      var e2=document.getElementById('ch-err');
      if(bl.size>1300000){if(e2){e2.textContent='That voice note is too long.';e2.hidden=false}return}
      var fr=new FileReader();fr.onload=function(){CH.att={name:'voice-note.webm',type:bl.type,data:fr.result};var fm=document.getElementById('ch-send');if(fm)fm.requestSubmit()};fr.readAsDataURL(bl)};
    mr.start();
  },function(){er.textContent='The microphone is blocked. Allow it in the browser and try again.';er.hidden=false})}
var CHSZ=[[1920,'Large'],[1280,'Medium'],[800,'Small'],[480,'Tiny']];
function chPreview(max){var file=CH.imgFile,er=document.getElementById('ch-err'),fn=document.getElementById('ch-fn');if(!file||!fn)return;
  chImg(file,function(d){if(!d){er.textContent='That picture could not be used.';er.hidden=false;return}
    er.hidden=true;CH.att={name:file.name.replace(/\.\w+$/,'')+'.jpg',type:'image/jpeg',data:d};
    fn.innerHTML='<div class="ch-pv"><img src="'+esc(d)+'" alt=""><div><b>'+esc(CH.att.name)+'</b><small>'+sizeOf(Math.round(d.length*.75))+'</small><label>Size <select id="ch-sz">'+CHSZ.map(function(z){return '<option value="'+z[0]+'"'+(z[0]===max?' selected':'')+'>'+z[1]+' ('+z[0]+' px)</option>'}).join('')+'</select></label></div><button type="button" class="ch-pvx" data-act="ch-rm" aria-label="Remove">&times;</button></div>';fn.hidden=false},max)}
function chatList(){
  var me=CH.people.filter(function(p){return p.me})[0];
  chStamp();
  var ppl=CH.people.filter(function(p){return !p.me}).sort(function(a,b){return chTime('u',b.id)-chTime('u',a.id)||String(a.name).localeCompare(b.name)}).map(function(p){var d=dmOf(p.id),on=CH.sel&&CH.sel.k==='u'&&CH.sel.id===p.id;
    return '<button type="button" class="ch-i'+(on?' on':'')+'" data-act="ch-open" data-k="u" data-id="'+esc(p.id)+'">'+avatarHtml(p.avatar,p.name)+'<span><b>'+esc(p.name)+' '+vbOf(p.rank)+'</b><i>'+esc(d?d.last_body:RANKN[p.rank])+'</i></span>'+(d&&d.unread>0?'<u>'+d.unread+'</u>':'')+'</button>'}).join('');
  var grp=CH.ov.groups.slice().sort(function(a,b){return chTime('g',b.id)-chTime('g',a.id)}).map(function(g){var on=CH.sel&&CH.sel.k==='g'&&+CH.sel.id===g.id;
    return '<button type="button" class="ch-i'+(on?' on':'')+'" data-act="ch-open" data-k="g" data-id="'+g.id+'">'+chGAv(g)+'<span><b>'+esc(g.name)+'</b><i>'+(g.member?esc(g.last_body||g.members+' members'):'Not a member · '+g.members+' members')+'</i></span>'+(g.unread>0?'<u>'+g.unread+'</u>':'')+'</button>'}).join('');
  return '<h4>People <span><button type="button" class="ad-link" data-act="ch-set">Settings</button>'+(rankOf()==='owner'?' <button type="button" class="ad-link" data-act="ch-reps">Reports'+((CH.ov.reports|0)?' ('+(CH.ov.reports|0)+')':'')+'</button>':'')+'</span></h4>'+(ppl||'<p class="ad-muted">No other admins yet.</p>')+'<h4>Groups <button type="button" class="ad-link" data-act="ch-new">New group</button></h4>'+(grp||'<p class="ad-muted">No groups yet.</p>');
}
function chT24(){try{return localStorage.getItem('sk_ch_t24')!=='0'}catch(e){return true}}
function chTime(d){try{return new Date(d).toLocaleTimeString(chT24()?'en-GB':'en-US',{hour:'2-digit',minute:'2-digit',hour12:!chT24()})}catch(e){return ''}}
function chDay(d){try{var x=new Date(d),n=new Date(),a=new Date(x.getFullYear(),x.getMonth(),x.getDate()),b=new Date(n.getFullYear(),n.getMonth(),n.getDate()),k=Math.round((b-a)/86400000);
  if(k===0)return 'Today';if(k===1)return 'Yesterday';return x.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:x.getFullYear()===n.getFullYear()?undefined:'numeric'})}catch(e){return ''}}
var TK1='<svg viewBox="0 0 16 11" aria-hidden="true"><path d="M2 6l3.5 3.5L13 1.5"/></svg>',TKO='<svg viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4"/></svg>';
function chTicks(m){var r=CH.rc&&CH.rc[m.id],st=r?r.st:1;return '<button type="button" class="ch-tk t'+st+'" data-act="ch-info" data-m="'+m.id+'" aria-label="Message info">'+(st>1?TKO:TK1)+'</button>'}
function chMsg(id){return CH.msgs.filter(function(m){return String(m.id)===String(id)})[0]}
function msgHtmlC(m,grp){
  var mine=CH.people.some(function(p){return p.me&&p.id===m.from_id}),a=m.attach,at='',cls='';
  if(a&&a.data){
    if(/^data:image\//.test(a.data)){cls=' pic';at='<img class="ch-img" data-act="ch-view" data-m="'+m.id+'" src="'+esc(a.data)+'" alt="'+esc(a.name||'')+'">'}
    else if(/^data:audio\//.test(a.data)){cls=' aud';at='<audio class="ch-au" controls preload="metadata" src="'+esc(a.data)+'"></audio>'}
    else at='<a class="ch-file" href="'+esc(a.data)+'" download="'+esc(a.name||'file')+'">'+esc(a.name||'file')+'</a>'}
  var fb='<button type="button" class="ch-fb" data-act="ch-fwd1" data-m="'+m.id+'" aria-label="Forward" title="Forward"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5l7 7-7 7"/><path d="M21 12H9a6 6 0 0 0-6 6v1"/></svg></button>';
  var pl='<div class="ch-m '+(mine?'me':'they')+cls+'" data-mid="'+m.id+'">'+(m.fwd?'<em class="ch-fw">Forwarded</em>':'')+(grp&&!mine?'<b>'+esc(m.name)+'</b>':'')+at+(m.body?'<p>'+esc(m.body)+'</p>':'')+'<time>'+esc(chTime(m.created_at))+(mine?chTicks(m):'')+'</time><button type="button" class="ch-mb" data-act="ch-mm" data-m="'+m.id+'" aria-label="Message options">&#8964;</button></div>';
  return '<div class="ch-r '+(mine?'me':'they')+'">'+(mine?fb+pl:pl+fb)+'</div>';
}
function msgsHtml(list,grp){var out='',last='';list.forEach(function(m){var d=chDay(m.created_at);if(d!==last){last=d;out+='<div class="ch-day"><span>'+esc(d)+'</span></div>'}out+=msgHtmlC(m,grp)});return out}
document.addEventListener('load',function(e){var i=e.target;if(i&&i.classList&&i.classList.contains('ch-img')){var b=document.getElementById('ch-msgs');if(b&&b.__stick)b.scrollTop=b.scrollHeight}},true);
function paintMsgs(keep){
  var box=document.getElementById('ch-msgs');if(!box)return;
  var near=box.scrollHeight-box.scrollTop-box.clientHeight<80;
  box.innerHTML=CH.msgs.length?msgsHtml(CH.msgs,CH.sel&&CH.sel.k==='g'):'<p class="ad-muted ch-empty">No messages yet. Say hello.</p>';
  box.__stick=(!keep||near);if(box.__stick)box.scrollTop=box.scrollHeight;
}
function openChat(k,id){
  CH.mode='';CH.msgs=[];CH.last=0;CH.att=null;CH.mem=[];CH.rc={};
  var g=k==='g'?CH.ov.groups.filter(function(x){return x.id===+id})[0]:null;
  CH.sel={k:k,id:id,read:k==='u'||(g&&g.member)};
  renderApp();
  if(k==='g')uApi('admin_group_members',{p_group:+id}).then(function(m){CH.mem=m||[];if(ui.tab==='chat')renderApp()},function(){});
  if(CH.sel.read)uApi('admin_chat_get',{p_to:k==='u'?id:null,p_group:k==='g'?+id:null,p_after:0}).then(function(m){CH.msgs=m||[];CH.last=CH.msgs.length?CH.msgs[CH.msgs.length-1].id:0;paintMsgs();chRcLoad();uApi('admin_chat_overview').then(function(o){CH.ov=o;var l=document.getElementById('ch-list');if(l)l.innerHTML=chatList()},function(){})},function(e){flash(fail(e),'err')});
}
function chatPane(){
  if(CH.mode==='new'){
    return '<form id="ch-newform" class="ch-pane ch-form"><h3>New group</h3><label class="f">Group name<input type="text" id="ch-gname" maxlength="40" placeholder="For example: Design team"></label><label class="f">Group photo (optional)<input type="file" id="ch-gph" accept="image/*"></label><div id="ch-gpv">'+(CH.gph?'<img class="ch-gpi" src="'+esc(CH.gph)+'" alt="">':'')+'</div>'+
      '<p class="ad-muted">Choose who to add. You can add more people later.</p><div class="ch-pick">'+CH.people.filter(function(p){return !p.me}).map(function(p){return '<label class="vf-chipl"><input type="checkbox" value="'+esc(p.id)+'"><span>'+esc(p.name)+' · '+esc(RANKN[p.rank])+'</span></label>'}).join('')+'</div>'+
      '<p class="ad-msg err" id="ch-err" hidden></p><div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid btn-sm" type="submit">Make group</button><button class="btn btn-ghost btn-sm" type="button" data-act="ch-cancel">Cancel</button></div></form>';
  }
  if(!CH.sel)return '<div class="ch-pane ch-none"><p>Choose a person or a group on the left.</p></div>';
  var s=CH.sel,isG=s.k==='g',g=isG?CH.ov.groups.filter(function(x){return x.id===+s.id})[0]:null;
  if(isG&&!g)return '<div class="ch-pane ch-none"><p>This group is gone.</p></div>';
  var meP=CH.people.filter(function(p){return p.me})[0]||{},creator=isG&&g.created_by===meP.id,owner=rankOf()==='owner';
  var peerId=isG?null:s.id,blk=!isG&&chBlocked(peerId);
  var head='<header class="ch-h">'+(isG?chGAv(g)+'<div><b>'+esc(g.name)+'</b><i>'+g.members+' member'+(g.members===1?'':'s')+'</i></div>':avatarHtml((CH.people.filter(function(p){return p.id===s.id})[0]||{}).avatar,pName(s.id))+'<div><b>'+esc(pName(s.id))+'</b><i>'+(blk?'Blocked':'Direct chat')+'</i></div>')+
    (!isG?'<div class="ch-hb">'+(chPeerRank(peerId)!=='owner'?'<button class="btn btn-ghost btn-sm" type="button" data-act="ch-blk" data-id="'+esc(peerId)+'">'+(blk?'Unblock':'Block')+'</button>':'')+'<button class="btn btn-ghost btn-sm" type="button" data-act="ch-hrep" data-id="'+esc(peerId)+'">Report</button></div>':'')+
    (isG?'<div class="ch-hb">'+((creator||owner)?'<label class="btn btn-ghost btn-sm ch-ph">Photo<input type="file" id="ch-gphoto" accept="image/*" hidden></label>':'')+((creator||owner)?'<button class="btn btn-ghost btn-sm" type="button" data-act="ch-gdel" data-id="'+g.id+'">'+(creator?'Delete group':'Dismiss group')+'</button>':'')+(g.member&&!creator?'<button class="btn btn-ghost btn-sm" type="button" data-act="ch-leave" data-id="'+g.id+'">Leave</button>':'')+'</div>':'')+'</header>';
  var mem='';
  if(isG){
    mem='<div class="ch-mem"><b>Members</b>'+CH.mem.map(function(m){return '<span class="ch-mm">'+esc(m.name)+(m.creator?' <em>creator</em>':'')+((creator||owner)&&!m.creator?' <button type="button" data-act="ch-rm" data-id="'+esc(m.id)+'" title="Remove" aria-label="Remove '+esc(m.name)+'">&times;</button>':'')+'</span>'}).join('')+
      (creator?'<span class="ch-add"><select id="ch-addsel"><option value="">Add someone</option>'+CH.people.filter(function(p){return !p.me&&!CH.mem.some(function(m){return m.id===p.id})}).map(function(p){return '<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>'}).join('')+'</select><button class="btn btn-ghost btn-sm" type="button" data-act="ch-add">Add</button></span>':'')+'</div>';
    if(!g.member)return '<div class="ch-pane">'+head+mem+'<div class="ch-lock"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="9.5" rx="2.4"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg><p>You can see who is in this group, but not what they write. You can read it only if a member adds you.</p></div></div>';
  }
  return '<div class="ch-pane">'+head+mem+'<div class="ch-msgs" id="ch-msgs"></div><form id="ch-send" class="ch-c"><label class="ch-att" title="Photo, audio or file"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11l-8 8a5 5 0 0 1-7-7l8-8a3.5 3.5 0 0 1 5 5l-8 8a2 2 0 0 1-3-3l7-7"/></svg><input type="file" id="ch-file" accept="image/*,audio/*,.pdf,.txt,.zip" hidden></label><button type="button" class="ch-att ch-mic" id="ch-mic" data-act="ch-mic" title="Voice note" aria-label="Voice note"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>'+
    '<textarea id="ch-text" rows="1" maxlength="2000" placeholder="Write a message" aria-label="Message"></textarea><button class="btn btn-solid btn-sm" type="submit">Send</button></form><p class="ch-fn" id="ch-fn" hidden></p><p class="ad-msg err" id="ch-err" hidden></p></div>';
}
function tabChat(){
  var h='<header class="ad-head"><div><h1>Chat</h1><p class="ad-muted">Talk to any admin or the owner, make groups and share files.</p></div></header>';
  if(CH.state==='idle'){CH.state='loading';loadChat();return stateCard(h,'loading')}
  if(CH.state!=='ready')return stateCard(h,CH.state,CH.err,'The chat','ch-refresh');
  setTimeout(function(){paintMsgs();var t=document.getElementById('ch-text');if(t&&!CH.mode)t.focus({preventScroll:true})},0);
  return h+'<div class="ch"><aside class="ch-l" id="ch-list">'+chatList()+'</aside>'+chatPane()+'</div>';
}

/* ---------- IDE entry, loading screen and tips ---------- */
var IDE_OK=false;
function ideEnter(go){
  ask('You are entering the IDE, the editor for your website content. Continue?','Enter the IDE').then(function(ok){
    if(!ok)return;
    var o=document.createElement('div');o.className='ide-load';
    o.innerHTML='<div class="ide-c"><div class="ide-logo"><svg viewBox="0 0 64 64" aria-hidden="true"><path d="M14 14h26v8H22v8h14a14 14 0 0 1 0 28H12v-8h24a6 6 0 0 0 0-12H14z"/></svg></div><h2>SK<span>SkillsKnowledge IDE</span></h2><p id="ide-s">Opening...</p><div class="vf-bar"><i id="ide-b"></i></div><ul class="ide-l" id="ide-l"></ul></div>';
    document.body.appendChild(o);requestAnimationFrame(function(){o.classList.add('on')});
    var steps=['Waking up the editor','Loading your lists','Reading your draft','Preparing the live preview','Almost ready'],t0=Date.now(),T=3600,li=-1;
    var iv=setInterval(function(){
      var p=Math.min(1,(Date.now()-t0)/T),b=document.getElementById('ide-b'),s=document.getElementById('ide-s'),l=document.getElementById('ide-l');
      if(b)b.style.width=(p*100)+'%';
      var want=Math.min(steps.length-1,Math.floor(p*steps.length));
      while(li<want){li++;if(s)s.textContent=steps[li]+'...';if(l){var e=document.createElement('li');e.textContent=steps[li];l.appendChild(e)}}
      if(p>=1){clearInterval(iv);IDE_OK=true;go();o.classList.remove('on');o.classList.add('off');setTimeout(function(){o.remove();if(!tipsSeen('ide'))showTips('ide')},700)}
    },60);
  });
}
/* leaving the IDE: warns when there are unpublished changes, then a short closing screen */
function ideLeave(tab){
  function out(){
    var o=document.createElement('div');o.className='ide-load closing';
    o.innerHTML='<div class="ide-c"><div class="ide-logo"><svg viewBox="0 0 64 64" aria-hidden="true"><path d="M14 14h26v8H22v8h14a14 14 0 0 1 0 28H12v-8h24a6 6 0 0 0 0-12H14z"/></svg></div><h2>SK<span>SkillsKnowledge IDE</span></h2><p>Closing the editor...</p><div class="vf-bar"><i id="ide-cb"></i></div></div>';
    document.body.appendChild(o);requestAnimationFrame(function(){o.classList.add('on');var b=document.getElementById('ide-cb');if(b)b.style.width='100%'});
    setTimeout(function(){LV.sub=tab==='publish'?'publish':'editor';goTab('live');o.classList.remove('on');o.classList.add('off');setTimeout(function(){o.remove()},500)},850);
  }
  if(dirty())ask('Your changes are not published yet, so your website is not updated. They stay saved as a draft in this browser. Press Publish to put them live. Leave the editor now?','Leave anyway').then(function(ok){if(ok)out()});
  else out();
}
function tipsSeen(k){try{return localStorage.getItem('sk_tips_'+k)==='1'}catch(e){return false}}
var TIPS={
  ide:[['The list on the left','Every list of your website is here: skills, projects, journal and more. Pick one to work on it.'],['The editor in the middle','Add, change, hide or reorder items. Press Save to keep a change. Nothing goes live yet.'],['The live preview on the right','See your website with your changes, and the code behind it. Switch the page at the top of the preview.'],['Publish when you are happy','Your changes are saved as a draft in this browser. Publish makes the file that puts them live. A vAdmin sends them for approval instead.']],
  panel:[['The side panel','Open a section to work in it. You only see sections that your rank allows.'],['The top bar','Hide the panel for a full page, change the size, preview the site and watch the bell for news.'],['Chat and requests','Talk to other admins in Chat. Website changes that need approval wait in Requests.'],['Your profile','Add a picture and a short bio, and choose how big the admin page is.']]
};
function showTips(kind){
  var L=TIPS[kind],i=0,o=document.createElement('div');o.className='md-back tips';
  function paint(){o.innerHTML='<div class="md-box tips-box" role="dialog" aria-modal="true" aria-label="Tips"><p class="vf-eye" style="color:var(--muted)">Tip '+(i+1)+' of '+L.length+'</p><h3>'+esc(L[i][0])+'</h3><p>'+esc(L[i][1])+'</p><div class="tips-dots">'+L.map(function(_,k){return '<i'+(k===i?' class="on"':'')+'></i>'}).join('')+'</div><div class="md-row"><button type="button" class="btn btn-ghost btn-sm" data-r="x">Skip</button>'+(i>0?'<button type="button" class="btn btn-ghost btn-sm" data-r="b">Back</button>':'')+'<button type="button" class="btn btn-solid btn-sm" data-r="n">'+(i<L.length-1?'Next':'Done')+'</button></div></div>'}
  o.addEventListener('click',function(e){var r=e.target.dataset&&e.target.dataset.r;if(!r)return;
    if(r==='n'&&i<L.length-1){i++;paint();return}if(r==='b'){i--;paint();return}
    try{localStorage.setItem('sk_tips_'+kind,'1')}catch(x){}o.remove()});
  paint();document.body.appendChild(o);
}

/* ---------- clicks for everything above ---------- */
function teamClick(e){
  if(!e.target.closest('#ch-pop'))chClosePop();
  var t=e.target.closest('[data-act]');if(!t)return;var a=t.dataset.act;
  if(a==='ch-set'){chSettings();return}
  if(a==='ch-reps'){chReports();return}
  if(a==='ch-view'){chView(t.dataset.m);return}
  if(a==='ch-fwd1'){chFwd(t.dataset.m);return}
  if(a==='ch-rm'){CH.att=null;CH.imgFile=null;var f1=document.getElementById('ch-fn'),f2=document.getElementById('ch-file');if(f1){f1.innerHTML='';f1.hidden=true}if(f2)f2.value='';return}
  if(a==='ch-info'){chInfo(t.dataset.m);return}
  if(a==='ch-mic'){chMic();return}
  if(a==='ch-hrep'){chReport(t.dataset.id,null);return}
  if(a==='ch-blk'){var bid=t.dataset.id,on=!chBlocked(bid);ask(on?'Block this person? They will not be able to message you.':'Unblock this person?',on?'Block':'Unblock',on).then(function(ok){if(ok)uApi('admin_chat_block',{p_user:bid,p_on:on}).then(function(){return uApi('admin_chat_overview')}).then(function(o){CH.ov=o;flash(on?'Blocked.':'Unblocked.');renderApp()},function(x){flash(fail(x),'err');renderApp()})});return}
  if(a==='ch-mm'){var mid=t.dataset.m,m=chMsg(mid);if(!m)return;chClosePop();var mine=CH.people.some(function(p){return p.me&&p.id===m.from_id});
    var pop=document.createElement('div');pop.id='ch-pop';pop.className='ch-pop';
    pop.innerHTML='<button type="button" data-p="fwd">Forward</button>'+(mine?'<button type="button" data-p="info">Message info</button>':'<button type="button" data-p="rep">Report</button>')+((mine||rankOf()==='owner')?'<button type="button" data-p="del" class="dng">Delete</button>':'');
    var r=t.getBoundingClientRect();document.body.appendChild(pop);pop.style.top=Math.min(r.bottom+4,innerHeight-120)+'px';pop.style.left=Math.max(8,Math.min(r.left-110,innerWidth-170))+'px';
    pop.addEventListener('click',function(ev){var b=ev.target.closest('[data-p]');if(!b)return;chClosePop();if(b.dataset.p==='fwd')chFwd(mid);else if(b.dataset.p==='info')chInfo(mid);else if(b.dataset.p==='del')chDel(mid);else chReport(m.from_id,m.id)});return}
  if(a==='bell'){bellPanel(t);return}
  if(a==='tips-panel'){showTips('panel');return}
  if(a==='tips-ide'){showTips('ide');return}
  if(a==='ld-refresh'){LD.state='idle';renderApp();return}
  if(a==='pf-size'){VW.z=t.dataset.v;saveView();applyView();renderApp();return}
  if(a==='pf-noav'){PRF.av='';renderApp();return}
  if(a==='rq-refresh'){RQ.state='idle';renderApp();return}
  if(a==='rq-load'){var id=+t.dataset.id;ask('This puts the sent changes into your own saved changes and replaces what you have saved now. Continue?','Load it').then(function(ok){if(!ok)return;
    uApi('admin_request_get',{p_id:id}).then(function(r){var p=r&&r.payload||{};draft.lists=p.lists&&typeof p.lists==='object'?p.lists:{};draft.settings=p.settings&&typeof p.settings==='object'?p.settings:{};save();return uApi('admin_request_decide',{p_id:id,p_ok:true})}).then(function(){RQ.state='idle';flash('Loaded as your saved changes. Check them, then Publish.');renderApp()},function(x){flash(fail(x),'err');renderApp()})});return}
  if(a==='rq-no'){var rid=+t.dataset.id;ask('Do not accept these changes? The sender is told.','Do not accept',true).then(function(ok){if(ok)uApi('admin_request_decide',{p_id:rid,p_ok:false}).then(function(){RQ.state='idle';flash('Marked as not accepted.');renderApp()},function(x){flash(fail(x),'err');renderApp()})});return}
  if(a==='tm-refresh'){TM.state='idle';renderApp();return}
  if(a==='tm-up'){var u=t.dataset.id;ask('Make this vAdmin an S Admin?','Make S Admin').then(function(ok){if(ok)uApi('admin_rank_set',{uid:u,p_rank:'sadmin'}).then(function(){TM.state='idle';flash('Done. They see it the next time they log in.');renderApp()},function(x){flash(fail(x),'err');renderApp()})});return}
  if(a==='tm-kick'){var k=t.dataset.id;ask('Remove this vAdmin? They lose all access at once.','Remove',true).then(function(ok){if(ok)uApi('admin_kick',{uid:k}).then(function(){TM.state='idle';flash('Removed.');renderApp()},function(x){flash(fail(x),'err');renderApp()})});return}
  if(a==='u-del'){var d=t.dataset.id;ask('Delete this person for good? Their account and its data are removed. This cannot be undone.','Delete',true).then(function(ok){if(ok)uApi('admin_delete_user',{uid:d}).then(function(){flash('Deleted.');loadUsers()},function(x){flash(fail(x),'err');renderApp()})});return}
  if(a==='acc-rank'){var rid2=t.dataset.id,rr=t.dataset.r;ask('Change this admin to '+RANKN[rr]+'? Their rights become the default rights of that rank, and they are logged out.','Change rank').then(function(ok){if(ok)uApi('admin_rank_set',{uid:rid2,p_rank:rr}).then(function(){ACC.state='idle';flash('Rank changed.');renderApp()},function(x){flash(fail(x),'err');renderApp()})});return}
  /* chat */
  if(a==='ch-refresh'){CH.state='idle';renderApp();return}
  if(a==='ch-open'){openChat(t.dataset.k,t.dataset.id);return}
  if(a==='ch-new'){CH.mode='new';CH.sel=null;renderApp();return}
  if(a==='ch-cancel'){CH.mode='';renderApp();return}
  if(a==='ch-add'){var sel=document.getElementById('ch-addsel');if(!sel||!sel.value)return;uApi('admin_group_add',{p_group:+CH.sel.id,p_user:sel.value}).then(function(){return uApi('admin_group_members',{p_group:+CH.sel.id})}).then(function(m){CH.mem=m||[];return uApi('admin_chat_overview')}).then(function(o){CH.ov=o;renderApp()},function(x){flash(fail(x),'err');renderApp()});return}
  if(a==='ch-rm'){var uid=t.dataset.id;uApi('admin_group_remove',{p_group:+CH.sel.id,p_user:uid}).then(function(){return Promise.all([uApi('admin_group_members',{p_group:+CH.sel.id}),uApi('admin_chat_overview')])}).then(function(r){CH.mem=r[0]||[];CH.ov=r[1];renderApp()},function(x){flash(fail(x),'err');renderApp()});return}
  if(a==='ch-leave'){var lg=+t.dataset.id,me=CH.people.filter(function(p){return p.me})[0];ask('Leave this group? You will not see its messages any more.','Leave',true).then(function(ok){if(ok)uApi('admin_group_remove',{p_group:lg,p_user:me.id}).then(function(){CH.sel=null;return uApi('admin_chat_overview')}).then(function(o){CH.ov=o;renderApp()},function(x){flash(fail(x),'err');renderApp()})});return}
  if(a==='ch-gdel'){var dg=+t.dataset.id;ask('Delete this group and all its messages for everyone?','Delete group',true).then(function(ok){if(ok)uApi('admin_group_delete',{p_group:dg}).then(function(){CH.sel=null;return uApi('admin_chat_overview')}).then(function(o){CH.ov=o;renderApp()},function(x){flash(fail(x),'err');renderApp()})});return}
}
function teamSubmit(e){
  var f=e.target;
  if(f.id==='pf-form'){e.preventDefault();var er=document.getElementById('pf-err');er.hidden=true;
    var av=PRF.av!==undefined?PRF.av:(PRF.d&&PRF.d.avatar)||'';
    uApi('admin_profile_set',{p_username:document.getElementById('pf-user').value,p_bio:document.getElementById('pf-bio').value,p_avatar:av}).then(function(){PRF.state='idle';PRF.av=undefined;flash('Profile saved.');renderApp()},function(x){er.textContent=fail(x);er.hidden=false});return}
  if(f.id==='ch-newform'){e.preventDefault();var ce=document.getElementById('ch-err');ce.hidden=true;
    var ids=[].map.call(f.querySelectorAll('.ch-pick input:checked'),function(i){return i.value});
    uApi('admin_group_create',{p_name:document.getElementById('ch-gname').value,p_members:ids}).then(function(gid){CH.mode='';var ph=CH.gph;CH.gph=null;
      return (ph?uApi('admin_group_photo_set',{p_group:+gid,p_photo:ph}).catch(function(){}):Promise.resolve()).then(function(){return uApi('admin_chat_overview')}).then(function(o){CH.ov=o;openChat('g',String(gid))})},function(x){ce.textContent=fail(x);ce.hidden=false});return}
  if(f.id==='ch-send'){e.preventDefault();var tx=document.getElementById('ch-text'),se=document.getElementById('ch-err');se.hidden=true;
    var body=tx.value.trim();if(!body&&!CH.att)return;
    var s=CH.sel;uApi('admin_chat_send',{p_to:s.k==='u'?s.id:null,p_group:s.k==='g'?+s.id:null,p_body:body,p_attach:CH.att}).then(function(){tx.value='';CH.att=null;var fn=document.getElementById('ch-fn');if(fn){fn.innerHTML='';fn.hidden=true}CH.imgFile=null;var fi=document.getElementById('ch-file');if(fi)fi.value='';
      return uApi('admin_chat_get',{p_to:s.k==='u'?s.id:null,p_group:s.k==='g'?+s.id:null,p_after:CH.last})}).then(function(m){if(m&&m.length){CH.msgs=CH.msgs.concat(m);CH.last=m[m.length-1].id}paintMsgs();chRcLoad()},function(x){se.textContent=fail(x);se.hidden=false});return}
}
function teamChange(e){
  var f=e.target;
  if(f.id==='pf-file'&&f.files&&f.files[0]){shrink(f.files[0],function(u){if(!u){flash('That picture could not be read.','err');renderApp();return}PRF.av=u;renderApp()});return}
  if(f.id==='ch-sz'){chPreview(+f.value);return}
  if(f.id==='ch-gph'&&f.files&&f.files[0]){chGroupImg(f.files[0],function(u){CH.gph=u;var pv=document.getElementById('ch-gpv');if(pv)pv.innerHTML=u?'<img class="ch-gpi" src="'+esc(u)+'" alt="">':''});return}
  if(f.id==='ch-gphoto'&&f.files&&f.files[0]&&CH.sel&&CH.sel.k==='g'){chGroupImg(f.files[0],function(u){if(!u)return;uApi('admin_group_photo_set',{p_group:+CH.sel.id,p_photo:u}).then(function(){return uApi('admin_chat_overview')}).then(function(o){CH.ov=o;flash('Group photo changed.');renderApp()},function(x){flash(fail(x),'err');renderApp()})});return}
  if(f.id==='ch-file'&&f.files&&f.files[0]){var file=f.files[0],er=document.getElementById('ch-err'),fn=document.getElementById('ch-fn');
    function got(d,nm,ty,sz){CH.att={name:nm.slice(0,80),type:ty,data:d};er.hidden=true;fn.textContent='Attached: '+nm+' ('+sizeOf(sz)+')';fn.hidden=false}
    if(/^image\//.test(file.type)){CH.imgFile=file;chPreview(1280);return}
    var lim=/^audio\//.test(file.type)?1300000:260000;
    if(file.size>lim){er.textContent='That file is too big. Choose one under '+sizeOf(lim)+'.';er.hidden=false;f.value='';return}
    var fr=new FileReader();fr.onload=function(){got(fr.result,file.name,file.type,file.size)};fr.readAsDataURL(file)}
}
app.addEventListener('click',teamClick);acts.addEventListener('click',teamClick);
app.addEventListener('submit',teamSubmit);app.addEventListener('change',teamChange);
app.addEventListener('keydown',function(e){if(e.target.id==='ch-text'&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();var f=document.getElementById('ch-send');if(f)f.requestSubmit()}});

/* ---------- Uploads: project slots shown on the website (saved in the live key "uploads") ---------- */
var UP={draft:null,open:{},busy:'',pg:'all',sold:null};
function upSoldLoad(){if(UP.soldBusy)return;UP.soldBusy=1;uApi('admin_sold_list').then(function(r){UP.sold=Array.isArray(r)?r:[];UP.soldBusy=0;if(document.getElementById('up-status')||document.querySelector('.up-tabs'))renderApp()},function(){UP.sold=[];UP.soldBusy=0})}
function upSoldOf(id){var a=UP.sold||[];for(var i=0;i<a.length;i++)if(a[i].slot_id===id)return a[i];return null}
function upIsSold(s){return !!upSoldOf(s.id)&&!s.keep}
var UP_PAGES=[['home','Home and Portfolio'],['graphics','Graphics page'],['video','Video page'],['code','Code page']];
var UP_POS=[['tl','Top left'],['tc','Top middle'],['tr','Top right'],['ml','Middle left'],['mc','Centre'],['mr','Middle right'],['bl','Bottom left'],['bc','Bottom middle'],['br','Bottom right']];
var UP_SW=[[25,'25% (one quarter)'],[33,'33% (one third)'],[50,'50% (half)'],[66,'66% (two thirds)'],[75,'75% (three quarters)'],[100,'100% (full width)']];
var UP_DOT=[['','No dot','#9a9aa5'],['green','Green','#1fb58f'],['red','Red','#ef4444'],['grey','Grey','#8a8f98'],['yellow','Yellow','#f5b800']];
function upDef(){return {v:1,cfg:{cardStyle:'classic',rowH:190,gap:16,hoverMode:'pop',hoverScale:1.25,hoverShow:{title:true,text:true,tags:true,buttons:true},previewFit:'contain',previewRatio:'16/10',previewLayout:'side',labelPulse:true,wm:{on:false,img:'',pos:'br',size:18,op:60}},slots:[]}}
function upNorm(d){var D=upDef(),o=d&&d.slots?JSON.parse(JSON.stringify(d)):D;o.cfg=Object.assign(D.cfg,o.cfg||{});o.cfg.hoverShow=Object.assign(D.cfg.hoverShow,o.cfg.hoverShow||{});o.cfg.wm=Object.assign(D.cfg.wm,o.cfg.wm||{});return o}
function upPub(){return upNorm(LV.d&&LV.d.uploads)}
function upLs(){try{var v=localStorage.getItem('sk_up_draft');return v?JSON.parse(v):null}catch(e){return null}}
function upStore(){try{if(UP.draft)localStorage.setItem('sk_up_draft',JSON.stringify(UP.draft))}catch(e){}}
function upGet(){if(!UP.draft){var l=upLs();UP.draft=upNorm(l&&l.slots?l:LV.d&&LV.d.uploads)}return UP.draft}
function upId(){var s='u',c='abcdefghijklmnopqrstuvwxyz0123456789';for(var i=0;i<5;i++)s+=c.charAt(Math.floor(Math.random()*c.length));return s}
function upSw(s){return +s.sw||Math.min(100,Math.max(25,(+s.w||1)*25))}
function upDotPick(s){
  var cur=s.labelDot||'';
  return '<select data-dd data-up="labelDot" aria-label="Small label on the card">'+UP_DOT.map(function(o){return '<option value="'+o[0]+'" data-dot="'+(o[0]?o[2]:'')+'"'+(o[0]===cur?' selected':'')+'>'+o[1]+'</option>'}).join('')+'</select>'}
function upNew(o){return Object.assign({id:upId(),page:UP.pg==='all'?'home':UP.pg,on:true,title:'New project',text:'',more:'',tags:'',label:'',labelDot:'',year:'',img:'',bg:'',sw:33,h:2,hoverMode:'',hoverScale:'',buyOn:false,buyText:'Buy',price:0,viewOn:true,viewText:'View',deliver:''},o||{})}
function upSel(id,opts,val){return '<select data-up="'+id+'">'+opts.map(function(o){return '<option value="'+o[0]+'"'+(String(o[0])===String(val)?' selected':'')+'>'+esc(o[1])+'</option>'}).join('')+'</select>'}
function upFindIn(d,id){for(var i=0;i<d.slots.length;i++)if(d.slots[i].id===id)return i;return -1}
function upFind(id){return upFindIn(upGet(),id)}
function upCan(v){if(v&&typeof v==='object'){if(Array.isArray(v))return v.map(upCan);var o={};Object.keys(v).sort().forEach(function(k){var x=v[k];if(x===''||x==null)return;o[k]=upCan(x)});return o}return v==null?'':String(v)}
function upEq(a,b){return JSON.stringify(upCan(a))===JSON.stringify(upCan(b))}
function upSlotState(s,pub){var i=upFindIn(pub,s.id);if(i<0)return 'new';return upEq(pub.slots[i],s)?'ok':'edit'}
function upCfgDirty(pub){return !upEq(upGet().cfg,pub.cfg)}
function upOrderDirty(pub){var d=upGet(),pi=pub.slots.map(function(x){return x.id}),di=d.slots.map(function(x){return x.id});var a=pi.filter(function(x){return di.indexOf(x)>-1}),b=di.filter(function(x){return pi.indexOf(x)>-1});return a.join()!==b.join()}
/* live preview beside the card editor: the real website page in a frame, fed with the draft */
var UP_FILE={home:'index.html',graphics:'graphics.html',video:'video.html',code:'code.html'},upPvT=0;
function upPvSync(force){
  var on=ui.tab==='uploads'&&LV.state==='ready'&&Object.keys(UP.open).some(function(k){return UP.open[k]});
  document.body.classList.toggle('up-split',on);var e=document.getElementById('up-pv');
  if(!on){if(e)e.hidden=true;return}
  if(!e){e=document.createElement('aside');e.id='up-pv';e.innerHTML='<div class="up-rw" id="up-rw" title="Drag to make the panel wider or narrower"></div><div class="up-pvm" id="up-pvm"></div><div class="up-rs" id="up-rs" title="Drag to give more room to the map or the live site"></div><div class="up-pvb"><span>The real website, live</span><button type="button" class="ad-link" data-act="up-pvr">Reload</button></div><iframe id="up-pvf" title="Live preview of the website"></iframe>';document.body.appendChild(e)}
  e.hidden=false;
  var d=upGet(),sid=Object.keys(UP.open).filter(function(k){return UP.open[k]})[0],i=upFind(sid),pg=i>-1?d.slots[i].page:'home';
  var mini=d.slots.filter(function(x){return x.page===pg&&x.on!==false}).map(function(x){return '<i class="'+(x.id===sid?'me':'')+'" style="grid-column:span '+Math.round(upSw(x)/100*12)+';grid-row:span '+(x.h||1)+'" title="'+esc(x.title)+'">'+esc(x.title)+'</i>'}).join('');
  document.getElementById('up-pvm').innerHTML='<div class="up-mini">'+mini+'</div>';
  var f=document.getElementById('up-pvf');
  var send=function(){try{f.contentWindow.postMessage({t:'sk-up-draft',d:upGet()},'*')}catch(x){}};
  if(f.dataset.pg!==pg||force){f.dataset.pg=pg;f.onload=function(){setTimeout(send,300)};f.src=(window.SK_SITE||SITE||'')+(UP_FILE[pg]||'index.html')+'?up-preview=1'}
  else{clearTimeout(upPvT);upPvT=setTimeout(send,150)}
}

/* drop-down lists in the admin look: the browser list is replaced by a styled one (the select itself keeps working and fires its normal events) */
(function(){
  var dd=null,cur=null,idx=-1;
  function close(){if(dd){dd.remove();dd=null}cur=null;document.removeEventListener('mousedown',out,true);document.removeEventListener('keydown',key,true)}
  function out(e){if(dd&&!dd.contains(e.target)&&e.target!==cur)close()}
  function pick(i){var o=cur.options[i];if(!o||o.disabled)return;var s=cur;close();if(s.selectedIndex!==i){s.selectedIndex=i;s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}))}s.focus()}
  function mark(n){var b=dd.querySelectorAll('button');if(!b.length)return;idx=Math.max(0,Math.min(b.length-1,n));[].forEach.call(b,function(x,k){x.classList.toggle('hv',k===idx)});b[idx].scrollIntoView({block:'nearest'})}
  function key(e){
    if(!dd)return;
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();var s=cur;close();s.focus()}
    else if(e.key==='ArrowDown'){e.preventDefault();mark(idx+1)}
    else if(e.key==='ArrowUp'){e.preventDefault();mark(idx-1)}
    else if(e.key==='Enter'||e.key===' '){e.preventDefault();pick(idx)}
    else if(e.key==='Tab')close();
  }
  function open(sel){
    if(dd&&cur===sel){close();return}
    close();cur=sel;
    dd=document.createElement('div');dd.className='sk-dd';dd.setAttribute('role','listbox');
    var h='';[].forEach.call(sel.options,function(o,i){h+='<button type="button" role="option" data-i="'+i+'"'+(o.disabled?' disabled style="opacity:.45"':'')+(o.selected?' class="on" aria-selected="true"':'')+'>'+esc(o.textContent)+'</button>'});
    dd.innerHTML=h;document.body.appendChild(dd);
    var r=sel.getBoundingClientRect(),H=dd.offsetHeight,below=window.innerHeight-r.bottom;
    dd.style.minWidth=Math.max(r.width,160)+'px';dd.style.left=Math.max(8,Math.min(r.left,window.innerWidth-dd.offsetWidth-8))+'px';
    dd.style.top=(below>=Math.min(H,220)+10?r.bottom+6:Math.max(8,r.top-H-6))+'px';
    dd.addEventListener('mousedown',function(e){e.preventDefault()});
    dd.addEventListener('click',function(e){var b=e.target.closest('button');if(b)pick(+b.getAttribute('data-i'))});
    idx=sel.selectedIndex;mark(idx);
    document.addEventListener('mousedown',out,true);document.addEventListener('keydown',key,true);
  }
  document.addEventListener('mousedown',function(e){
    var s=e.target.closest&&e.target.closest('select');
    if(!s||s.disabled||s.multiple||s.size>1||s.hasAttribute('data-native'))return;
    e.preventDefault();s.focus();open(s);
  },true);
  document.addEventListener('keydown',function(e){
    var s=e.target;if(dd||!s||s.tagName!=='SELECT'||s.multiple||s.hasAttribute('data-native'))return;
    if(e.key==='Enter'||e.key===' '||(e.altKey&&e.key==='ArrowDown')){e.preventDefault();open(s)}
  });
  window.addEventListener('resize',close);window.addEventListener('scroll',function(e){if(dd&&!dd.contains(e.target))close()},true);
})();

/* ---------------- files customers receive (stored in Cloudflare R2 through the sk-download function) ---------------- */
var DL={pc:null};
function dlBox(scope,ref,folder){return '<div class="dl-box" data-dl="'+esc(scope)+'|'+esc(ref)+'" data-fold="'+esc(folder||'')+'"><p class="ad-muted">Loading…</p></div>'}
function upFolder(s){var pg=(PAGES.filter(function(x){return x[0]===s.page})[0]||[s.page,s.page==='home'?'Home':String(s.page||'')])[1].replace(/\s*page$/i,''),tg=String(s.tags||'').split(',')[0].trim()||'General';return pg+'-'+tg+'/'+(String(s.title||'Project').trim()||'Project')}
function dlPost(body){var S=window.skUser,C=window.SK_CFG||{};return S.token().then(function(t){if(!t)throw new Error('Please log in again.');
  return fetch(String(C.url||'').replace(/\/+$/,'')+'/functions/v1/sk-download',{method:'POST',headers:{apikey:C.anon,Authorization:'Bearer '+t,'Content-Type':'application/json'},body:JSON.stringify(body)}).then(function(r){return r.json().catch(function(){return {}}).then(function(j){if(!r.ok)throw new Error(j.error||('Error '+r.status));return j})})})}
function dlDraw(box,list,st){
  var sc=box.dataset.dl.split('|');
  box.innerHTML=(list.length?'<ul class="dl-l">'+list.map(function(f){return '<li><span>'+esc(f.name)+(f.kind==='exact'?' <em class="dl-ex">original</em>':'')+'</span><small>'+fsize(f.size)+'</small><button type="button" class="ad-link" data-dl-del="'+f.id+'">Remove</button></li>'}).join('')+'</ul>':'<p class="ad-muted">No files yet.</p>')+
    '<div class="dl-add"><label class="btn btn-ghost btn-sm">Add files<input type="file" multiple hidden data-dl-file></label><span class="dl-st" role="status">'+esc(st||'')+'</span></div>';
}
function dlLoad(box){
  var sc=box.dataset.dl.split('|');
  return uApi('admin_files_list',{p_scope:sc[0],p_ref:sc[1]}).then(function(l){dlDraw(box,l||[])},function(er){box.innerHTML='<p class="ad-muted">'+esc(er.status===404?'Run supabase-update98.sql in Supabase first.':(er.message||'Could not load.'))+'</p>'});
}
function dlItems(el){
  var id=+el.dataset.oi;
  uApi('admin_order_items',{p_order:id}).then(function(ids){
    var sl=(upPub().slots||[]),nm=function(i){var s=sl.filter(function(x){return x.id===i})[0];return s?s.title:i};
    el.textContent=(ids&&ids.length)?ids.map(nm).join(', '):'not recorded for this order';
  },function(){el.textContent='unknown'});
}
function dlScan(){
  [].forEach.call(document.querySelectorAll('.dl-box:not([data-ok])'),function(b){b.dataset.ok='1';dlLoad(b)});
  [].forEach.call(document.querySelectorAll('.dl-items:not([data-ok])'),function(b){b.dataset.ok='1';dlItems(b)});
}
function dlPut(url,file,onp){return new Promise(function(res,rej){var x=new XMLHttpRequest();x.open('PUT',url);x.upload.onprogress=function(e){if(e.lengthComputable)onp(Math.round(e.loaded/e.total*100))};x.onload=function(){x.status<300?res():rej(new Error('Upload failed ('+x.status+'). Check the R2 CORS setting.'))};x.onerror=function(){rej(new Error('Upload blocked. Add this admin address to the R2 bucket CORS list.'))};x.send(file)})}
/* "Exact" delivery: the untouched picture (no crop, no watermark) goes to R2 so the customer gets it in full quality */
function dlStoreOriginal(s,file){
  lvNote('Storing the original picture in Cloudflare… keep this page open.');
  uApi('admin_exact_clear',{p_ref:s.id}).then(function(old){return Promise.all((old||[]).map(function(p){return dlPost({a:'del',path:p}).catch(function(){})}))}).then(function(){
    return dlPost({a:'put',scope:'project',ref:s.id,name:file.name,size:file.size,folder:upFolder(s)})
  }).then(function(r){return dlPut(r.put_url,file,function(p){lvNote('Storing the original: '+p+'%')}).then(function(){return uApi('admin_file_add',{p_scope:'project',p_ref:s.id,p_path:r.path,p_name:file.name,p_size:file.size,p_kind:'exact'})})})
  .then(function(){lvNote('Original stored. Customers get this exact file.');[].forEach.call(document.querySelectorAll('.dl-box[data-dl="project|'+s.id+'"]'),function(b){dlLoad(b)})},function(er){lvNote((er&&er.message)||'Could not store the original.',true)});
}
document.addEventListener('change',function(e){
  var inp=e.target;if(!inp.matches||!inp.matches('input[data-dl-file]'))return;
  var box=inp.closest('.dl-box'),sc=box.dataset.dl.split('|'),files=[].slice.call(inp.files||[]);inp.value='';if(!files.length)return;
  var st=box.querySelector('.dl-st'),say=function(t){if(st)st.textContent=t},i=0;
  function next(){
    if(i>=files.length){dlLoad(box);return}
    var f=files[i++];say('Uploading '+i+' of '+files.length+' ('+f.name+')…');
    dlPost({a:'put',scope:sc[0],ref:sc[1],name:f.name,size:f.size,folder:box.dataset.fold||''}).then(function(r){
      return dlPut(r.put_url,f,function(p){say('Uploading '+i+' of '+files.length+': '+p+'%')}).then(function(){return uApi('admin_file_add',{p_scope:sc[0],p_ref:sc[1],p_path:r.path,p_name:f.name,p_size:f.size})})
    }).then(next,function(er){say(er.message||'Upload failed.');flash(er.message||'Upload failed.','err')});
  }
  next();
});
document.addEventListener('click',function(e){
  var b=e.target.closest&&e.target.closest('[data-dl-del]');if(!b)return;
  var box=b.closest('.dl-box');
  ask('Remove this file? Customers will no longer get it.','Remove',true).then(function(ok){if(!ok)return;
    uApi('admin_file_del',{p_id:+b.dataset.dlDel}).then(function(p){return p?dlPost({a:'del',path:p}).catch(function(){}):null}).then(function(){dlLoad(box)},function(er){flash(er.message||'Could not remove.','err')})});
});
/* drag handles: the line between map and live site (height), the left edge of the panel (width); sizes are remembered */
(function(){
  var K='sk_up_pv',S={};try{S=JSON.parse(localStorage.getItem(K)||'{}')||{}}catch(x){}
  function apply(){if(S.h)document.documentElement.style.setProperty('--pvh',S.h+'px');if(S.w)document.documentElement.style.setProperty('--pvw',S.w+'px')}
  function save(){try{localStorage.setItem(K,JSON.stringify(S))}catch(x){}}
  apply();
  document.addEventListener('pointerdown',function(e){
    var t=e.target.closest&&e.target.closest('#up-rs,#up-rw');if(!t)return;e.preventDefault();
    var pv=document.getElementById('up-pv'),f=document.getElementById('up-pvf'),vert=t.id==='up-rs',m=document.getElementById('up-pvm');
    var sx=e.clientX,sy=e.clientY,sh=m.getBoundingClientRect().height,sw=pv.getBoundingClientRect().width;
    if(f)f.style.pointerEvents='none';document.body.classList.add('up-drag');
    function mv(ev){
      if(vert){S.h=Math.max(70,Math.min(window.innerHeight-260,Math.round(sh+ev.clientY-sy)))}
      else{S.w=Math.max(320,Math.min(window.innerWidth*.7,Math.round(sw+sx-ev.clientX)))}
      apply()}
    function up(){document.removeEventListener('pointermove',mv);document.removeEventListener('pointerup',up);if(f)f.style.pointerEvents='';document.body.classList.remove('up-drag');save()}
    document.addEventListener('pointermove',mv);document.addEventListener('pointerup',up);
  });
})();
window.addEventListener('message',function(e){if(e.data&&e.data.t==='sk-up-ready'){var f=document.getElementById('up-pvf');if(f&&e.source===f.contentWindow)try{f.contentWindow.postMessage({t:'sk-up-draft',d:upGet()},'*')}catch(x){}}});
function upMark(){upStore();upPvSync();var b=document.getElementById('up-status');if(b)b.outerHTML=upStatus();upDim()}
function upDim(){var pub=upPub(),d=upGet();[].forEach.call(document.querySelectorAll('[data-act="up-savecard"]'),function(x){var sl=d.slots.filter(function(q){return String(q.id)===x.dataset.id})[0];x.disabled=!!sl&&upSlotState(sl,pub)==='ok'});[].forEach.call(document.querySelectorAll('[data-act="up-savecfg"]'),function(x){x.disabled=!upCfgDirty(pub)})}
function upStatus(){
  var pub=upPub(),d=upGet(),bad=d.slots.filter(function(s){return upSlotState(s,pub)!=='ok'}).map(function(s){return (s.title||'Untitled')+(upSlotState(s,pub)==='new'?' (new)':'')});
  var more=[];if(upCfgDirty(pub))more.push('card settings');if(upOrderDirty(pub))more.push('card order');
  var all=bad.concat(more);
  if(!all.length)return '<p class="ad-msg ok" id="up-status">Everything is published. Visitors see exactly what is shown here.</p>';
  return '<div class="ad-msg warn up-pend" id="up-status"><b>Not published yet</b> (saved as a draft in this browser): '+all.map(esc).join(', ')+'.<span class="ad-muted"> Open the card and press <b>Save and publish</b> inside it.</span>'+(upCfgDirty(pub)?' <button class="btn btn-ghost btn-sm" type="button" data-act="up-savecfg">Publish the settings</button>':'')+(upOrderDirty(pub)?' <button class="btn btn-ghost btn-sm" type="button" data-act="up-saveord">Publish the new order</button>':'')+'</div>';
}
function upWmFields(w,ctx){
  return '<div class="up-g2"><label>Watermark picture<span class="up-wmrow"><span class="up-th" style="'+(w.img?'background-image:url('+esc(w.img)+');background-color:#555;background-size:contain;background-repeat:no-repeat':'')+'"></span><span class="ad-btns" style="justify-content:flex-start"><label class="btn btn-ghost up-file">Upload picture<input type="file" accept="image/*" data-up-wmf="'+ctx+'" hidden></label>'+(w.img?'<button class="btn btn-ghost" type="button" data-act="up-wmrm" data-id="'+ctx+'">Use the SK logo</button>':'')+'</span></span></label>'+
   '<label class="up-ck">Switch the watermark on by default<input type="checkbox" data-upw="on"'+(w.on?' checked':'')+'></label></div>'+
   '<div class="up-g4"><label>Position<span><select data-upw="pos">'+UP_POS.map(function(p){return '<option value="'+p[0]+'"'+(w.pos===p[0]?' selected':'')+'>'+p[1]+'</option>'}).join('')+'</select></span></label>'+
   '<label>Size (% of picture width)<input type="number" min="5" max="60" data-upw="size" value="'+w.size+'"></label>'+
   '<label>Brightness (100 = full)<input type="number" min="5" max="100" data-upw="op" value="'+w.op+'"></label><span></span></div>';
}
function upSlot(s,i,n,pub){
  var op=UP.open[s.id],pg=lvPageName(s.page),st=upSlotState(s,pub),sw=upSw(s);for(var k=0;k<UP_PAGES.length;k++)if(UP_PAGES[k][0]===s.page)pg=UP_PAGES[k][1];
  var sd=upIsSold(s)?upSoldOf(s.id):null,chip=sd?'<span class="up-chip sold"><i class="up-rd"></i>Bought'+(sd.order_id?' · order #'+sd.order_id:'')+(sd.sold_at?' · '+new Date(sd.sold_at).toLocaleDateString():'')+' · hidden from the website</span>':st==='ok'?'<span class="up-chip ok">Published</span>':st==='new'?'<span class="up-chip warn">New · not published</span>':'<span class="up-chip warn">Not published</span>';
  var h='<div class="ad-card up-slot'+(sd?' up-sold':'')+(op?' up-open':'')+(s.on===false?' up-off':'')+'" data-slot="'+s.id+'"><div class="up-sh"><div class="up-th" style="'+(s.img?'background-image:url('+esc(s.img)+')':'')+'"></div><div class="up-st"><b>'+esc(s.title||'Untitled')+'</b><span class="ad-muted">'+esc(pg)+' · '+sw+'% × '+(s.h||1)+(s.buyOn&&+s.price>0?' · PKR '+Math.round(+s.price):'')+(s.on===false?' · hidden':'')+'</span>'+chip+'</div>'+
   '<div class="up-sb">'+(sd?'<button class="btn btn-solid" type="button" data-act="up-resell" data-id="'+s.id+'">Publish again</button>':'')+'<button class="btn btn-ghost" type="button" data-act="up-mv" data-id="'+s.id+'" data-d="-1"'+(i===0?' disabled':'')+' aria-label="Move up">↑</button><button class="btn btn-ghost" type="button" data-act="up-mv" data-id="'+s.id+'" data-d="1"'+(i===n-1?' disabled':'')+' aria-label="Move down">↓</button><button class="btn btn-solid" type="button" data-act="up-tg" data-id="'+s.id+'">'+(op?'Close':'Edit')+'</button></div></div>';
  if(op){
    var w=s.wm?s.wm:null;
    h+='<div class="up-body">'+
     '<div class="up-g4"><label>Page<span>'+upSel('page',UP_PAGES,s.page)+'</span></label><label>Visible<span>'+upSel('on',[[1,'Shown'],[0,'Hidden']],s.on===false?0:1)+'</span></label><label>Width on the page<span>'+upSel('sw',UP_SW,sw)+'</span></label><label>Height (rows)<span>'+upSel('h',[1,2,3,4].map(function(n){return [n,n+(n===1?' row':' rows')]}),s.h||1)+'</span></label></div>'+
     '<label>Title<input type="text" data-up="title" value="'+esc(s.title)+'" maxlength="160"></label>'+
     '<label>Short text (shown on the card hover)<textarea data-up="text" rows="2" maxlength="500">'+esc(s.text)+'</textarea></label>'+
     '<label>Detailed text (shown in the View window)<textarea data-up="more" rows="4" maxlength="3000">'+esc(s.more)+'</textarea></label>'+
     emPanel(s)+
     '<div class="up-hds"><b>Headings in the View window</b><span class="ad-muted">Turn each heading on or off, rename it, and choose its size (H1 biggest to H6 smallest).</span>'+
      '<div class="up-g4"><label>"About" heading<span>'+upSel('hAon',[[1,'Shown'],[0,'Hidden']],s.hAon==='0'?0:1)+'</span></label><label>Heading text<input type="text" data-up="hAt" maxlength="60" value="'+esc(s.hAt==null?'About this project':s.hAt)+'"></label><label>Size<span>'+upSel('hAl',[2,3,4,5,6].concat([1]).sort().map(function(n){return [n,'H'+n]}),s.hAl||3)+'</span></label><span></span></div>'+
      '<div class="up-g4"><label>"Details" heading<span>'+upSel('hMon',[[1,'Shown'],[0,'Hidden']],s.hMon==='0'?0:1)+'</span></label><label>Heading text<input type="text" data-up="hMt" maxlength="60" value="'+esc(s.hMt==null?'Details':s.hMt)+'"></label><label>Size<span>'+upSel('hMl',[1,2,3,4,5,6].map(function(n){return [n,'H'+n]}),s.hMl||3)+'</span></label><span></span></div>'+
      '<span class="ad-muted">Your own headings inside the detailed text: put the cursor on a line and press a button, or start a line with # (H1) to ###### (H6).</span>'+
      '<div class="ad-btns" style="justify-content:flex-start">'+[1,2,3,4,5,6].map(function(n){return '<button type="button" class="btn btn-ghost btn-sm" data-act="up-hd" data-id="'+s.id+'" data-l="'+n+'">H'+n+'</button>'}).join('')+'</div></div>'+
     upCatFields(s)+
     '<div class="up-g3"><label>Tags (comma between)<span class="up-lbl"><input type="text" data-up="tags" value="'+esc(s.tags)+'" maxlength="120" placeholder="Logo, Branding"><input type="color" data-up="tagCol" title="Tag colour (border, soft fill and text)" value="'+esc(/^#[0-9a-f]{6}$/i.test(s.tagCol||'')?s.tagCol:'#111111')+'" class="up-sw"></span></label><label>Year<input type="text" data-up="year" value="'+esc(s.year||'')+'" maxlength="12" placeholder="2026"></label><label>Small label on the card<span class="up-lbl up-lbl2">'+upDotPick(s)+'<input type="text" data-up="label" value="'+esc(s.label)+'" maxlength="30" placeholder="ledger.app"><button type="button" class="up-pt'+(s.labelPulse!==false?' on':'')+'" data-act="up-pulse" data-id="'+s.id+'" title="Dot animation on or off" aria-pressed="'+(s.labelPulse!==false)+'">'+(s.labelPulse!==false?'Pulse on':'Pulse off')+'</button></span></label></div>'+
     '<div class="up-img"><div class="up-thw"><div class="up-th big" style="'+(s.img?'background-image:url('+esc(s.img)+')':'')+'"></div></div></div><div class="up-imf"><label>Picture link<input type="text" data-up="img" value="'+esc(s.img)+'" placeholder="https://..."></label>'+
       '<div class="up-brow"><label class="btn btn-ghost up-file">Upload a picture<input type="file" accept="image/*" multiple data-up-file="'+s.id+'" hidden></label>'+(upPics(s).length?'<button class="btn btn-ghost" type="button" data-act="up-pics" data-id="'+s.id+'">Edit pictures ('+upPics(s).length+')</button>':'')+'<label class="btn btn-ghost up-file">Add more pictures<input type="file" accept="image/*" multiple data-up-file="'+s.id+'" data-gal="1" hidden></label>'+(upPics(s).length?'<button class="btn btn-ghost" type="button" data-act="up-galimp" data-id="'+s.id+'">Import the project pictures</button>':'')+
       '<span class="up-bgp" title="Background (shown when there is no picture)"><input type="color" class="up-sw" data-up="bg" value="'+esc(/^#[0-9a-f]{6}$/i.test(s.bg||'')?s.bg:'#222244')+'" aria-label="Background colour"><input type="text" data-up="bg" value="'+esc(s.bg)+'" placeholder="Background: colour or gradient" aria-label="Background colour or CSS gradient"></span></div>'+
       ((Array.isArray(s.gallery)&&s.gallery.length)?'<div class="up-galr"><span class="up-lb">More pictures (project details only)</span>'+s.gallery.map(function(u,gi){return '<span class="up-gt"><span class="up-th" style="background-image:url('+esc(u)+')"></span><button type="button" class="btn btn-ghost btn-sm" data-act="up-galrm" data-id="'+s.id+'" data-gi="'+gi+'">Remove</button></span>'}).join('')+'</div>':'')+'</div></div>'+
     '<div class="up-g4"><label>Hover effect<span>'+upSel('hoverMode',[['','Same as all cards'],['pop','Netflix pop'],['none','Stay in place (no effect)']],s.hoverMode||'')+'</span></label><label>Hover size (1 to 1.6)<input type="number" step="0.02" min="1" max="1.6" data-up="hoverScale" value="'+esc(s.hoverScale)+'" placeholder="same as all"></label><label>Buy button<span>'+upSel('buyOn',[[0,'Off'],[1,'On']],s.buyOn?1:0)+'</span></label><label>Buy button text<input type="text" data-up="buyText" value="'+esc(s.buyText)+'" maxlength="20"></label></div>'+
     '<div class="up-g2"><label>When someone buys it<span>'+upSel('keep',[[0,'Hide it from the website (it goes to Bought)'],[1,'Keep selling it']],s.keep?1:0)+'</span></label><span></span></div>'+
     '<div class="up-g2"><label>Price in PKR (the checkout charges this amount)<input type="number" min="0" step="1" data-up="price" value="'+esc(s.price)+'"></label>'+
     '<label>What the customer receives after buying<span>'+upSel('deliver',[['','Add-on: only the files I add below'],['exact','Exact: the picture shown on the site, original quality, no watermark (plus files below)']],s.deliver||'')+'</span></label></div>'+
     (s.deliver==='exact'?'<p class="ad-muted" style="margin:0">The original is stored in Cloudflare R2 when you upload the picture with "Use and upload". If this project already has a picture, upload it once more so the original is saved.</p>':'')+
     '<div class="up-dl"><span class="up-lb">Files the customer receives after buying (private, stored in Cloudflare R2 folder <b>'+esc(upFolder(s).split('/')[0])+'</b>. They are packed into one zip when the order is delivered)</span>'+dlBox('project',s.id,upFolder(s))+'</div>'+
     '<div class="up-g3"><label>View button<span>'+upSel('viewOn',[[1,'On'],[0,'Off']],s.viewOn===false?0:1)+'</span></label><label>View button text<input type="text" data-up="viewText" value="'+esc(s.viewText)+'" maxlength="20"></label><label>Watermark for this card<span>'+upSel('wmmode',[['','Same as all cards'],['custom','Custom for this card']],w?'custom':'')+'</span></label></div>'+(w?'<div class="up-wmbox">'+upWmFields(w,s.id)+'</div>':'')+
     '<div class="up-foot"><button class="btn btn-solid" type="button" data-act="up-savecard" data-id="'+s.id+'"'+(upSlotState(s,upPub())==='ok'?' disabled':'')+'>Save and publish this card</button>'+(st==='edit'?'<button class="btn btn-ghost" type="button" data-act="up-discard" data-id="'+s.id+'">Throw away my changes</button>':'')+'<span class="up-sp"></span><button class="btn btn-ghost" type="button" data-act="up-dup" data-id="'+s.id+'">Duplicate</button><button class="btn btn-danger" type="button" data-act="up-del" data-id="'+s.id+'">Delete</button></div></div>';
  }
  return h+'</div>';
}
function tabUploads(){
  if(LV.state!=='ready'){if(LV.state==='idle'){lvLoad();return stateCard('','loading')}return stateCard('',LV.state,LV.err,'Uploads','lv-refresh')}
  var d=upGet(),c=d.cfg,hs=c.hoverShow,pub=upPub();
  var chk=function(k,t){return '<label class="up-ck"><input type="checkbox" data-upc="hs-'+k+'"'+(hs[k]!==false?' checked':'')+'> '+t+'</label>'};
  if(UP.sold==null){UP.sold=[];upSoldLoad()}
  var soldN=d.slots.filter(upIsSold).length;
  var list=d.slots.map(function(s,i){return {s:s,i:i}}).filter(function(x){return UP.pg==='bought'?upIsSold(x.s):(!upIsSold(x.s)&&(UP.pg==='all'||x.s.page===UP.pg))});
  var anyOpen=d.slots.some(function(s){return UP.open[s.id]});
  if(anyOpen){return '<header class="ad-head"><div><h1>Uploads</h1><p class="ad-muted">Change the card here. The website on the right shows it live, and nothing is published until you press <b>Save and publish</b> inside the card.</p></div></header>'+
    '<p class="ad-msg ok" id="lv-note" role="status" hidden></p>'+upStatus()+'<div class="up-list">'+d.slots.map(function(s,i){return UP.open[s.id]?upSlot(s,i,d.slots.length,pub):''}).join('')+'</div>'}
  var pv=UP.pg==='all'?'home':UP.pg,mini=d.slots.filter(function(s){return s.page===pv&&s.on!==false}).map(function(s){return '<i style="grid-column:span '+Math.round(upSw(s)/100*12)+';grid-row:span '+(s.h||1)+'" title="'+esc(s.title)+'">'+esc(s.title)+'</i>'}).join('');
  return '<header class="ad-head"><div><h1>Uploads</h1><p class="ad-muted">Make the project cards shown on your website. If a page has at least one shown card here, that page shows your cards instead of the built-in examples. Changes stay a draft until you press <b>Save and publish</b> inside the card.</p></div></header>'+
   '<p class="ad-msg ok" id="lv-note" role="status" hidden></p>'+upStatus()+
   '<div class="ad-card up-set"><h2>Settings for all cards</h2><div class="up-g4">'+
     '<label>Row height in px<input type="number" min="60" max="500" data-upc="rowH" value="'+c.rowH+'"></label>'+
     '<label>Gap in px<input type="number" min="0" max="40" data-upc="gap" value="'+c.gap+'"></label>'+
     '<label>Hover size (1–1.6)<input type="number" min="1" max="1.6" step="0.02" data-upc="hoverScale" value="'+c.hoverScale+'"></label><span></span></div>'+
     '<div class="up-g2"><label>Card look<span><select data-upc="cardStyle"><option value="classic"'+(c.cardStyle!=='poster'?' selected':'')+'>Original (picture on top, text below)</option><option value="poster"'+(c.cardStyle==='poster'?' selected':'')+'>Poster (picture fills, text on hover)</option></select></span></label><span></span></div>'+
     '<div class="up-g2"><label>Hover effect<span><select data-upc="hoverMode"><option value="pop"'+(c.hoverMode==='pop'?' selected':'')+'>Netflix pop (card grows and shows details)</option><option value="none"'+(c.hoverMode==='none'?' selected':'')+'>Stay in place (no effect)</option></select></span></label>'+
     '<div><span class="up-lb">What shows on hover</span><div class="up-cks">'+chk('title','Title')+chk('text','Text')+chk('tags','Tags')+chk('buttons','Buttons')+'</div></div></div>'+
     '<label class="up-ck"><input type="checkbox" data-upc="labelPulse"'+(c.labelPulse!==false?' checked':'')+'> Small label on the card pulses like a live light (ON / OFF)</label>'+
     '<h3 style="margin:.4rem 0 0">Full preview window (applies to all cards)</h3><div class="up-g2"><label>Picture fit<span><select data-upc="previewFit"><option value="contain"'+(c.previewFit==='contain'?' selected':'')+'>Show the whole picture (full preview)</option><option value="cover"'+(c.previewFit==='cover'?' selected':'')+'>Fill the area (crop edges)</option></select></span></label>'+
     '<label>Preview layout<span><select data-upc="previewLayout"><option value="side"'+(c.previewLayout!=='stack'?' selected':'')+'>Picture left, text right</option><option value="stack"'+(c.previewLayout==='stack'?' selected':'')+'>Picture on top, text below</option></select></span></label>'+
     '<span></span></div>'+upPvBar(c)+
     upCatEditor(c)+
     '<h3 style="margin:.4rem 0 0">Watermark (default for all cards)</h3><p class="ad-muted" style="margin:0">Used by the picture editor. Any card can use its own instead.</p>'+upWmFields(c.wm,'cfg')+
     '<div class="up-foot"><button class="btn btn-solid" type="button" data-act="up-savecfg"'+(upCfgDirty(pub)?'':' disabled')+'>Save and publish these settings</button></div></div>'+
   '<div class="ad-card"><div class="up-bar"><h2>Slots</h2><div class="up-tabs">'+[['all','All']].concat(UP_PAGES).concat([['bought','Bought']]).map(function(p){return '<button type="button" class="up-tb'+(p[0]==='bought'?' up-tb-red':'')+'" data-act="up-pg" data-v="'+p[0]+'"'+(UP.pg===p[0]?' aria-current="true"':'')+'>'+(p[0]==='bought'&&soldN?'<i class="up-rd"></i>':'')+p[1]+(p[0]==='bought'&&soldN?' ('+soldN+')':'')+'</button>'}).join('')+'</div></div>'+
     (mini?'<div class="up-mini">'+mini+'</div><p class="ad-muted">Small map of how the cards sit on the "'+UP_PAGES.filter(function(p){return p[0]===pv})[0][1]+'" page (full width = 100%).</p>':'')+
     '<div class="ad-btns" style="justify-content:flex-start"><button class="btn btn-solid" type="button" data-act="up-add">Add a slot</button><button class="btn btn-ghost" type="button" data-act="up-ex">Add 4 example slots</button><button class="btn btn-ghost" type="button" data-act="up-cp">Copy my current home projects</button></div></div>'+
   (list.length?'<div class="up-list">'+list.map(function(x){return upSlot(x.s,x.i,d.slots.length,pub)}).join('')+'</div>':'<div class="ad-card"><p class="ad-muted">No slots here yet. Press "Add a slot".</p></div>');
}
function upPvBar(c){
  var W=c.pvW||100,H=c.pvH||100,S=c.pvSplit||62;
  var rg=function(k,t,v,mn,mx){return '<label class="pv-r">'+t+' <b data-pvv="'+k+'">'+v+'%</b><input type="range" min="'+mn+'" max="'+mx+'" step="1" data-upc="'+k+'" value="'+v+'"></label>'};
  return '<div class="pv-bar" style="display:grid;grid-template-columns:minmax(0,1fr) 260px;gap:1rem;align-items:center"><div class="pv-ctl">'+rg('pvW','Window width',W,50,100)+rg('pvH','Window height',H,50,100)+rg('pvSplit','Picture share',S,30,75)+'<p class="ad-muted" style="margin:0">100% and 100% = full screen (the default). Drag the bars and watch the small screen on the right.</p><button class="btn btn-ghost btn-sm" type="button" data-act="up-pvh" style="justify-self:start">'+(UP.pvHide?'Show the small screen':'Hide the small screen')+'</button></div>'+
   (UP.pvHide?'':'<div class="pv-scr" id="pv-scr" style="width:260px;max-width:100%;height:162px;overflow:hidden;position:relative;display:flex;align-items:center;justify-content:center;background:#1b1d29;border-radius:10px;padding:6px;box-sizing:border-box">'+upPvMock(c)+'</div>')+'</div>'
}
function upPvMock(c){
  /* a fixed-size picture (SVG, 244 x 150): no page style can stretch it over the screen */
  var W=Math.min(100,Math.max(50,+c.pvW||100)),H=Math.min(100,Math.max(50,+c.pvH||100)),S=Math.min(75,Math.max(30,+c.pvSplit||62)),st=c.previewLayout==='stack';
  var bw=244*W/100,bh=150*H/100,x=(244-bw)/2,y=(150-bh)/2,pw=st?bw:bw*S/100,ph=st?bh*S/100:bh;
  var tx=st?x+bw*.08:x+pw+bw*.06,ty=st?y+ph+bh*.08:y+bh*.1,tw=st?bw*.84:bw-pw-bw*.12;
  return '<svg width="244" height="150" viewBox="0 0 244 150" style="display:block;width:244px;height:150px;max-width:100%" aria-hidden="true"><defs><linearGradient id="pvg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c3aed"/><stop offset="1" stop-color="#2563eb"/></linearGradient><clipPath id="pvc"><rect x="'+x+'" y="'+y+'" width="'+bw+'" height="'+bh+'" rx="6"/></clipPath></defs><g clip-path="url(#pvc)"><rect x="'+x+'" y="'+y+'" width="'+bw+'" height="'+bh+'" fill="#fff"/><rect x="'+x+'" y="'+y+'" width="'+pw+'" height="'+ph+'" fill="url(#pvg)"/><rect x="'+tx+'" y="'+ty+'" width="'+tw+'" height="5" rx="2.5" fill="#d9dbe6"/><rect x="'+tx+'" y="'+(ty+11)+'" width="'+tw+'" height="5" rx="2.5" fill="#d9dbe6"/><rect x="'+tx+'" y="'+(ty+22)+'" width="'+tw*.6+'" height="5" rx="2.5" fill="#d9dbe6"/></g></svg>'
}
function upPublish(pub,msg){return lvSave('uploads',pub,msg||'Published. Visitors see it within about a minute.').then(function(){renderApp()})}
function upClick(e){
  var t=e.target.closest('[data-act]');if(!t||(t.dataset.act.indexOf('up-')!==0&&t.dataset.act.indexOf('cat-')!==0))return;var a=t.dataset.act,d=upGet(),i=upFind(t.dataset.id);
  if(a==='up-pg'){UP.pg=t.dataset.v;renderApp();return}
  if(a==='up-pvh'){UP.pvHide=!UP.pvHide;renderApp();return}
  if(a==='up-closeall'){UP.open={};renderApp();return}
  if(a==='up-pvr'){var pf=document.getElementById('up-pvf');if(pf){pf.dataset.pg='';upPvSync(true)}return}
  if(a==='up-hd'){var box=t.closest('[data-slot]'),ta=box&&box.querySelector('[data-up=more]');if(!ta||i<0)return;var v=ta.value,pos=ta.selectionStart||0,ls=v.lastIndexOf('\n',pos-1)+1,le=v.indexOf('\n',ls);if(le<0)le=v.length;var line=v.slice(ls,le).replace(/^#{1,6}\s*/,'');ta.value=v.slice(0,ls)+new Array(+t.dataset.l+1).join('#')+' '+line+v.slice(le);d.slots[i].more=ta.value;upMark();ta.focus();return}
  if(a==='up-tg'){UP.open[t.dataset.id]=!UP.open[t.dataset.id];renderApp();return}
  if(a==='up-add'){var s=upNew();d.slots.push(s);UP.open[s.id]=true;upStore();renderApp();return}
  if(a==='up-ex'){[['Brand identity','Logo, Branding',50,2],['Social media set','Poster',25,2],['Promo video','Video',25,2],['Landing page','Web',100,1]].forEach(function(x){d.slots.push(upNew({title:x[0],tags:x[1],sw:x[2],h:x[3],text:'Short description of this project.',more:'Write the full details of this project here.',bg:'linear-gradient(135deg,#2b2b36,#7c3aed)'}))});upStore();renderApp();return}
  if(a==='up-cp'){var L=[];try{L=listOf('home:proj-grid')||[]}catch(er){}if(!L.length&&window.SK&&SK.list)L=SK.list('home:proj-grid')||[];if(!L.length){lvNote('No current projects were found to copy.',true);return}
    d.slots=d.slots.filter(function(x){return x.page!=='home'});
    L.forEach(function(p){d.slots.push(upNew({page:'home',title:p.title||'Project',text:p.text||'',tags:Array.isArray(p.tags)?p.tags.join(', '):(p.tags||''),year:p.year||'',label:p.label||'',bg:p.bg||'',img:p.img||'',sw:p.wide?66:33,h:2,buyOn:false,viewOn:true}))});upStore();renderApp();lvNote('Copied '+L.length+' projects with their original look. Open a card and press Save and publish to put it on the website.');return}
  if(a==='up-mv'&&i>-1){var j=i+(+t.dataset.d);if(j<0||j>=d.slots.length)return;var x=d.slots.splice(i,1)[0];d.slots.splice(j,0,x);upStore();renderApp();return}
  if(a==='up-dup'&&i>-1){var c=JSON.parse(JSON.stringify(d.slots[i]));c.id=upId();c.title=d.slots[i].title+' copy';d.slots.splice(i+1,0,c);UP.open[c.id]=true;upStore();renderApp();return}
  if(a==='up-galimp'&&i>-1){var sl2=d.slots[i],gl2=Array.isArray(sl2.gallery)?sl2.gallery.slice():[];upPics(sl2).forEach(function(u){if(gl2.indexOf(u)<0)gl2.push(u)});sl2.gallery=gl2;upMark();renderApp();return}
  if(a==='cat-pg'){UPCP=t.dataset.v;renderApp();return}
  if(a==='cat-addmain'){var nm=ctClean((document.getElementById('ct-new')||{}).value);if(!nm)return;var tr=upCats(d.cfg['cats_'+UPCP]);if(tr.some(function(x){return x.n.toLowerCase()===nm.toLowerCase()})){lvNote('That category already exists.',true);return}tr.push({n:nm,s:[]});ctWrite(UPCP,tr);return}
  if(a==='cat-rmmain'){var ri=+t.dataset.i,tr2=upCats(d.cfg['cats_'+UPCP]),old=tr2[ri]&&tr2[ri].n;ask('Remove the category "'+old+'" and its sub categories? Projects using it become uncategorised.','Remove',true).then(function(ok){if(!ok)return;tr2.splice(ri,1);ctFix(UPCP,function(sl){if(sl.cat===old){sl.cat='';sl.sub=''}});ctWrite(UPCP,tr2)});return}
  if(a==='cat-addsub'){var ai=+t.dataset.i,sn=ctClean((document.getElementById('ct-s-'+ai)||{}).value);if(!sn)return;var tr3=upCats(d.cfg['cats_'+UPCP]);if(tr3[ai]&&tr3[ai].s.indexOf(sn)<0)tr3[ai].s.push(sn);ctWrite(UPCP,tr3);return}
  if(a==='cat-rmsub'){var si=+t.dataset.i,sj=+t.dataset.j,tr4=upCats(d.cfg['cats_'+UPCP]),mn=tr4[si]&&tr4[si].n,sv2=tr4[si]&&tr4[si].s[sj];if(!tr4[si])return;tr4[si].s.splice(sj,1);ctFix(UPCP,function(sl){if(sl.cat===mn&&sl.sub===sv2)sl.sub=''});ctWrite(UPCP,tr4);return}
  if(a==='up-pics'){upPicsModal(t.dataset.id);return}
  if(a==='up-galrm'&&i>-1){var gg=d.slots[i].gallery||[];gg.splice(+t.dataset.gi,1);d.slots[i].gallery=gg;upMark();renderApp();return}
  if(a==='up-resell'){ask('Publish this project again? Visitors will see it on the website and can buy it again.','Publish again').then(function(ok){if(!ok)return;uApi('admin_sold_clear',{p_slot:t.dataset.id}).then(function(){UP.sold=(UP.sold||[]).filter(function(x){return x.slot_id!==t.dataset.id});flash('Published again. Visitors see it within about a minute.');renderApp()},function(e){flash(fail(e,'Could not publish it again.'),'err')})});return}
  if(a==='up-emins'){emInsert(t);return}
  if(a==='up-emdel'){var eid=t.dataset.eid,L=emList();for(var q=0;q<L.length;q++)if(L[q].id===eid){L.splice(q,1);break}delete EM.sel[eid];EM.open=true;upMark();renderApp();return}
  if(a==='up-pulse'&&i>-1){d.slots[i].labelPulse=d.slots[i].labelPulse===false;upMark();renderApp();return}
  if(a==='up-dot'&&i>-1){d.slots[i].labelDot=t.dataset.v||'';upMark();renderApp();return}
  if(a==='up-noimg'&&i>-1){d.slots[i].img='';upMark();renderApp();return}
  if(a==='up-wmrm'){var ctx=t.dataset.id;if(ctx==='cfg')d.cfg.wm.img='';else{var k=upFind(ctx);if(k>-1&&d.slots[k].wm)d.slots[k].wm.img=''}upMark();renderApp();return}
  if(a==='up-discard'&&i>-1){var pub=upPub(),pi=upFindIn(pub,d.slots[i].id);if(pi>-1)d.slots[i]=JSON.parse(JSON.stringify(pub.slots[pi]));upStore();renderApp();return}
  if(a==='up-del'&&i>-1){ask('Delete this slot? It is also removed from the website.','Delete',true).then(function(ok){if(!ok)return;var id=d.slots[i].id;d.slots.splice(i,1);upStore();var pub=upPub(),pi=upFindIn(pub,id);if(pi>-1){pub.slots.splice(pi,1);upPublish(pub,'Deleted.')}else renderApp()});return}
  if(a==='up-savecard'&&i>-1){
    var s2=JSON.parse(JSON.stringify(d.slots[i])),pub2=upPub();
    if(s2.buyOn&&!(+s2.price>0)){lvNote('"'+s2.title+'" has the Buy button on but no price. Add a price or switch Buy off.',true);return}
    var pi2=upFindIn(pub2,s2.id);
    if(pi2>-1)pub2.slots[pi2]=s2;else{var pos=0;for(var q=i-1;q>=0;q--){var f=upFindIn(pub2,d.slots[q].id);if(f>-1){pos=f+1;break}}pub2.slots.splice(pos,0,s2)}
    if(JSON.stringify(pub2).length>150000){lvNote('Too much data. Delete some slots or text.',true);return}
    upPublish(pub2,'"'+(s2.title||'Card')+'" is published. Visitors see it within about a minute.');return}
  if(a==='up-savecfg'){var pub3=upPub();pub3.cfg=JSON.parse(JSON.stringify(d.cfg));upPublish(pub3,'Settings published.');return}
  if(a==='up-saveord'){var pub4=upPub(),ord=d.slots.map(function(x){return x.id}),ps=pub4.slots.slice();pub4.slots=ps.sort(function(x,y){var ix=ord.indexOf(x.id),iy=ord.indexOf(y.id);return (ix<0?999:ix)-(iy<0?999:iy)});upPublish(pub4,'New order published.');return}
}
function upInput(e){
  var el=e.target,k=el.getAttribute&&el.getAttribute('data-up'),kc=el.getAttribute&&el.getAttribute('data-upc'),kw=el.getAttribute&&el.getAttribute('data-upw'),d=UP.draft;if(!d)return;
  if(kw){var box0=el.closest('[data-slot]'),w=box0?(d.slots[upFindIn(d,box0.getAttribute('data-slot'))]||{}).wm:d.cfg.wm;if(!w)return;
    if(kw==='on')w.on=el.checked;else if(kw==='pos')w.pos=el.value;else{var n=parseFloat(el.value);if(isNaN(n))return;w[kw]=Math.min(kw==='size'?60:100,Math.max(5,n))}
    upMark();return}
  if(kc){var c=d.cfg,v=el.type==='checkbox'?el.checked:el.value;
    if(kc.indexOf('hs-')===0)c.hoverShow[kc.slice(3)]=v;
    else if(/^(rowH|gap|hoverScale|pvW|pvH|pvSplit)$/.test(kc)){var lim={rowH:[60,500],gap:[0,40],hoverScale:[1,1.6],pvW:[50,100],pvH:[50,100],pvSplit:[30,75]}[kc];v=parseFloat(v);if(isNaN(v))return;c[kc]=Math.min(lim[1],Math.max(lim[0],v))}
    else c[kc]=v;
    if(/^pv/.test(kc)||kc==='previewLayout'){var sc=document.getElementById('pv-scr');if(sc)sc.innerHTML=upPvMock(c);var lb=document.querySelector('[data-pvv="'+kc+'"]');if(lb)lb.textContent=v+'%'}
    upMark();var sv=document.querySelector('[data-act=up-savecfg]');if(sv)sv.disabled=false;return}
  if(!k)return;var box=el.closest('[data-slot]');if(!box)return;var i=upFindIn(d,box.getAttribute('data-slot'));if(i<0)return;var s=d.slots[i],v2=el.value;
  if(k==='wmmode'){if(v2==='custom')s.wm=Object.assign({},d.cfg.wm);else delete s.wm;upMark();renderApp();return}
  if(k==='on')s.on=v2==='1';else if(k==='keep')s.keep=v2==='1';else if(k==='buyOn')s.buyOn=v2==='1';else if(k==='viewOn')s.viewOn=v2==='1';
  else if(k==='sw'){s.sw=+v2;delete s.w}else if(k==='h')s.h=+v2;else if(k==='price')s.price=Math.max(0,Math.round(+v2||0));
  else if(k==='hoverScale')s.hoverScale=v2===''?'':Math.min(1.6,Math.max(1,+v2||1));
  else s[k]=v2;
  upMark();
  if(k==='title'){var tb=box.querySelector('.up-st b');if(tb)tb.textContent=s.title||'Untitled'}
  if(k==='img'){[].forEach.call(box.querySelectorAll('.up-th'),function(x){x.style.backgroundImage=s.img?'url('+s.img.replace(/[()"\\]/g,'')+')':''})}
  if(k==='bg'){[].forEach.call(box.querySelectorAll('[data-up=bg]'),function(x){if(x===el)return;if(x.type==='color'){if(/^#[0-9a-f]{6}$/i.test(s.bg))x.value=s.bg}else x.value=s.bg})}
  if(k==='cat'){s.sub='';upMark()}
  if(e.type==='change'&&/^(page|on|sw|h|labelDot|cat)$/.test(k))renderApp();
}
/* ---- picture editor: crop, size, rotate, watermark, then upload to the public "uploads" storage bucket ---- */
function pwSvg(col){return 'data:image/svg+xml;utf8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="280" height="200" viewBox="0 0 140 100"><g transform="translate(6 0)" fill="none" stroke="'+col+'" stroke-width="9.75" stroke-linejoin="round" stroke-linecap="round"><polyline points="60.4,8 24.4,8 16.6,47 52.6,47 43.6,92 7.6,92"/><polyline points="84.4,8 67.6,92"/><polyline points="126.4,8 87.8,41"/><polyline points="76.8,51 107.6,92"/></g></svg>')}
var PE=null;
var UPQ=[];
function upFile(e){
  var fs=[].slice.call(e.target.files||[]).filter(function(f){return /^image\//.test(f.type)}),id=e.target.getAttribute('data-up-file'),gal=e.target.hasAttribute('data-gal');e.target.value='';if(!fs.length||!id)return;
  var d=upGet(),k=upFindIn(d,id),has=k>-1&&!!d.slots[k].img;
  fs.forEach(function(f,n){UPQ.push({f:f,id:id,mode:gal?'gal':(!has&&n===0?'main':(fs.length===1?'main':'slide'))})});
  if(fs.length>1)lvNote(fs.length+' pictures: the editor opens for each one. Press Escape to skip a picture.');
  upNext();
}

/* ---- pictures inside text: a small library; the chosen pictures are put into the title, short text or detailed text like an emoji ---- */
var EM={sel:{},f:'title',pos:'end',z:'1.25',word:'',open:false};
function emList(){var c=upGet().cfg;if(!Array.isArray(c.emo))c.emo=[];return c.emo}
function emPanel(s){
  var L=emList(),op=EM.open;
  return '<details class="em-box"'+(op?' open':'')+' data-em-det><summary>Pictures inside the text (like emoji)</summary>'+
   '<p class="ad-muted">Add pictures once, tick one or more, then choose where they go. They keep their full quality and sit in the text at letter size. In the text they look like <code>{img:abc123}</code>; you can also move or delete that by hand.</p>'+
   '<div class="em-lib">'+(L.length?L.map(function(e){return '<label class="em-it'+(EM.sel[e.id]?' on':'')+'"><input type="checkbox" data-em-sel="'+e.id+'"'+(EM.sel[e.id]?' checked':'')+'><img src="'+esc(e.url)+'" alt=""><button type="button" class="em-x" data-act="up-emdel" data-eid="'+e.id+'" aria-label="Delete this picture">&times;</button></label>'}).join(''):'<span class="ad-muted">No pictures yet.</span>')+
   '<label class="btn btn-ghost btn-sm em-add">+ Add pictures<input type="file" accept="image/*" multiple data-em-file hidden></label></div>'+
   '<div class="up-g4"><label>Put in<select data-em="f"><option value="title"'+(EM.f==='title'?' selected':'')+'>Title</option><option value="text"'+(EM.f==='text'?' selected':'')+'>Short text</option><option value="more"'+(EM.f==='more'?' selected':'')+'>Detailed text</option></select></label>'+
   '<label>Where<select data-em="pos"><option value="start"'+(EM.pos==='start'?' selected':'')+'>At the start</option><option value="end"'+(EM.pos==='end'?' selected':'')+'>At the end</option><option value="before"'+(EM.pos==='before'?' selected':'')+'>Before a word</option><option value="after"'+(EM.pos==='after'?' selected':'')+'>After a word</option></select></label>'+
   '<label>The word<input type="text" data-em="word" maxlength="40" value="'+esc(EM.word)+'" placeholder="only for before / after"></label>'+
   '<label>Size<select data-em="z">'+[['1','Small'],['1.25','Normal'],['1.6','Large'],['2.2','Extra large']].map(function(o){return '<option value="'+o[0]+'"'+(EM.z===o[0]?' selected':'')+'>'+o[1]+'</option>'}).join('')+'</select></label></div>'+
   '<div class="ad-btns" style="justify-content:flex-start"><button type="button" class="btn btn-solid btn-sm" data-act="up-emins" data-id="'+s.id+'">Put the ticked pictures in the text</button></div></details>';
}
function emUpload(e){
  var fs=[].slice.call(e.target.files||[]).filter(function(f){return /^image\//.test(f.type)});e.target.value='';if(!fs.length)return;
  var C=window.SK_CFG||{},S=window.skUser,base=String(C.url||'').replace(/\/+$/,''),bad=0;if(!S||!C.url){lvNote('Not signed in.',true);return}
  S.token().then(function(t){if(!t)throw new Error('Sign in again.');
    return fs.reduce(function(p,f){return p.then(function(){
      if(f.size>5*1024*1024){bad++;return}
      var id=upId().slice(1)+Math.random().toString(36).slice(2,5),ext=(/png/.test(f.type)?'png':/webp/.test(f.type)?'webp':/gif/.test(f.type)?'gif':/svg/.test(f.type)?'svg':'jpg'),path='emoji/'+id+'.'+ext;
      return fetch(base+'/storage/v1/object/uploads/'+path,{method:'POST',headers:{apikey:C.anon,Authorization:'Bearer '+t,'Content-Type':f.type,'x-upsert':'true'},body:f}).then(function(r){
        if(!r.ok)throw new Error(r.status===404||r.status===400?'The picture storage is not installed yet. Run supabase-uploads.sql first.':'Upload failed ('+r.status+').');
        emList().push({id:id,url:base+'/storage/v1/object/public/uploads/'+path});EM.sel[id]=true})})},Promise.resolve())
  }).then(function(){EM.open=true;upMark();renderApp();if(bad)lvNote(bad+' picture(s) over 5 MB were skipped.',true)},function(er){lvNote(er.message||'Upload failed.',true)});
}
function emInsert(t){
  var d=upGet(),i=upFind(t.dataset.id);if(i<0)return;var box=t.closest('.em-box'),g=function(k){var el=box.querySelector('[data-em="'+k+'"]');return el?el.value:''};
  var f=g('f'),pos=g('pos'),word=g('word').trim(),z=g('z');EM.f=f;EM.pos=pos;EM.word=word;EM.z=z;EM.open=true;
  var ids=emList().filter(function(e){return EM.sel[e.id]}).map(function(e){return e.id});
  if(!ids.length){lvNote('Tick at least one picture first.',true);return}
  var tok=ids.map(function(id){return '{img:'+id+(z==='1.25'?'':'|'+z)+'}'}).join(' '),sl=d.slots[i],txt=String(sl[f]||'');
  if(pos==='start')txt=tok+(txt?' '+txt:'');
  else if(pos==='end')txt=txt+(txt?' ':'')+tok;
  else{
    if(!word){lvNote('Type the word to put the picture before or after.',true);return}
    var m=new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i').exec(txt);
    if(!m){lvNote('The word "'+word+'" was not found in that text.',true);return}
    if(pos==='before')txt=txt.slice(0,m.index)+tok+' '+txt.slice(m.index);
    else{var e=m.index+m[0].length;txt=txt.slice(0,e)+' '+tok+txt.slice(e)}
  }
  sl[f]=txt;upMark();renderApp();lvNote('Done. Check it in the preview, then publish as usual.');
}
function upNext(){if(!UPQ.length||PE)return;var q=UPQ.shift();upOpenFile(q.f,q.id,q.mode,null)}
function upOpenFile(f,id,mode,gi,saved){
  if(!/^image\//.test(f.type)){lvNote('Please choose a picture file.',true);return}
  var u=URL.createObjectURL(f),img=new Image();
  img.onerror=function(){URL.revokeObjectURL(u);lvNote('That picture could not be read.',true)};
  img.onload=function(){var r=Math.min(1,1600/Math.max(img.width,img.height));
    PE={gi:gi,mode:mode,gal:mode==='gal',file:f,id:id,img:img,url:u,rot:0,flip:false,z:1,ox:0,oy:0,W:Math.round(img.width*r),H:Math.round(img.height*r),lock:true,br:100,ct:100,wm:upEffWm(id),png:false,q:85,logo:{},src:saved&&saved.src||'',oldUrl:saved&&saved.url||''};
    if(saved&&saved.st){var S0=saved.st;['rot','flip','z','ox','oy','br','ct','W','H','png','q'].forEach(function(k){if(S0[k]!==undefined)P_set(k,S0[k])});if(S0.wm)PE.wm=Object.assign(PE.wm,S0.wm)}
    peOpen()};
  img.src=u;
}
function P_set(k,v){PE[k]=v}
function upCats(txt){return String(txt||'').split('\n').map(function(l){var m=l.split(':'),n=m[0].trim();return n?{n:n,s:(m.slice(1).join(':')||'').split(',').map(function(x){return x.trim()}).filter(Boolean)}:null}).filter(Boolean)}
function upCatFields(s){
  var d=upGet(),tree=upCats(d.cfg['cats_'+(s.page||'home')]);
  if(!tree.length)return '<p class="ad-muted" style="margin:0">No categories for this page yet. Make them in the settings above (Categories).</p>';
  var cur=tree.filter(function(t){return t.n===s.cat})[0],subs=cur?cur.s:[];
  return '<div class="up-g2"><label>Category<span><select data-up="cat"><option value="">No category</option>'+tree.map(function(t){return '<option'+(t.n===s.cat?' selected':'')+'>'+esc(t.n)+'</option>'}).join('')+'</select></span></label><label>Sub category<span><select data-up="sub"'+(subs.length?'':' disabled')+'><option value="">None</option>'+subs.map(function(x){return '<option'+(x===s.sub?' selected':'')+'>'+esc(x)+'</option>'}).join('')+'</select></span></label></div>'}
var UPCP='graphics';
function ctClean(v){return String(v||'').replace(/[:,\n]/g,' ').replace(/\s+/g,' ').trim().slice(0,30)}
function ctWrite(pg,tree){var d=upGet();d.cfg['cats_'+pg]=tree.map(function(t){return t.n+(t.s.length?': '+t.s.join(', '):'')}).join('\n');upMark();var sv=document.querySelector('[data-act=up-savecfg]');if(sv)sv.disabled=false;renderApp()}
function ctFix(pg,fn){var d=upGet();d.slots.forEach(function(sl){if(sl.page===pg)fn(sl)})}
function upCatEditor(c){
  var tree=upCats(c['cats_'+UPCP]);
  return '<h3 style="margin:.4rem 0 0">Categories</h3><p class="ad-muted" style="margin:0">Pick a page, then make its main categories and their sub categories. Visitors see All, then your main categories, then the sub categories of the one they tap. The Home page does not show them on the cards, only inside the project details. In a project you only choose from this list.</p>'+
   '<div class="up-tabs ct-tabs">'+UP_PAGES.map(function(p){return '<button type="button" class="up-tb" data-act="cat-pg" data-v="'+p[0]+'"'+(UPCP===p[0]?' aria-current="true"':'')+'>'+p[1]+'</button>'}).join('')+'</div>'+
   '<div class="ct-list">'+(tree.map(function(t,i){return '<div class="ct-main"><div class="ct-h"><input type="text" maxlength="30" value="'+esc(t.n)+'" data-ctren="'+i+'" aria-label="Main category"><button type="button" class="btn btn-ghost btn-sm" data-act="cat-rmmain" data-i="'+i+'">Remove</button></div><div class="ct-subs">'+t.s.map(function(x,j){return '<span class="ct-chip">'+esc(x)+'<button type="button" data-act="cat-rmsub" data-i="'+i+'" data-j="'+j+'" aria-label="Remove '+esc(x)+'">&times;</button></span>'}).join('')+'<span class="ct-add"><input type="text" maxlength="30" id="ct-s-'+i+'" placeholder="New sub category"><button type="button" class="btn btn-ghost btn-sm" data-act="cat-addsub" data-i="'+i+'">Add</button></span></div></div>'}).join('')||'<p class="ad-muted">No categories on this page yet.</p>')+'</div>'+
   '<div class="ct-new"><input type="text" maxlength="30" id="ct-new" placeholder="New main category (for example Logo)"><button type="button" class="btn btn-solid btn-sm" data-act="cat-addmain">Add main category</button></div>'}
function upPics(s){return [s.img].concat(Array.isArray(s.slides)?s.slides:[]).filter(Boolean)}
function upSetPics(s,a){s.img=a[0]||'';s.slides=a.slice(1)}
function upPicsModal(id){
  var d=upGet(),i=upFindIn(d,id);if(i<0)return;var s=d.slots[i],a=upPics(s);
  var b=mdOpen('<h3>Pictures of this project</h3><p class="pn-p">The first picture is the main one. On the website the pictures slide like a social post.</p><div class="pp-grid">'+(a.map(function(u,k){return '<div class="pp-i"><span class="pp-th" style="background-image:url('+esc(u)+')"></span><b>'+(k?('Picture '+(k+1)):'Main')+'</b><div class="pp-b"><button type="button" class="btn btn-ghost btn-sm" data-pp="edit" data-k="'+k+'">Edit</button>'+(k?'<button type="button" class="btn btn-ghost btn-sm" data-pp="main" data-k="'+k+'">Make main</button>':'')+'<button type="button" class="btn btn-ghost btn-sm" data-pp="rm" data-k="'+k+'">Remove</button></div></div>'}).join('')||'<p class="ad-muted">No pictures yet.</p>')+'</div><div class="bd-btns"><button class="btn btn-solid btn-sm" type="button" data-bd-x="1">Done</button></div>',true);
  b.addEventListener('click',function(e){var k=e.target.dataset&&e.target.dataset.pp;if(!k)return;var n=+e.target.dataset.k,arr=upPics(s);
    if(k==='rm'){arr.splice(n,1);upSetPics(s,arr);upMark();b.shut();renderApp();upPicsModal(id);return}
    if(k==='main'){var m=arr.splice(n,1)[0];arr.unshift(m);upSetPics(s,arr);upMark();b.shut();renderApp();upPicsModal(id);return}
    if(k==='edit'){b.shut();upEditPic(id,n)}});
}
function upEditPic(id,gi){
  var d=upGet(),i=upFindIn(d,id);if(i<0)return;var u=upPics(d.slots[i])[gi];if(!u)return;
  lvNote('Opening the picture…');
  var sg0=d.slots[i],ed0=sg0.ed&&sg0.ed[u];
  if(ed0&&ed0.src){fetch(ed0.src,{mode:'cors'}).then(function(r){if(!r.ok)throw new Error('x');return r.blob()}).then(function(bl){upOpenFile(new File([bl],'picture.jpg',{type:bl.type||'image/jpeg'}),id,false,gi,{src:ed0.src,st:ed0.st,url:u})},function(){lvNote('The original picture is missing. Remove it and upload it again.',true)});return}
  fetch(u,{mode:'cors'}).then(function(r){if(!r.ok)throw new Error('x');return r.blob()}).then(function(bl){upOpenFile(new File([bl],'picture.jpg',{type:bl.type||'image/jpeg'}),id,false,gi)},function(){lvNote('This picture could not be opened for editing. Remove it and upload it again.',true)});
}
function upEffWm(id){var d=upGet(),i=upFindIn(d,id),w=(i>-1&&d.slots[i].wm)?d.slots[i].wm:d.cfg.wm;return {on:!!w.on,col:'#ffffff',pos:w.pos||'br',size:+w.size||18,op:+w.op||60,img:w.img||''}}
function peLogo(cb){var P=PE,key=P.wm.img||P.wm.col;if(P.logo[key]){cb(P.logo[key]);return}var im=new Image();im.onload=function(){P.logo[key]=im;cb(im)};im.onerror=function(){if(P.wm.img){P.wm.img='';var n=P.box&&P.box.querySelector('#pe-wc');if(n)n.parentNode.hidden=false;peDraw()}};if(P.wm.img){im.crossOrigin='anonymous';im.src=P.wm.img}else im.src=pwSvg(P.wm.col)}
function peDraw(){
  var P=PE,cv=document.getElementById('pe-cv');if(!P||!cv)return;
  var W=P.W,H=P.H;cv.width=W;cv.height=H;var x=cv.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,W,H);
  var odd=P.rot%2===1,iw=odd?P.img.height:P.img.width,ih=odd?P.img.width:P.img.height,s=Math.max(W/iw,H/ih)*P.z;
  x.save();try{x.filter='brightness('+P.br+'%) contrast('+P.ct+'%)'}catch(er){}
  x.translate(W/2+P.ox,H/2+P.oy);x.rotate(P.rot*Math.PI/2);if(P.flip)x.scale(-1,1);x.scale(s,s);x.drawImage(P.img,-P.img.width/2,-P.img.height/2);x.restore();
  if(P.wm.on)peLogo(function(lg){
    var wm=P.wm,w=W*wm.size/100,h=w*lg.naturalHeight/lg.naturalWidth||w*.714,m=W*.03,p=wm.pos||'br';
    if(wm.text){x.save();var fz=wm.tile?Math.max(14,Math.round(W*.04*(wm.size/18))):Math.max(12,Math.round(w/Math.max(3,wm.text.length*.62)));x.font='800 '+fz+'px Arial,sans-serif';var tw=x.measureText(wm.text).width;w=tw;h=fz*1.1;x.restore()}
    function one(cx,cy,rot){x.save();x.globalAlpha=wm.op/100;x.translate(cx,cy);x.rotate(rot||0);
      if(wm.text){x.font='800 '+Math.round(h/1.1)+'px Arial,sans-serif';x.fillStyle=wm.col||'#fff';x.textAlign='center';x.textBaseline='middle';x.fillText(wm.text,0,0)}else x.drawImage(lg,-w/2,-h/2,w,h);x.restore()}
    if(wm.tile){var gx=w*(wm.text?1.7:1.9),gy=h*(wm.text?6:3.2),rot=-Math.PI/6,R=Math.sqrt(W*W+H*H);
      x.save();x.translate(W/2,H/2);x.rotate(rot);for(var yy=-R,row=0;yy<R;yy+=gy,row++)for(var xx=-R+(row%2?gx/2:0);xx<R;xx+=gx){x.save();x.globalAlpha=Math.min(wm.op,40)/100;x.translate(xx,yy);if(wm.text){x.font='800 '+Math.round(h/1.1)+'px Arial,sans-serif';x.fillStyle=wm.col||'#fff';x.textAlign='center';x.textBaseline='middle';x.fillText(wm.text,0,0)}else x.drawImage(lg,-w/2,-h/2,w,h);x.restore()}x.restore();P.wmBox=null;return}
    var cx=wm.x!=null?wm.x*W:(p[1]==='l'?m+w/2:p[1]==='r'?W-w/2-m:W/2),cy=wm.y!=null?wm.y*H:(p[0]==='t'?m+h/2:p[0]==='b'?H-h/2-m:H/2);
    one(cx,cy,0);P.wmBox={cx:cx,cy:cy,w:w,h:h}});
}
function peOpen(){
  var P=PE,b=document.createElement('div');b.className='md-back pe-back';P.box=b;
  var pos=[['tl','tc','tr'],['ml','mc','mr'],['bl','bc','br']];
  b.innerHTML='<div class="md-box pe-box" role="dialog" aria-modal="true" aria-label="Picture editor"><div class="pe-main"><div class="pe-stage" id="pe-st"><canvas id="pe-cv"></canvas></div><p class="ad-muted pe-hint">Drag the picture to move it. Use Zoom to crop closer. The preview is exactly what is saved.</p></div>'+
   '<div class="pe-side"><h3>Edit picture</h3>'+
   '<div class="pe-sec"><b>Size (pixels)</b><div class="up-g2"><label>Width<input type="number" id="pe-w" min="50" max="2400" value="'+P.W+'"></label><label>Height<input type="number" id="pe-h" min="50" max="2400" value="'+P.H+'"></label></div>'+
   '<label class="up-ck"><input type="checkbox" id="pe-lock" checked> Keep the shape when I change a size</label>'+
   '<div class="pe-ar">'+[['Original',0],['16:10',1.6],['16:9',16/9],['4:3',4/3],['1:1',1],['3:4',.75]].map(function(a){return '<button type="button" class="btn btn-ghost" data-pe="ar" data-v="'+a[1]+'">'+a[0]+'</button>'}).join('')+'</div></div>'+
   '<div class="pe-sec"><b>Crop and turn</b><label>Zoom<input type="range" id="pe-z" min="30" max="400" value="100"></label><div class="pe-ar"><button type="button" class="btn btn-ghost" data-pe="rl">Turn left</button><button type="button" class="btn btn-ghost" data-pe="rr">Turn right</button><button type="button" class="btn btn-ghost" data-pe="fl">Flip</button><button type="button" class="btn btn-ghost" data-pe="rs">Reset</button></div></div>'+
   '<div class="pe-sec"><b>Colour</b><label>Brightness<input type="range" id="pe-br" min="50" max="150" value="100"></label><label>Contrast<input type="range" id="pe-ct" min="50" max="150" value="100"></label></div>'+
   '<div class="pe-sec"><b>Watermark ('+(P.wm.img?'your own picture':'your SK logo')+')</b><label class="up-ck"><input type="checkbox" id="pe-wm"'+(P.wm.on?' checked':'')+'> Add the watermark</label><div id="pe-wmo"'+(P.wm.on?'':' hidden')+'>'+
     '<label class="up-ck"><input type="checkbox" id="pe-wt"'+(P.wm.tile?' checked':'')+'> Repeat it over the whole picture (like a PROOF stamp)</label><label>Or write words instead of the logo<input type="text" id="pe-wx" maxlength="24" value="'+esc(P.wm.text||'')+'" placeholder="For example PROOF"></label>'+
     '<div class="up-g2"><label'+(P.wm.img?' hidden':'')+'>Logo colour<select id="pe-wc" data-dd><option value="#ffffff">White</option><option value="#000000">Black</option></select></label><label>Size: <i id="pe-wsv">'+P.wm.size+'</i>%<input type="range" id="pe-ws" min="5" max="60" value="'+P.wm.size+'"></label></div>'+
     '<label>Brightness of the logo: <i id="pe-wov">'+P.wm.op+'</i>% (100 = full)<input type="range" id="pe-wo" min="5" max="100" value="'+P.wm.op+'"></label>'+
     '<span class="up-lb">Position: drag the watermark on the picture, or press a square</span><div class="pe-pos">'+pos.map(function(r){return r.map(function(p){return '<button type="button" data-pe="pos" data-v="'+p+'"'+(p===P.wm.pos?' aria-current="true"':'')+'></button>'}).join('')}).join('')+'</div></div></div>'+
   '<div class="pe-sec"><b>Save as</b><div class="up-g2"><label>Type<select id="pe-fm" data-dd><option value="jpg">JPEG (smaller)</option><option value="png">PNG (sharp, bigger)</option></select></label><label>Quality: <i id="pe-qv">85</i>%<input type="range" id="pe-q" min="40" max="100" value="85"></label></div></div>'+
   '<p class="ad-msg err" id="pe-err" hidden></p><div class="ad-btns"><button type="button" class="btn btn-ghost" data-pe="cancel">Cancel</button><button type="button" class="btn btn-solid" data-pe="go">Use and upload</button></div></div></div>';
  document.body.appendChild(b);peDraw();
  var $q=function(i){return b.querySelector('#'+i)};
  function setW(v){v=Math.max(50,Math.min(2400,Math.round(v)||P.W));var r=P.H/P.W;P.W=v;if(P.lock)P.H=Math.max(50,Math.min(2400,Math.round(v*r)));$q('pe-w').value=P.W;$q('pe-h').value=P.H;peDraw()}
  function setH(v){v=Math.max(50,Math.min(2400,Math.round(v)||P.H));var r=P.W/P.H;P.H=v;if(P.lock)P.W=Math.max(50,Math.min(2400,Math.round(v*r)));$q('pe-w').value=P.W;$q('pe-h').value=P.H;peDraw()}
  $q('pe-w').onchange=function(){setW(+this.value)};$q('pe-h').onchange=function(){setH(+this.value)};
  $q('pe-lock').onchange=function(){P.lock=this.checked};
  $q('pe-z').oninput=function(){P.z=this.value/100;peDraw()};$q('pe-br').oninput=function(){P.br=+this.value;peDraw()};$q('pe-ct').oninput=function(){P.ct=+this.value;peDraw()};
  $q('pe-wm').onchange=function(){P.wm.on=this.checked;$q('pe-wmo').hidden=!this.checked;peDraw()};
  $q('pe-wc').onchange=function(){P.wm.col=this.value;peDraw()};try{enhance(P.box)}catch(er){}
  $q('pe-wt').onchange=function(){P.wm.tile=this.checked;peDraw()};$q('pe-wx').oninput=function(){P.wm.text=this.value.trim();peDraw()};
  $q('pe-ws').oninput=function(){P.wm.size=+this.value;$q('pe-wsv').textContent=this.value;peDraw()};
  $q('pe-wo').oninput=function(){P.wm.op=+this.value;$q('pe-wov').textContent=this.value;peDraw()};
  $q('pe-fm').onchange=function(){P.png=this.value==='png'};$q('pe-q').oninput=function(){P.q=+this.value;$q('pe-qv').textContent=this.value};
  var cv=$q('pe-cv'),dr=null;
  cv.onpointerdown=function(ev){var rc=cv.getBoundingClientRect(),k0=cv.width/rc.width,px=(ev.clientX-rc.left)*k0,py=(ev.clientY-rc.top)*k0,bx=P.wmBox,onLogo=P.wm.on&&!P.wm.tile&&bx&&Math.abs(px-bx.cx)<=bx.w/2+8&&Math.abs(py-bx.cy)<=bx.h/2+8;
    dr={x:ev.clientX,y:ev.clientY,ox:P.ox,oy:P.oy,logo:onLogo,lx:bx?bx.cx:0,ly:bx?bx.cy:0};try{cv.setPointerCapture(ev.pointerId)}catch(er){}};
  cv.onpointermove=function(ev){var rc0=cv.getBoundingClientRect();if(!dr){var k1=cv.width/rc0.width,b1=P.wmBox;cv.style.cursor=(P.wm.on&&!P.wm.tile&&b1&&Math.abs((ev.clientX-rc0.left)*k1-b1.cx)<=b1.w/2+8&&Math.abs((ev.clientY-rc0.top)*k1-b1.cy)<=b1.h/2+8)?'move':'grab';return}
    var k=cv.width/rc0.width;
    if(dr.logo){P.wm.x=Math.max(0,Math.min(1,(dr.lx+(ev.clientX-dr.x)*k)/cv.width));P.wm.y=Math.max(0,Math.min(1,(dr.ly+(ev.clientY-dr.y)*k)/cv.height));peDraw();return}
    P.ox=dr.ox+(ev.clientX-dr.x)*k;P.oy=dr.oy+(ev.clientY-dr.y)*k;peDraw()};
  cv.onpointerup=cv.onpointercancel=function(){dr=null};
  cv.onwheel=function(ev){ev.preventDefault();var z=Math.max(.3,Math.min(4,P.z*(ev.deltaY<0?1.06:.94)));P.z=z;$q('pe-z').value=Math.round(z*100);peDraw()};
  function close(){URL.revokeObjectURL(P.url);b.remove();PE=null;document.removeEventListener('keydown',kd);setTimeout(upNext,80)}
  function kd(ev){if(ev.key==='Escape')close()}document.addEventListener('keydown',kd);
  b.addEventListener('click',function(ev){
    var t=ev.target.closest('[data-pe]');if(!t)return;var a=t.dataset.pe;
    if(a==='cancel')return close();
    if(a==='ar'){var r=+t.dataset.v||(P.img.width/P.img.height);P.H=Math.max(50,Math.round(P.W/r));P.ox=P.oy=0;$q('pe-h').value=P.H;peDraw()}
    if(a==='rl'||a==='rr'){P.rot=(P.rot+(a==='rr'?1:3))%4;P.ox=P.oy=0;peDraw()}
    if(a==='fl'){P.flip=!P.flip;peDraw()}
    if(a==='rs'){P.rot=0;P.flip=false;P.z=1;P.ox=P.oy=0;P.br=P.ct=100;$q('pe-z').value=100;$q('pe-br').value=100;$q('pe-ct').value=100;peDraw()}
    if(a==='pos'){P.wm.pos=t.dataset.v;P.wm.x=null;P.wm.y=null;[].forEach.call(b.querySelectorAll('[data-pe=pos]'),function(x){x.removeAttribute('aria-current')});t.setAttribute('aria-current','true');peDraw()}
    if(a==='go')peSend(close,function(m){var er=$q('pe-err');er.textContent=m;er.hidden=false});
  });
}
function peSend(done,fail){
  var P=PE,C=window.SK_CFG||{},S=window.skUser,id=P.id,cv=document.getElementById('pe-cv');
  if(!S||!C.url)return fail('Not signed in.');
  var btn=P.box.querySelector('[data-pe=go]');btn.disabled=true;btn.textContent='Uploading…';
  var ext=P.png?'png':'jpg';
  cv.toBlob(function(bl){
    if(!bl){btn.disabled=false;btn.textContent='Use and upload';return fail('That picture could not be prepared.')}
    if(bl.size>5*1024*1024){btn.disabled=false;btn.textContent='Use and upload';return fail('The picture is over 5 MB. Make it smaller or use JPEG with lower quality.')}
    var path=id+'-'+Date.now().toString(36)+'.'+ext,base=C.url.replace(/\/+$/,''),srcPath=id+'-src-'+Date.now().toString(36)+'.jpg',tokenV='';
    S.token().then(function(t){if(!t)throw new Error('Sign in again.');tokenV=t;
      return fetch(base+'/storage/v1/object/uploads/'+path,{method:'POST',headers:{apikey:C.anon,Authorization:'Bearer '+t,'Content-Type':bl.type,'x-upsert':'true'},body:bl})
    }).then(function(r0){
      if(!r0.ok||P.src)return r0;
      /* keep the untouched picture, so the editor can open it again without stacking marks on marks */
      var oc=document.createElement('canvas'),sc=Math.min(1,2000/Math.max(P.img.width,P.img.height));oc.width=Math.round(P.img.width*sc);oc.height=Math.round(P.img.height*sc);oc.getContext('2d').drawImage(P.img,0,0,oc.width,oc.height);
      return new Promise(function(ok){oc.toBlob(function(ob){if(!ob)return ok(r0);fetch(base+'/storage/v1/object/uploads/'+srcPath,{method:'POST',headers:{apikey:C.anon,Authorization:'Bearer '+tokenV,'Content-Type':'image/jpeg','x-upsert':'true'},body:ob}).then(function(r2){if(r2.ok)P.src=base+'/storage/v1/object/public/uploads/'+srcPath;ok(r0)},function(){ok(r0)})},'image/jpeg',.92)});
    }).then(function(r){
      if(!r.ok)throw new Error(r.status===404||r.status===400?'The picture storage is not installed yet. Run supabase-uploads.sql in the Supabase SQL Editor, or paste a picture link instead.':'Upload failed ('+r.status+').');
      var i=upFind(id),pu=base+'/storage/v1/object/public/uploads/'+path;if(i>-1){var sg=UP.draft.slots[i];
        if(P.src){sg.ed=sg.ed||{};if(P.oldUrl)delete sg.ed[P.oldUrl];sg.ed[pu]={src:P.src,st:{rot:P.rot,flip:P.flip,z:P.z,ox:P.ox,oy:P.oy,br:P.br,ct:P.ct,W:P.W,H:P.H,png:P.png,q:P.q,wm:P.wm}}}if(P.gi!=null){var pa=upPics(sg);pa[P.gi]=pu;upSetPics(sg,pa)}else if(P.mode==='gal'){sg.gallery=(sg.gallery||[]).concat([pu])}else if(P.mode==='slide'){sg.slides=(sg.slides||[]).concat([pu]);if(!sg.img){sg.img=sg.slides.shift()}}else sg.img=pu}upMark();var orig=PE&&PE.file,sl=i>-1?UP.draft.slots[i]:null;done();renderApp();lvNote('Picture uploaded. Press Save to keep it.');if(!P.gal&&P.gi==null&&sl&&sl.deliver==='exact'&&orig)dlStoreOriginal(sl,orig);
    }).catch(function(er){btn.disabled=false;btn.textContent='Use and upload';fail(er.message||'Upload failed.')});
  },P.png?'image/png':'image/jpeg',P.q/100);
}
/* a watermark picture: shrunk to at most 600 px, kept as PNG so it can be see-through, then stored with the other upload pictures */
function upWmFile(e){
  var f=e.target.files&&e.target.files[0],ctx=e.target.getAttribute('data-up-wmf');e.target.value='';if(!f||!ctx)return;
  if(!/^image\//.test(f.type)){lvNote('Please choose a picture file.',true);return}
  var C=window.SK_CFG||{},S=window.skUser;if(!S||!C.url){lvNote('Not signed in.',true);return}
  var u=URL.createObjectURL(f),im=new Image();
  im.onerror=function(){URL.revokeObjectURL(u);lvNote('That picture could not be read.',true)};
  im.onload=function(){var r=Math.min(1,600/Math.max(im.width,im.height)),cv=document.createElement('canvas');cv.width=Math.round(im.width*r);cv.height=Math.round(im.height*r);cv.getContext('2d').drawImage(im,0,0,cv.width,cv.height);URL.revokeObjectURL(u);
    cv.toBlob(function(bl){var path='wm-'+ctx+'-'+Date.now().toString(36)+'.png',base=C.url.replace(/\/+$/,'');
      S.token().then(function(t){if(!t)throw new Error('Sign in again.');return fetch(base+'/storage/v1/object/uploads/'+path,{method:'POST',headers:{apikey:C.anon,Authorization:'Bearer '+t,'Content-Type':'image/png','x-upsert':'true'},body:bl})}).then(function(r){
        if(!r.ok)throw new Error(r.status===404||r.status===400?'The picture storage is not installed yet. Run supabase-uploads.sql first.':'Upload failed ('+r.status+').');
        var d=upGet(),url=base+'/storage/v1/object/public/uploads/'+path;if(ctx==='cfg')d.cfg.wm.img=url;else{var k=upFind(ctx);if(k>-1){d.slots[k].wm=d.slots[k].wm||Object.assign({},d.cfg.wm);d.slots[k].wm.img=url}}
        upMark();renderApp();lvNote('Watermark picture uploaded. Press Save and publish to keep it.')}).catch(function(er){lvNote(er.message||'Upload failed.',true)})},'image/png')};
  im.src=u;
}
document.addEventListener('click',function(e){if(e.target.closest&&e.target.closest('#up-bk')&&ui.tab==='orders'&&O.open){O.open=null;O.sw=false;renderApp();return}if(e.target.closest&&e.target.closest('#up-bk,#up-pv'))upClick(e)});app.addEventListener('click',upClick);app.addEventListener('input',upInput);app.addEventListener('change',function(e){var t=e.target;if(t.hasAttribute&&t.hasAttribute('data-ctren')){var d9=upGet(),tr9=upCats(d9.cfg['cats_'+UPCP]),ix=+t.getAttribute('data-ctren'),nn=ctClean(t.value),o9=tr9[ix]&&tr9[ix].n;if(!o9)return;if(!nn||tr9.some(function(x,k){return k!==ix&&x.n.toLowerCase()===nn.toLowerCase()})){renderApp();return}tr9[ix].n=nn;ctFix(UPCP,function(sl){if(sl.cat===o9)sl.cat=nn});ctWrite(UPCP,tr9)}else if(t.hasAttribute&&t.hasAttribute('data-up-file'))upFile(e);else if(t.hasAttribute&&t.hasAttribute('data-em-file'))emUpload(e);else if(t.hasAttribute&&t.hasAttribute('data-em-sel')){EM.sel[t.getAttribute('data-em-sel')]=t.checked;var lb=t.closest('.em-it');if(lb)lb.classList.toggle('on',t.checked)}else if(t.hasAttribute&&t.hasAttribute('data-em')){EM[t.getAttribute('data-em')]=t.value}else if(t.hasAttribute&&t.hasAttribute('data-up-wmf'))upWmFile(e);else upInput(e)});

/* ---------- IDE: real site code in a VS Code style editor. CSS files are replaced live; scripts and pages are shown, extras run on top ---------- */
var IDE_FILES={css:['about.css', 'account.css', 'ads.css', 'appeal.css', 'apps.css', 'auth.css', 'checkout.css', 'code.css', 'flow.css', 'graphics-size.css', 'graphics.css', 'home.css', 'points.css', 'polish.css', 'portfolio.css', 'redesign.css', 'site.css', 'skaiya.css', 'style.css', 'sx.css', 'theme2.css', 'uploads.css', 'video.css'],js:['a11y.js', 'about.js', 'account.js', 'appeal.js', 'apps.js', 'auth.js', 'bgmove.js', 'checkout.js', 'code.js', 'config.js', 'currency.js', 'feedback.js', 'graphics.js', 'intro.js', 'live.js', 'maint.js', 'pay-done.js', 'points.js', 'script.js', 'signup.js', 'site-data.js', 'sk-data.js', 'sk-defaults.js', 'skaiya-config.js', 'skaiya.js', 'skrich.js', 'social.js', 'supabase-auth.js', 'sx.js', 'track.js', 'uploads.js', 'video.js', 'welcome.js'],html:['about.html', 'account.html', 'ads.html', 'appeal.html', 'apps.html', 'checkout.html', 'code.html', 'graphics.html', 'index.html', 'login.html', 'pay-done.html', 'points.html', 'portfolio.html', 'skaiya-app.html', 'skaiya-info.html', 'skaiya-login.html', 'skaiya.html', 'terms.html', 'video.html']};
var IDE={cur:'style.css',orig:{},buf:{},busy:{},err:{},tabs:['style.css'],q:''};
function ideKey(n){return 'fc_'+n.replace(/\.css$/,'').replace(/[^a-z]/g,'').slice(0,21)}
function ideKind(n){return n.indexOf('x:')===0?'x':/\.css$/.test(n)?'css':/\.js$/.test(n)?'js':'html'}
function ideOver(n){var o=LV.d&&LV.d[ideKey(n)];return o&&o.n===n&&o.t?o.t:null}
function ideLoad(n){
  if(IDE.orig[n]!=null||IDE.busy[n])return;IDE.busy[n]=1;delete IDE.err[n];
  fetch((window.SK_SITE||'')+n+'?t='+Math.floor(Date.now()/60000)).then(function(r){if(!r.ok)throw 0;return r.text()}).then(function(t){IDE.orig[n]=t;delete IDE.busy[n];if(IDE.buf[n]==null)IDE.buf[n]=ideOver(n)!=null?ideOver(n):t;if(LV.sub==='editor'&&IDE.cur===n)renderApp()},function(){delete IDE.busy[n];IDE.err[n]='Could not read this file from the website.';if(LV.sub==='editor'&&IDE.cur===n)renderApp()});
}
function ideHl(t,k){
  var e=function(x){return x.replace(/&/g,'&amp;').replace(/</g,'&lt;')};
  var re,cls;
  if(k==='css')re=/(\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(@[a-zA-Z-]+)|(#[0-9a-fA-F]{3,8}\b)|(-?\d*\.?\d+(?:px|rem|em|%|vh|vw|s|ms|deg|fr)?)|([a-zA-Z-]+)(?=\s*:)|([{}();,])/g;
  else if(k==='js')re=/(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\b(var|let|const|function|return|if|else|for|while|new|this|class|extends|try|catch|throw|switch|case|break|continue|typeof|in|of|true|false|null|undefined|async|await|delete|default)\b|(\b\d+\.?\d*\b)|([A-Za-z_$][\w$]*)(?=\()|([{}();,])/g;
  else re=/(<!--[\s\S]*?-->)|("[^"]*"|'[^']*')|(<\/?[a-zA-Z][\w-]*)|(\s[a-zA-Z-:]+)(?==)|(\d+)|(\/?>)/g;
  var m=k==='css'?['c','s','k','n','n','p','b']:k==='js'?['c','s','k','n','f','b']:['c','s','t','p','n','t'];
  var out='',last=0,mm;re.lastIndex=0;
  while((mm=re.exec(t))){
    out+=e(t.slice(last,mm.index));var gi=0;for(var i=1;i<mm.length;i++)if(mm[i]!=null){gi=i;break}
    var c=m[gi-1];if(k==='css'&&gi===5&&!/^[-\d.]/.test(mm[0]))c='';
    out+='<span class="h-'+c+'">'+e(mm[0])+'</span>';last=mm.index+mm[0].length;if(mm[0]==='')re.lastIndex++;
  }
  return out+e(t.slice(last));
}
function ideExplorer(){
  var grp=function(t,list,kind){return '<div class="id-g"><span class="id-gt">'+t+'</span>'+list.filter(function(n){return !IDE.q||n.toLowerCase().indexOf(IDE.q.toLowerCase())>-1}).map(function(n){var ed=kind==='css'&&ideOver(n)!=null,dirty=IDE.buf[n]!=null&&IDE.orig[n]!=null&&IDE.buf[n]!==(ideOver(n)!=null?ideOver(n):IDE.orig[n]);
    return '<button type="button" class="id-f'+(IDE.cur===n?' on':'')+'" data-act="ide-open" data-n="'+n+'"><i class="id-i id-'+kind+'">'+(kind==='css'?'#':kind==='js'?'JS':'&lt;&gt;')+'</i><span>'+n+'</span>'+(dirty?'<b class="id-d" title="Not saved"></b>':ed?'<b class="id-l" title="Edited live"></b>':'')+'</button>'}).join('')+'</div>'};
  var X=[['x:css','Extra CSS (runs on top)'],['x:js','Extra JS (runs on top)'],['x:html','HTML changes']];
  return '<aside class="id-ex"><input class="id-q" type="search" id="ide-q" placeholder="Search files" value="'+esc(IDE.q)+'" autocomplete="off">'+grp('STYLES (editable live)',IDE_FILES.css,'css')+grp('SCRIPTS (read only)',IDE_FILES.js,'js')+grp('PAGES (read only)',IDE_FILES.html,'html')+
   '<div class="id-g"><span class="id-gt">MY EXTRA CODE</span>'+X.map(function(x){return '<button type="button" class="id-f'+(IDE.cur===x[0]?' on':'')+'" data-act="ide-open" data-n="'+x[0]+'"><i class="id-i id-x">+</i><span>'+x[1]+'</span></button>'}).join('')+'</div></aside>';
}
function ideView(noIntro){
  var n=IDE.cur,k=ideKind(n),h=noIntro?'':'<div class="ad-card ide-intro"><div><h2>Page editor (IDE)</h2><p class="ad-muted">Real code of your website, like VS Code. Style files you change go live in about a minute, nothing to download or upload. Lists and texts are edited in the content editor.</p></div><button class="btn btn-ghost" type="button" data-act="lv-ide">Open content and lists editor</button></div>';
  var main;
  if(k==='x'){
    var kk=n.slice(2);LV.csub=kk;main='<div class="id-xp">'+(kk==='html'?lvHtml():lvCode(kk))+'</div>';
  }else{
    ideLoad(n);
    var ro=k!=='css',val=IDE.buf[n];
    if(IDE.err[n])main='<div class="id-msg">'+esc(IDE.err[n])+'</div>';
    else if(val==null)main='<div class="id-msg">Loading '+esc(n)+'…</div>';
    else{
      var lines=val.split('\n').length,gut='';for(var i=1;i<=lines;i++)gut+=i+'\n';
      var over=ideOver(n)!=null,dirty=val!==(over?ideOver(n):IDE.orig[n]);
      main=(ro?'<div class="id-bn">Read only. Scripts and pages are not replaced from here. Use <b>Extra JS</b> or <b>HTML changes</b> (left, under My extra code) to add code on top of them.</div>':'')+
       '<div class="id-ed"><pre class="id-gut" id="ide-gut" aria-hidden="true">'+gut+'</pre><div class="id-cw"><pre class="id-hl" id="ide-hl" aria-hidden="true">'+ideHl(val,k)+'\n</pre><textarea id="ide-ta" class="id-ta" spellcheck="false" autocomplete="off" autocapitalize="off" wrap="off"'+(ro?' readonly':'')+'>'+esc(val)+'</textarea></div></div>'+
       '<div class="id-bar"><span id="ide-pos">Ln 1, Col 1</span><span>'+(k==='css'?'CSS':k==='js'?'JavaScript':'HTML')+'</span><span id="ide-ln">'+lines+' lines</span><span class="id-sp"></span>'+(over?'<span class="id-live">Edited live</span>':'')+
       (ro?'':'<button class="btn btn-ghost btn-sm" type="button" data-act="ide-rev"'+(over||dirty?'':' disabled')+'>Back to original</button><button class="btn btn-solid btn-sm" type="button" data-act="ide-save"'+(dirty?'':' disabled')+' id="ide-sv">Save live</button>')+'</div>';
    }
  }
  var tabs=IDE.tabs.map(function(t){return '<span class="id-tb'+(t===IDE.cur?' on':'')+'"><button type="button" data-act="ide-open" data-n="'+t+'">'+(t.indexOf('x:')===0?({'x:css':'Extra CSS','x:js':'Extra JS','x:html':'HTML changes'})[t]:t)+'</button><button type="button" class="id-x" data-act="ide-close" data-n="'+t+'" aria-label="Close">×</button></span>'}).join('');
  return h+'<div class="ide-win ide-vs"><div class="ide-top"><i></i><i></i><i></i><span>SkillsKnowledge - live site code</span></div><div class="id-body">'+ideExplorer()+'<section class="id-main"><div class="id-tabs">'+tabs+'</div>'+main+'</section></div></div>';
}
function ideAfter(){
  var ta=document.getElementById('ide-ta');if(!ta)return;
  var hl=document.getElementById('ide-hl'),gut=document.getElementById('ide-gut'),k=ideKind(IDE.cur);
  var sync=function(){hl.style.transform='translate('+(-ta.scrollLeft)+'px,'+(-ta.scrollTop)+'px)';gut.style.transform='translateY('+(-ta.scrollTop)+'px)'};
  ta.onscroll=sync;sync();
  var pos=function(){var v=ta.value.slice(0,ta.selectionStart).split('\n'),p=document.getElementById('ide-pos');if(p)p.textContent='Ln '+v.length+', Col '+(v[v.length-1].length+1)};
  ta.onkeyup=ta.onclick=pos;
  var raf=0;
  ta.oninput=function(){IDE.buf[IDE.cur]=ta.value;cancelAnimationFrame(raf);raf=requestAnimationFrame(function(){hl.innerHTML=ideHl(ta.value,k)+'\n';var n=ta.value.split('\n').length,g='';for(var i=1;i<=n;i++)g+=i+'\n';gut.textContent=g;var l=document.getElementById('ide-ln');if(l)l.textContent=n+' lines';
    var o=ideOver(IDE.cur),dirty=ta.value!==(o!=null?o:IDE.orig[IDE.cur]),sv=document.getElementById('ide-sv');if(sv)sv.disabled=!dirty;var rv=document.querySelector('[data-act=ide-rev]');if(rv)rv.disabled=!(o!=null||dirty);sync()})};
  ta.onkeydown=function(ev){
    if(ev.key==='Tab'&&!ta.readOnly){ev.preventDefault();var s0=ta.selectionStart,e0=ta.selectionEnd;ta.value=ta.value.slice(0,s0)+'  '+ta.value.slice(e0);ta.selectionStart=ta.selectionEnd=s0+2;ta.oninput()}
    if((ev.ctrlKey||ev.metaKey)&&ev.key.toLowerCase()==='s'){ev.preventDefault();var b=document.getElementById('ide-sv');if(b&&!b.disabled)b.click()}
  };
}
function ideClick(e){
  var t=e.target.closest('[data-act]');if(!t||t.dataset.act.indexOf('ide-')!==0)return;var a=t.dataset.act,n=t.dataset.n;
  if(a==='ide-open'){lvRead();IDE.cur=n;if(IDE.tabs.indexOf(n)<0)IDE.tabs.push(n);renderApp();return}
  if(a==='ide-close'){var i=IDE.tabs.indexOf(n);IDE.tabs.splice(i,1);if(!IDE.tabs.length)IDE.tabs=['style.css'];if(IDE.cur===n)IDE.cur=IDE.tabs[Math.max(0,i-1)];renderApp();return}
  if(a==='ide-save'||a==='ide-rev'){
    var f=IDE.cur,ta=document.getElementById('ide-ta');if(ideKind(f)!=='css')return;
    var txt=a==='ide-rev'?'':(ta?ta.value:IDE.buf[f]);if(a==='ide-save'&&txt===IDE.orig[f])txt='';
    if(a==='ide-save'&&txt.trim()===''){lvNote('The file is empty. Nothing saved.',true);return}
    ask(a==='ide-rev'?'Go back to the original '+f+'? Your live edits to this file are removed.':'Save '+f+' live? Visitors get it in about a minute and it replaces the original file.',a==='ide-rev'?'Go back':'Save live').then(function(ok){if(!ok)return;
      lvSave(ideKey(f),{n:f,t:txt},a==='ide-rev'?'Back to the original file.':'Saved live. Visitors get it within about a minute.').then(function(){if(a==='ide-rev')IDE.buf[f]=IDE.orig[f];renderApp()})});
  }
}
app.addEventListener('click',ideClick);
app.addEventListener('input',function(e){if(e.target.id==='ide-q'){IDE.q=e.target.value;var p=e.target.selectionStart,ex=document.querySelector('.id-ex');if(ex){var tmp=document.createElement('div');tmp.innerHTML=ideExplorer();ex.innerHTML=tmp.firstChild.innerHTML;var q=document.getElementById('ide-q');q.focus();q.setSelectionRange(p,p)}}});

view();
document.addEventListener('toggle',function(e){var d=e.target;if(d&&d.dataset&&d.dataset.k&&/^(p|c)/.test(d.dataset.k)&&d.closest('#pc-list')){(PT.open||(PT.open={}))[d.dataset.k]=d.open}},true);
app.addEventListener('input',function(e){if(e.target.id!=='pc-q')return;var q=e.target.value.trim().toLowerCase();[].forEach.call(document.querySelectorAll('#pc-list>.pc-person'),function(d){d.hidden=!!q&&d.dataset.s.indexOf(q)<0})});
/* orders page: Escape goes back to the list; Enter / Space on a row opens it */
document.addEventListener('keydown',function(e){
  if(e.key==='Escape'){var typing=e.target&&/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);if(!typing){if(EC&&EC.open){EC.open=null;ecoLoad();return}if(O.open){O.open=null;renderApp()}}}
  if((e.key==='Enter'||e.key===' ')&&e.target&&e.target.classList&&e.target.classList.contains('od-row')){e.preventDefault();e.target.click()}
});
})();

/* number fields: no +/- arrows and no mouse-wheel changes (a wheel scroll must never change a price by mistake) */
document.addEventListener('wheel',function(e){var el=document.activeElement;if(el&&el.type==='number'&&el===e.target)el.blur()},{passive:true});

/* a picture that cannot load is replaced by the person's letter, never by a broken-image mark */
document.addEventListener('error',function(e){var i=e.target;if(i&&i.tagName==='IMG'&&i.parentNode&&i.parentNode.classList&&i.parentNode.classList.contains('av'))i.remove()},true);

/* scrolling room: none when the page is short; when it is long the last item may reach the middle of the screen */
function fitScroll(){var m=document.querySelector('.ad-main');if(!m)return;m.classList.remove('pad-end');var de=document.documentElement;if(de.scrollHeight>de.clientHeight+4)m.classList.add('pad-end')}
(function(){var t;var go=function(){clearTimeout(t);t=setTimeout(fitScroll,120)};window.addEventListener('resize',go);new MutationObserver(go).observe(document.getElementById('app')||document.body,{childList:true,subtree:true})})();

/* remember the size of the project text boxes, so they open at the size last used */
(function(){var K='sk_ta_h',st={};try{st=JSON.parse(localStorage.getItem(K)||'{}')||{}}catch(e){}
function apply(){[].forEach.call(document.querySelectorAll('textarea[data-up=text],textarea[data-up=more]'),function(t){var h=st[t.dataset.up];if(h&&!t.dataset.hset){t.dataset.hset='1';t.style.height=h+'px'}})}
function save(e){var t=e.target;if(!t||!t.matches||!t.matches('textarea[data-up=text],textarea[data-up=more]'))return;var h=Math.round(t.offsetHeight);if(h>40&&h!==st[t.dataset.up]){st[t.dataset.up]=h;try{localStorage.setItem(K,JSON.stringify(st))}catch(x){}}}
document.addEventListener('mouseup',save,true);document.addEventListener('touchend',save,true);
var q;new MutationObserver(function(){clearTimeout(q);q=setTimeout(apply,30)}).observe(document.body||document.documentElement,{childList:true,subtree:true});apply()})();
