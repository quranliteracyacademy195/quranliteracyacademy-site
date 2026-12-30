/* Meta (Facebook/Instagram) Pixel. Paste your Pixel ID between the quotes, e.g. '1234567890123456'. Leave empty to keep the pixel off. */
window.META_PIXEL_ID = '';
(function(){
  var id = window.META_PIXEL_ID;
  if(!id) return;
  !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
  fbq('init', id);
  fbq('track', 'PageView');
  if(window.QLA_PIXEL_EVENT){ fbq('track', window.QLA_PIXEL_EVENT); }
})();
