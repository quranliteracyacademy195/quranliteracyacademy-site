(function(){
  // mobile menu
  var b=document.querySelector('.burger'),n=document.querySelector('nav');
  if(b){b.addEventListener('click',function(){n.classList.toggle('open')});
    n.querySelectorAll('a').forEach(function(a){a.addEventListener('click',function(){n.classList.remove('open')})});}
  // currency switch (USD / GBP / GHS)
  var sym={USD:'$',GBP:'£',GHS:'GH₵'};
  function setCur(c){
    document.querySelectorAll('.sym').forEach(function(e){e.textContent=sym[c]});
    document.querySelectorAll('.num').forEach(function(e){var v=e.getAttribute('data-'+c.toLowerCase());if(v)e.textContent=Number(v).toLocaleString('en-US')});
    document.querySelectorAll('.cur button').forEach(function(x){x.classList.toggle('on',x.dataset.c===c)});
    document.querySelectorAll('.curname').forEach(function(e){e.textContent=c});
    try{localStorage.setItem('qla-cur',c)}catch(e){}
  }
  document.querySelectorAll('.cur button').forEach(function(x){x.addEventListener('click',function(){setCur(x.dataset.c)})});
  var saved=null;try{saved=localStorage.getItem('qla-cur')}catch(e){}
  if(!saved){
    var tz='';try{tz=Intl.DateTimeFormat().resolvedOptions().timeZone||''}catch(e){}
    saved=tz==='Africa/Accra'?'GHS':(tz==='Europe/London'?'GBP':'USD');
  }
  if(document.querySelector('.cur'))setCur(saved);
  // testimonials from testimonials.json
  var box=document.getElementById('testimonials');
  if(box){
    fetch('testimonials.json',{cache:'no-cache'}).then(function(r){return r.json()}).then(function(list){
      if(!list.length){return}
      box.innerHTML='';
      list.forEach(function(t){
        var d=document.createElement('div');d.className='card quote';
        var s='★'.repeat(t.rating||5)+'☆'.repeat(5-(t.rating||5));
        d.innerHTML='<div class="stars"></div><p></p><div class="who"></div>';
        d.querySelector('.stars').textContent=s;
        d.querySelector('p').textContent='“'+t.text+'”';
        d.querySelector('.who').innerHTML='<b></b> <span></span>';
        d.querySelector('b').textContent=t.name;
        d.querySelector('span').textContent=[t.role,t.country].filter(Boolean).join(' · ');
        box.appendChild(d);
      });
    }).catch(function(){});
  }
  var tl=document.getElementById('teachers-list');
  if(tl){fetch('teachers.json',{cache:'no-cache'}).then(function(r){return r.json()}).then(function(list){
    list.forEach(function(t){var d=document.createElement('div');d.className='card teacher';
      var av=document.createElement('div');av.className='avatar';
      if(t.photo){var im=document.createElement('img');im.src=t.photo;im.alt=t.name;im.loading='lazy';av.appendChild(im);}
      else{av.textContent=t.name.split(' ').filter(Boolean).slice(0,2).map(function(w){return w[0]}).join('');}
      d.appendChild(av);
      var h=document.createElement('h3');h.textContent=t.name;d.appendChild(h);
      var r=document.createElement('p');r.className='trole';r.textContent=[t.role,t.gender].filter(Boolean).join(' · ');d.appendChild(r);
      var b=document.createElement('p');b.textContent=t.bio||'';d.appendChild(b);
      tl.appendChild(d);});
  }).catch(function(){});}
  // pre-select package when a plan button is clicked
  document.querySelectorAll('[data-plan]').forEach(function(a){a.addEventListener('click',function(){
    var sel=document.getElementById('package');if(sel){sel.value=a.dataset.plan}var mo=document.getElementById('more');if(mo){mo.open=true}
  })});
})();
