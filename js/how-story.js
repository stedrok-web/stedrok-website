/* The story clip: loads only when seen, silent, loops, can be paused. Still picture if motion or data saving is on. */
(function(){
  var box=document.querySelector('.how-story-frame');
  if(!box) return;
  var video=box.querySelector('video'), button=box.querySelector('.how-story-toggle');
  var phone=window.matchMedia('(max-width: 700px)');
  var calm=window.matchMedia('(prefers-reduced-motion: reduce)');
  var saver=!!(navigator.connection&&navigator.connection.saveData);
  var wanted=!calm.matches&&!saver, seen=false, shape='';

  function label(){
    var on=!video.paused;
    button.classList.toggle('is-playing',on);
    button.setAttribute('aria-label',on?'Pause the animation':'Play the animation');
  }
  function load(){
    var next=phone.matches?'port':'land';
    if(next===shape) return;
    shape=next;
    box.classList.remove('is-playing','is-paused');
    video.src='img/how/story-'+next+'.mp4?v=20270101';
  }
  function play(){
    load();
    var p=video.play();
    if(p&&p.catch) p.catch(function(){ label(); if(video.readyState<2) video.preload='auto'; });
  }
  function update(){
    if(wanted&&seen&&!document.hidden) play(); else video.pause();
  }
  video.muted=true;
  video.addEventListener('playing',function(){ box.classList.add('is-playing'); box.classList.remove('is-paused'); label(); });
  video.addEventListener('pause',function(){ if(box.classList.contains('is-playing')) box.classList.add('is-paused'); label(); });
  /* Safari can refuse play() before the clip has loaded: try once more when it is ready. */
  video.addEventListener('canplay',function(){ if(wanted&&seen&&!document.hidden&&video.paused) play(); });
  button.addEventListener('click',function(){
    wanted=video.paused; seen=true;
    if(wanted) play(); else video.pause();
  });
  function reshape(){ if(!shape) return; shape=''; video.removeAttribute('src'); video.load(); box.classList.remove('is-playing','is-paused'); label(); update(); }
  if(phone.addEventListener) phone.addEventListener('change',reshape); else if(phone.addListener) phone.addListener(reshape);
  function calmed(){ if(calm.matches){ wanted=false; update(); } }
  if(calm.addEventListener) calm.addEventListener('change',calmed);
  document.addEventListener('visibilitychange',update);
  button.hidden=false;
  label();
  function watch(){
    if(!('IntersectionObserver' in window)){ seen=true; update(); return; }
    new IntersectionObserver(function(e){ seen=e[e.length-1].intersectionRatio>=.25; update(); },{threshold:[0,.25]}).observe(box);
  }
  if(document.readyState==='complete') watch(); else window.addEventListener('load',watch);
})();
