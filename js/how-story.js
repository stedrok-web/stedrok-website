/* Plays the real film in place. It loads (about 4 MB) only after a tap, and pauses when scrolled out of view.
   Without this script the button is a plain link to the film. */
(function(){
  var box=document.querySelector('.how-story-frame');
  if(!box) return;
  var button=box.querySelector('.how-story-play'), frame=null, held=false;

  function film(){ try{ return frame.contentDocument; }catch(e){ return null; } }
  function on(){
    box.classList.remove('is-loading');
    box.classList.add('is-on');
    frame.focus({preventScroll:true});
  }
  button.addEventListener('click',function(e){
    if(e.metaKey||e.ctrlKey||e.shiftKey||e.button) return;
    e.preventDefault();
    if(frame) return;
    box.classList.add('is-loading');
    button.textContent='Loading\u2026';
    frame=document.createElement('iframe');
    frame.title='Stedrok film and Value Trap Game';
    frame.addEventListener('load',function(){
      var d=film(), go=d&&d.getElementById('bFilm'), tries=0;
      if(!go){ on(); return; }
      go.click();
      (function ready(){
        if(d.documentElement.classList.contains('ready')||++tries>80) on(); else setTimeout(ready,100);
      })();
    });
    frame.src=button.getAttribute('href');
    box.appendChild(frame);
  });
  /* out of view: pause the film; back in view: carry on, unless the visitor paused it */
  function see(inView){
    var d=frame&&film(), b=d&&d.getElementById('bPause');
    if(!b||b.hidden) return;
    var paused=b.getAttribute('aria-pressed')==='true';
    if(!inView&&!paused){ b.click(); held=true; }
    else if(inView&&held){ if(paused) b.click(); held=false; }
  }
  if('IntersectionObserver' in window) new IntersectionObserver(function(e){ see(e[e.length-1].intersectionRatio>=.2); },{threshold:[0,.2]}).observe(box);
})();
