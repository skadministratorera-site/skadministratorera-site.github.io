/* Star ratings in small steps: 0.3, 0.5, 0.7, 1, 1.3, 1.5, 1.7, 2 ... 5.
   SKRATE.html(v,size) shows a rating; SKRATE.input(box,{value,onchange}) lets a person choose one. */
(function(){
  if(window.SKRATE)return;
  var P='M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z';
  var css=document.createElement('style');
  css.textContent='.rt,.rt-in{--rt-on:#2b2e38;--rt-off:#c3c6cf;--rt-eo:1;--rt-oo:1}:root[data-theme=dark] .rt,:root[data-theme=dark] .rt-in{--rt-on:#f3f5ff;--rt-off:#4b5170}.rt{display:inline-flex;gap:.14em;vertical-align:middle;line-height:0;font-size:var(--rt-s,18px)}.rt i,.rt-in i{position:relative;display:block;width:1em;height:1em}.rt svg,.rt-in svg{position:absolute!important;left:0!important;top:0!important;width:1em!important;height:1em!important;max-width:none!important;margin:0!important;fill:currentColor}.rt .e,.rt-in .e{fill:var(--rt-off,currentColor);opacity:var(--rt-eo,.22)}.rt b,.rt-in b{position:absolute!important;left:0!important;top:0!important;height:100%!important;overflow:hidden!important;opacity:var(--rt-oo,.88)}.rt b svg,.rt-in b svg{fill:var(--rt-on,currentColor)}.rt b svg,.rt-in b svg{width:1em}'+
   '.rt-in{display:inline-flex;gap:.14em;cursor:pointer;touch-action:none;font-size:var(--rt-s,32px)}.rt-in:focus-visible{outline:2px solid currentColor;outline-offset:4px;border-radius:6px}.rt-v{display:inline-block;min-width:2.4em;margin-left:.7rem;font:700 .95rem system-ui,sans-serif;opacity:.8;vertical-align:middle}';
  document.head.appendChild(css);
  var ST=[];for(var n=0;n<5;n++){ST.push(n+.3,n+.5,n+.7,n+1)}
  function star(f){return '<i><svg class="e" viewBox="0 0 24 24"><path d="'+P+'"/></svg>'+(f>0?'<b style="width:'+Math.round(f*100)+'%"><svg viewBox="0 0 24 24"><path d="'+P+'"/></svg></b>':'')+'</i>'}
  function html(v,size){v=Math.max(0,Math.min(5,+v||0));var o='';for(var i=0;i<5;i++)o+=star(Math.max(0,Math.min(1,v-i)));
    return '<span class="rt" role="img" aria-label="'+v+' out of 5"'+(size?' style="--rt-s:'+size+'px"':'')+'>'+o+'</span>'}
  function fmt(v){return (Math.round(v*10)/10).toString()}
  function input(box,o){
    o=o||{};var val=+o.value||0,hover=0;
    var one='<i><svg class="e" viewBox="0 0 24 24"><path d="'+P+'"/></svg><b style="width:0"><svg viewBox="0 0 24 24"><path d="'+P+'"/></svg></b></i>';
    box.innerHTML='<span class="rt-in" tabindex="0" role="slider" aria-valuemin="0.3" aria-valuemax="5" aria-label="Rating">'+one+one+one+one+one+'</span><span class="rt-v"></span>';
    var el=box.firstChild,lab=box.lastChild,fills=el.querySelectorAll('b');
    function draw(v){for(var i=0;i<5;i++)fills[i].style.width=Math.round(Math.max(0,Math.min(1,v-i))*100)+'%';el.setAttribute('aria-valuenow',val||0);lab.textContent=(hover||val)?fmt(hover||val):''}
    function paint(){draw(hover||val)}
    function pick(e){var r=el.getBoundingClientRect(),x=Math.max(0,Math.min(r.width-.01,e.clientX-r.left)),w=r.width/5,n=Math.min(4,Math.floor(x/w)),f=(x-n*w)/w;return n+(f<.25?.3:f<.5?.5:f<.75?.7:1)}
    el.addEventListener('pointermove',function(e){hover=pick(e);paint()});
    el.addEventListener('pointerleave',function(){hover=0;paint()});
    el.addEventListener('click',function(e){val=pick(e);hover=0;paint();o.onchange&&o.onchange(val)});
    el.addEventListener('keydown',function(e){var i=ST.indexOf(val);if(e.key==='ArrowRight'||e.key==='ArrowUp'){e.preventDefault();val=ST[Math.min(ST.length-1,i+1)];paint();o.onchange&&o.onchange(val)}else if(e.key==='ArrowLeft'||e.key==='ArrowDown'){e.preventDefault();val=i>0?ST[i-1]:ST[0];paint();o.onchange&&o.onchange(val)}});
    paint();
    return{set:function(v){val=+v||0;paint()},get:function(){return val}};
  }
  window.SKRATE={html:html,input:input,fmt:fmt,steps:ST};
})();
